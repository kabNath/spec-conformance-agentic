"""
Vidimus eval sidecar — REAL calibrated confidence + signed attestation.

The TS conformance pipeline POSTs each evaluated requirement here. This service
delegates its cryptographic + statistical work to the published `vidimus`
library (github.com/kabNath/vidimus), calling its real primitives:

  * calibrated confidence + CI  -> empirical tranche accuracy + Wilson 95% interval
                                   (calibration.py, table in eval/calibration.json)
  * canonical JSON (RFC 8785)    -> vidimus.audit.canonical.canonicalize
  * Ed25519 signature            -> vidimus.audit.signing.sign_hex
  * issuer keypair (persisted)   -> vidimus.audit.keys.{generate,load,save}_keypair

The library's high-level `attest()` is a *batch, store-backed, multi-judge*
audit over a time window — a different shape from this per-requirement endpoint —
so we compose its primitives directly rather than misusing that function.
"""
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
import hashlib
import logging
import os
import threading

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from vidimus.audit.canonical import canonicalize
from vidimus.audit.manifest import (CompletionManifest, ExpectedManifest,
                                    build_expected, check_counters,
                                    manifest_sha256, reconcile, sign_manifest)
from vidimus.audit.signing import sign_hex
from vidimus.audit.keys import KeyPair, generate_keypair, load_keypair, save_keypair
from vidimus.audit.trust import TrustedKey, load_trusted_keys, parse_time

import calibration
from auth import Authenticator, require_auth
from manifest_store import (ManifestConflict, ManifestMissing, ManifestStore,
                            ManifestStoreError)
from trust import (  # noqa: F401  (signed_payload re-exported)
    TrustedKeysError, load_trusted, signed_payload, tool_call_payload, verify_attestation,
)

log = logging.getLogger("vidimus-svc")

# --- Signing key -----------------------------------------------------------------------------------
# Source, in order:  1. $VIDIMUS_SIGNING_KEY_PEM (secret env, for platforms without volumes)
#                    2. a key file in $VIDIMUS_KEYS_DIR (mount a persistent volume there)
#                    3. generate one — ONLY if VIDIMUS_ALLOW_EPHEMERAL=1 (local development).
# Otherwise the service refuses to start: an attestation signed by a key that vanishes on restart
# cannot be verified later. Key material is never logged; only the public key id is.
_KEYS_DIR = Path(os.getenv("VIDIMUS_KEYS_DIR", "/data/vidimus-keys"))
# Run manifests live beside the keys, on the same persistent volume: the
# expected manifest has to survive the process that commits it, or it is not
# a commitment.
_MANIFEST_DIR = Path(os.getenv("VIDIMUS_MANIFEST_DIR", "/data/vidimus-manifests"))
_TRUSTED_FILE = Path(os.getenv("VIDIMUS_TRUSTED_KEYS", str(Path(__file__).resolve().parent / "trusted-keys.json")))
# The app dates the start of the assessment and this service dates the commitment, on two clocks. This much difference is
# tolerated before the order is called wrong; the report states it. NTP keeps two machines well inside it.
_MAX_SKEW = float(os.getenv("VIDIMUS_MAX_CLOCK_SKEW_SECONDS", "5"))
if not 0 <= _MAX_SKEW <= 60:
    raise ValueError("VIDIMUS_MAX_CLOCK_SKEW_SECONDS must be between 0 and 60")
_key_lock = threading.Lock()
_key: KeyPair | None = None


class KeyConfigError(RuntimeError):
    pass


def _keypair_from_pem(pem: str) -> KeyPair:
    if "\n" not in pem and "\\n" in pem:  # one-line env values carrying a literal backslash-n
        pem = pem.replace("\\n", "\n")
    try:
        priv = serialization.load_pem_private_key(pem.encode(), password=None)
        if not isinstance(priv, Ed25519PrivateKey):
            raise ValueError("not an Ed25519 key")
    except Exception:  # deliberately generic: never echo the value or the parser's details
        raise KeyConfigError(
            "VIDIMUS_SIGNING_KEY_PEM is set but is not a valid unencrypted Ed25519 private key in PEM format"
        ) from None
    pub = priv.public_key()
    raw = pub.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return KeyPair(private_key=priv, public_key=pub, fingerprint=hashlib.sha256(raw).hexdigest())


def _load_signing_key() -> tuple[KeyPair, str]:
    pem = os.getenv("VIDIMUS_SIGNING_KEY_PEM")
    if pem:
        return _keypair_from_pem(pem), "env VIDIMUS_SIGNING_KEY_PEM"
    key_file = os.getenv("VIDIMUS_SIGNING_KEY_FILE")  # a mounted secret (Docker/Compose secret, Fly/Railway secret file)
    if key_file:
        try:
            pem = Path(key_file).read_text()
        except OSError:
            raise KeyConfigError("VIDIMUS_SIGNING_KEY_FILE is set but the file cannot be read") from None
        return _keypair_from_pem(pem), "file VIDIMUS_SIGNING_KEY_FILE"
    existing = sorted(_KEYS_DIR.glob("*.priv.pem"))
    if existing:
        return load_keypair(existing[0]), f"file in {_KEYS_DIR}"
    if os.getenv("VIDIMUS_ALLOW_EPHEMERAL") == "1":
        kp = generate_keypair()
        save_keypair(kp, _KEYS_DIR)
        return kp, f"generated (VIDIMUS_ALLOW_EPHEMERAL=1) and saved in {_KEYS_DIR}"
    raise KeyConfigError(
        f"No signing key found in {_KEYS_DIR} and neither VIDIMUS_SIGNING_KEY_PEM nor VIDIMUS_SIGNING_KEY_FILE is set. Refusing to start: "
        "mount a persistent volume holding the key at that path, or provide the key through the "
        "VIDIMUS_SIGNING_KEY_PEM secret. For LOCAL DEVELOPMENT ONLY, set VIDIMUS_ALLOW_EPHEMERAL=1 to "
        "generate one on first start."
    )


def get_signing_key() -> KeyPair:
    global _key
    with _key_lock:
        if _key is None:
            _key, source = _load_signing_key()
            log.warning("signing key loaded: key_id=%s source=%s", _key.fingerprint, source)
            try:
                if _key.fingerprint not in {k["key_id"] for k in load_trusted(_TRUSTED_FILE)}:
                    log.warning("key_id %s is NOT listed in trusted-keys.json: verifiers pinned to that file "
                                "will reject its attestations", _key.fingerprint)
            except TrustedKeysError as e:
                log.warning("trusted-keys.json problem: %s", e)
        return _key


@asynccontextmanager
async def lifespan(_: FastAPI):
    # All fail fast, at startup, with a clear message: an unusable signing
    # key makes attestations unverifiable later, a missing caller token makes
    # this service a signing oracle, and an unusable manifest directory loses
    # the commitments that completeness rests on.
    get_signing_key()
    require_auth.authenticator = Authenticator.from_env()
    _store.check_durable(require_mount=os.getenv("VIDIMUS_MANIFEST_REQUIRE_MOUNT") == "1")
    yield


app = FastAPI(title="vidimus-eval", lifespan=lifespan)
_store = ManifestStore(_MANIFEST_DIR)

# /health and /pubkey stay open: an orchestrator must be able to probe health
# without a credential, and the public key is public by definition.
PROTECTED = [Depends(require_auth)]


class AttestIn(BaseModel):
    # The signature covers these fields, so the service signs only what the pipeline can produce.
    requirement: str
    verdict: Literal["conformant", "gap", "insufficient_evidence"]
    assessor_confidence: float = Field(ge=0, le=1)
    verifier_confidence: float = Field(ge=0, le=1)
    verifier_agrees: bool
    citations: list[dict]


class AttestOut(BaseModel):
    # None when the raw-confidence tranche has fewer than MIN_N reference
    # predictions (or no calibration file is loaded): no number, no fake interval.
    calibrated: bool
    calibrated_confidence: float | None
    ci_low: float | None
    ci_high: float | None
    raw_confidence: float
    calibration_version: str
    n_reference: int
    tranche_n: int
    key_id: str          # fingerprint of the signing key; part of the signed payload
    issued_at: str       # UTC, part of the signed payload (used for key-rotation windows)
    content_hash: str
    signature: str
    public_key: str


def _calibration_path() -> Path:
    default = Path(__file__).resolve().parent.parent / "eval" / "calibration.json"
    return Path(os.getenv("VIDIMUS_CALIBRATION_FILE", str(default)))


def _calibrate(raw: float) -> dict:
    """Map a raw confidence to the empirical accuracy of its tranche."""
    cal = calibration.load_calibration(_calibration_path())
    if cal is None:
        return {"calibrated": False, "calibrated_confidence": None, "ci_low": None,
                "ci_high": None, "calibration_version": "none", "n_reference": 0, "tranche_n": 0}
    t = calibration.lookup(cal, raw)
    ok = bool(t["calibrated"])
    return {
        "calibrated": ok,
        "calibrated_confidence": t["accuracy"] if ok else None,
        "ci_low": t["ci_low"] if ok else None,
        "ci_high": t["ci_high"] if ok else None,
        "calibration_version": cal["version"],
        "n_reference": cal["n_reference"],
        "tranche_n": t["n"],
    }


@app.post("/attest", response_model=AttestOut, dependencies=PROTECTED)
def attest(x: AttestIn) -> AttestOut:
    raw = calibration.raw_confidence(x.assessor_confidence, x.verifier_confidence, x.verifier_agrees)
    d = _calibrate(raw)
    d["raw_confidence"] = round(raw, 4)
    kp = get_signing_key()
    d["key_id"] = kp.fingerprint
    d["issued_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

    # Tamper-evident attestation: canonical JSON (RFC 8785) -> SHA-256 ->
    # Ed25519 signature, all via vidimus primitives.
    payload = signed_payload(x.requirement, x.verdict, d, x.citations)
    content_hash = hashlib.sha256(canonicalize(payload)).hexdigest()
    signature = sign_hex(kp.private_key, content_hash.encode())

    return AttestOut(**d, content_hash=content_hash, signature=signature, public_key=kp.public_key_hex)


class VerifyIn(BaseModel):
    requirement: str
    verdict: str
    citations: list[dict]  # [{"display": "..."}]: only `display` is signed
    attestation: dict      # the AttestOut fields stored with the verdict


class VerifyOut(BaseModel):
    integrity_valid: bool  # hash and Ed25519 signature check out, whoever the signer is
    signer_trusted: bool   # ...and the signing key is listed in trusted-keys.json and was valid at issued_at
    key_id: str | None
    issues: list[str]      # integrity problems (empty when integrity_valid)
    trust_issues: list[str]
    warnings: list[str]


@app.post("/verify", response_model=VerifyOut, dependencies=PROTECTED)
def verify(x: VerifyIn) -> VerifyOut:
    """Check a stored verdict attestation. Integrity and trust are reported separately: an unlisted key
    (today's state: trusted-keys.json is empty) gives integrity_valid=True, signer_trusted=False."""
    a = x.attestation
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    own = [{"key_id": a.get("key_id"), "_from": epoch, "_until": None}]
    ok, issues = verify_attestation(a, x.requirement, x.verdict, x.citations, own)
    try:
        trusted = load_trusted(_TRUSTED_FILE)
    except TrustedKeysError as e:
        trusted, issues = [], issues + [f"trusted-keys.json problem: {e}"]
    trust_ok, trust_issues = verify_attestation(a, x.requirement, x.verdict, x.citations, trusted) if ok else (False, [])
    warnings = []
    if ok and not trust_ok:
        warnings.append("signer not pinned: the signature proves integrity, not identity")
    if ok and not a.get("calibrated"):
        warnings.append("confidence NOT calibrated (raw value is an uncalibrated LLM signal)")
    return VerifyOut(integrity_valid=ok, signer_trusted=ok and trust_ok, key_id=a.get("key_id"),
                     issues=issues, trust_issues=trust_issues, warnings=warnings)


class SignCallIn(BaseModel):
    tool: str
    org_id_sha256: str
    request_id: str
    input_sha256: str
    output_sha256: str | None = None
    outcome: str            # "ok" | "abstained" | "error"
    error_code: str | None = None
    latency_ms: int
    verdict_id: str | None = None


class SignCallOut(SignCallIn):
    key_id: str
    issued_at: str
    content_hash: str
    signature: str
    public_key: str


@app.post("/sign-call", response_model=SignCallOut, dependencies=PROTECTED)
def sign_call(x: SignCallIn) -> SignCallOut:
    """Sign one MCP tool-call record (hashes only, never the content). Own `type`, so a record can never be
    mistaken for a verdict attestation. Requires the caller token, like every signing endpoint; keep the
    sidecar on a private network all the same."""
    kp = get_signing_key()
    rec = {**x.model_dump(), "key_id": kp.fingerprint,
           "issued_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")}
    content_hash = hashlib.sha256(canonicalize(tool_call_payload(rec))).hexdigest()
    signature = sign_hex(kp.private_key, content_hash.encode())
    return SignCallOut(**rec, content_hash=content_hash, signature=signature, public_key=kp.public_key_hex)


@app.get("/pubkey")
def pubkey() -> dict:
    """Public identity of the signing key (pin this in verifiers / trusted-keys.json)."""
    kp = get_signing_key()
    return {"key_id": kp.fingerprint, "public_key": kp.public_key_hex, "algorithm": "Ed25519"}


# --- Run manifests (A3) ---------------------------------------------------
# Two manifests, signed at two different times. The expected manifest is
# committed to durable storage BEFORE assessment begins and cannot be revised;
# the completion manifest references it by hash and is reconciled against it.
# A Merkle root alone cannot establish completeness: it proves a given set
# hashes to a value, not that the set is the right one or the whole one.

class ExpectedIn(BaseModel):
    run_id: str
    org_id_sha256: str
    source_document_sha256: str
    extractor_version: str
    extractor_config_sha256: str
    spec_id: str
    spec_version: str
    spec_release: str
    #: ordered [[item_id, item_text_sha256], ...] - the commitment
    items: list[tuple[str, str]]


class ExpectedOut(BaseModel):
    manifest: dict
    manifest_sha256: str
    created: bool          # False when an identical manifest was already stored


@app.post("/manifest/expected", response_model=ExpectedOut, dependencies=PROTECTED)
def commit_expected(x: ExpectedIn) -> ExpectedOut:
    """Commit the expected-requirement manifest. Call this BEFORE assessing."""
    try:
        m = build_expected(
            run_id=x.run_id, org_id_sha256=x.org_id_sha256,
            source_document_sha256=x.source_document_sha256,
            extractor_version=x.extractor_version,
            extractor_config_sha256=x.extractor_config_sha256,
            spec_id=x.spec_id, spec_version=x.spec_version,
            spec_release=x.spec_release, items=list(x.items),
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    sign_manifest(m, get_signing_key())
    payload = m.model_dump()
    try:
        stored, created = _store.commit_expected(x.run_id, payload)
    except ManifestConflict as e:
        raise HTTPException(status_code=409, detail=str(e)) from None
    except ManifestStoreError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    return ExpectedOut(manifest=stored, manifest_sha256=manifest_sha256(
        ExpectedManifest(**stored)), created=created)


@app.get("/manifest/expected/{run_id}", dependencies=PROTECTED)
def read_expected(run_id: str) -> dict:
    try:
        return _store.get_expected(run_id)
    except ManifestMissing as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except ManifestStoreError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None


class CompletionIn(BaseModel):
    run_id: str
    verdict_ids: list[str]
    committed_count: int       # items of the expected manifest, not verdicts produced
    abstention_count: int      # verdicts that are abstentions; they are in verdict_ids too
    merkle_root: str
    merkle_scheme: str = "rfc6962-v1"
    calibration_version: str
    model_ids: dict[str, str] = {}
    guard_config: dict[str, str] = {}
    started_at: str
    completed_at: str
    status: Literal["complete", "partial", "failed"]


@app.post("/manifest/complete", dependencies=PROTECTED)
def commit_completion(x: CompletionIn) -> dict:
    """Sign and store the completion manifest, bound to the expected one."""
    try:
        exp_raw = _store.get_expected(x.run_id)
    except ManifestMissing:
        raise HTTPException(
            status_code=409,
            detail=(f"no expected manifest committed for run {x.run_id!r}. The "
                    "expectation must be committed before assessment begins; a "
                    "completion manifest alone establishes nothing, because it "
                    "can only describe the verdicts that exist.")) from None
    exp = ExpectedManifest(**exp_raw)
    comp = CompletionManifest(
        expected_manifest_sha256=manifest_sha256(exp),
        run_id=exp.run_id, org_id_sha256=exp.org_id_sha256,
        source_document_sha256=exp.source_document_sha256,
        spec_id=exp.spec_id, spec_version=exp.spec_version,
        spec_release=exp.spec_release,
        verdict_ids=list(x.verdict_ids), verdict_count=len(x.verdict_ids),
        committed_count=x.committed_count, abstention_count=x.abstention_count,
        merkle_root=x.merkle_root, merkle_scheme=x.merkle_scheme,
        calibration_version=x.calibration_version, model_ids=x.model_ids,
        guard_config=x.guard_config, started_at=x.started_at,
        completed_at=x.completed_at, status=x.status,
    )
    # A completion is written once. One that contradicts itself is refused here rather than signed and kept for ever.
    # Missing verdicts are NOT refused: that is what the manifest exists to record.
    problems = check_counters(exp, comp)
    for name in ("started_at", "completed_at"):
        try:
            parse_time(getattr(comp, name))
        except ValueError as e:
            problems.append(f"{name}: {e}")
    if problems:
        raise HTTPException(status_code=422, detail="; ".join(problems))
    sign_manifest(comp, get_signing_key())
    try:
        stored, created = _store.commit_completion(x.run_id, comp.model_dump())
    except ManifestConflict as e:
        raise HTTPException(status_code=409, detail=str(e)) from None
    return {"manifest": stored, "created": created}


def library_keys(trusted: list[dict]) -> list[TrustedKey]:
    """The same list for vidimus.audit.manifest.reconcile, which is stricter about retired keys than `verify_attestation`:
    a date declared by the signer is not enough to accept a signature by a key whose window has ended."""
    fields = ("key_id", "public_key", "valid_from", "valid_until")
    return load_trusted_keys([{f: k.get(f) for f in fields} for k in trusted])


class ReconcileIn(BaseModel):
    run_id: str
    #: item_id -> sha256 of the text as the run actually assessed it
    verdict_text_hashes: dict[str, str] | None = None
    recomputed_merkle_root: str | None = None
    #: items whose verdict is an abstention, taken from the verdicts themselves
    abstained_ids: list[str] | None = None


@app.post("/manifest/reconcile", dependencies=PROTECTED)
def reconcile_run(x: ReconcileIn) -> dict:
    """Run the library's checks over the stored manifests.

    `complete` needs both complete evidence (`evidence_complete`) and a run that declares success (`execution`).
    No time proof is available here, so `commitment_time.basis` is always "declared". What supports the order in this
    deployment is that the store accepts one expectation per run, never revises it, and refuses a completion without it.
    """
    try:
        exp = ExpectedManifest(**_store.get_expected(x.run_id))
    except ManifestMissing as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    raw = _store.get_completion(x.run_id)
    if raw is None:
        raise HTTPException(
            status_code=409,
            detail=f"run {x.run_id!r} has no completion manifest: it has not "
                   "finished, or it failed before reporting")
    try:
        trusted = library_keys(load_trusted(_TRUSTED_FILE))   # an empty list trusts nobody
    except TrustedKeysError as e:
        raise HTTPException(status_code=503, detail=f"trusted-keys.json is unusable: {e}") from None
    report = reconcile(
        exp, CompletionManifest(**raw),
        verdict_text_hashes=x.verdict_text_hashes,
        recomputed_merkle_root=x.recomputed_merkle_root,
        abstained_ids=x.abstained_ids,
        trusted_keys=trusted,
        max_clock_skew=timedelta(seconds=_MAX_SKEW),
    )
    return report.as_dict()


@app.get("/manifest/runs", dependencies=PROTECTED)
def list_runs() -> dict:
    return {"runs": _store.list_runs()}


@app.get("/health")
def health():
    return {"ok": True}
