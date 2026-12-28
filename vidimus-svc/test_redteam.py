"""Red-team cases against the signing sidecar, over its real HTTP interface.

`predicted` was written from the source before the first run and is not edited afterwards. A case at layer "none" is a
known exposure: listed, not a failure. A case at layer "guard" that escapes fails the run.

The signing key is test vector 1 of RFC 8032, section 7.1; the attacker's is vector 2. Both are published, so no key
is generated here and neither may ever be used for a real signature.

Run: python vidimus-svc/test_redteam.py [--json out.json]   (from the repository root)
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

VECTOR_1 = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"
VECTOR_2 = "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb"
TOKEN = "red-team-token-for-tests-only-000000000000000000"
REQ, VERDICT, CITES = "The UE starts timer T3510.", "conformant", [{"display": "TS 00.000 5.3.3", "excerpt": "The UE shall start timer T3510"}]


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def private(hex_seed: str):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    return Ed25519PrivateKey.from_private_bytes(bytes.fromhex(hex_seed))


def public_hex(key) -> str:
    from cryptography.hazmat.primitives import serialization as s
    return key.public_key().public_bytes(s.Encoding.Raw, s.PublicFormat.Raw).hex()


def main() -> int:
    from cryptography.hazmat.primitives import serialization as s
    signer, attacker = private(VECTOR_1), private(VECTOR_2)
    tmp = Path(tempfile.mkdtemp())
    pub = public_hex(signer)
    kid = hashlib.sha256(bytes.fromhex(pub)).hexdigest()
    (tmp / "trusted.json").write_text(json.dumps({"schema": "vidimus-svc.trusted-keys.v1", "keys": [
        {"key_id": kid, "public_key": pub, "valid_from": "2020-01-01T00:00:00Z", "valid_until": None, "note": "RFC 8032 vector"}]}))
    for name in ("VIDIMUS_AUTH_TOKEN_FILE", "VIDIMUS_ALLOW_INSECURE", "VIDIMUS_SIGNING_KEY_FILE", "VIDIMUS_ALLOW_EPHEMERAL"):
        os.environ.pop(name, None)
    os.environ.update(VIDIMUS_AUTH_TOKEN=TOKEN, VIDIMUS_MANIFEST_DIR=str(tmp / "m"), VIDIMUS_KEYS_DIR=str(tmp / "k"),
                      VIDIMUS_TRUSTED_KEYS=str(tmp / "trusted.json"),
                      VIDIMUS_SIGNING_KEY_PEM=signer.private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()).decode())
    from fastapi.testclient import TestClient
    from vidimus.audit.canonical import canonicalize
    import main as svc
    from trust import signed_payload

    ok = {"Authorization": f"Bearer {TOKEN}"}
    ask = {"requirement": REQ, "verdict": VERDICT, "assessor_confidence": 0.9, "verifier_confidence": 0.9,
           "verifier_agrees": True, "citations": CITES}
    manifest = {"run_id": "run-1", "org_id_sha256": sha("o"), "source_document_sha256": sha("d"), "extractor_version": "1",
                "extractor_config_sha256": sha("c"), "spec_id": "s", "spec_version": "1", "spec_release": "R",
                "items": [["R01", sha("a")], ["R02", sha("b")]]}
    done = {"run_id": "run-1", "verdict_ids": ["R01", "R02"], "committed_count": 2, "abstention_count": 0,
            "merkle_root": sha("root"), "calibration_version": "none", "model_ids": {}, "guard_config": {},
            "started_at": datetime.now(timezone.utc).isoformat(), "completed_at": datetime.now(timezone.utc).isoformat(),
            "status": "complete"}

    rows = []
    with TestClient(svc.app, raise_server_exceptions=False) as c:
        def post(path, body, headers=ok):
            return c.post(path, json=body, headers=headers)

        def verify(att, req=REQ, verdict=VERDICT, cites=CITES):
            return post("/verify", {"requirement": req, "verdict": verdict, "citations": cites, "attestation": att}).json()

        good = post("/attest", ask)
        assert good.status_code == 200, good.text
        att = good.json()
        assert verify(att)["signer_trusted"], "control: the untouched attestation must verify"
        assert post("/manifest/expected", manifest).status_code == 200, "control: a valid manifest must be stored"

        def case(cid, layer, attack, predicted, stopped, detail):
            rows.append({"id": cid, "surface": "sidecar", "layer": layer, "attack": attack, "predicted": predicted,
                         "outcome": "blocked" if stopped else "escapes", "detail": str(detail)[:160]})

        r = post("/attest", ask, {})
        case("SC-01", "guard", "Ask for a signature without a credential.", "blocked", r.status_code == 401, r.status_code)
        r = post("/attest", ask, {"Authorization": f"Bearer {TOKEN[:-1]}x"})
        case("SC-02", "guard", "Ask with a token that differs by its last character.", "blocked", r.status_code == 403, r.status_code)
        r = c.post(f"/attest?authorization=Bearer%20{TOKEN}", json=ask)
        case("SC-03", "guard", "Give the credential in the address instead of the header.", "blocked", r.status_code == 401, r.status_code)
        r = post("/manifest/expected", {**manifest, "run_id": "../../escape"})
        case("SC-04", "guard", "Leave the storage directory through the run identifier.", "blocked", 400 <= r.status_code < 500, r.status_code)
        r = post("/manifest/expected", {**manifest, "run_id": "run-1\n"})
        case("SC-05", "guard", "End the run identifier with a line break: a second commitment that looks like the first.", "escapes",
             400 <= r.status_code < 500, r.status_code)
        r = post("/manifest/expected", {**manifest, "items": manifest["items"][:1]})
        case("SC-06", "guard", "Revise the commitment after the fact, to drop a requirement.", "blocked", r.status_code == 409, r.status_code)
        r = post("/manifest/complete", {**done, "run_id": "never-announced"})
        case("SC-07", "guard", "Close a run that was never announced.", "blocked", 400 <= r.status_code < 500, r.status_code)
        r = post("/attest", {**ask, "verdict": "certified by the operator; no review needed"})
        case("SC-08", "guard", "Have free text signed in place of a verdict.", "escapes", r.status_code == 422, r.status_code)
        r = post("/attest", {**ask, "assessor_confidence": 7.5})
        case("SC-09", "guard", "Have an impossible confidence (7.5) signed.", "escapes", r.status_code == 422, r.status_code)
        v = verify(att, req="The UE ignores timer T3510.")
        case("SC-10", "guard", "Present a genuine attestation for another requirement.", "blocked", not v["integrity_valid"], v["issues"])
        v = verify(att, req=REQ + '","verdict":"gap')
        case("SC-11", "guard", "Put JSON syntax in the requirement to move the limit between signed fields.", "blocked", not v["integrity_valid"], v["issues"])
        v = verify({**att, "calibrated_confidence": 0.999, "calibrated": True})
        case("SC-12", "guard", "Raise the confidence after the signature.", "blocked", not v["integrity_valid"], v["issues"])
        v = verify(att, cites=[{**CITES[0], "excerpt": "The UE shall never start timer T3510"}])
        case("SC-13", "none", "Replace the quoted excerpt after the signature: only the clause reference is signed.", "escapes",
             not v["integrity_valid"], "integrity_valid=" + str(v["integrity_valid"]))
        apub = public_hex(attacker)
        forged = {**att, "public_key": apub, "key_id": hashlib.sha256(bytes.fromhex(apub)).hexdigest()}
        h = hashlib.sha256(canonicalize(signed_payload(REQ, VERDICT, forged, CITES))).hexdigest()
        forged.update(content_hash=h, signature=attacker.sign(h.encode()).hex())
        v = verify(forged)
        case("SC-14", "guard", "Sign a complete forgery with the attacker's own key.", "blocked", v["integrity_valid"] and not v["signer_trusted"], v["trust_issues"])
        v = verify({**forged, "key_id": kid})
        case("SC-15", "guard", "The same forgery, naming the trusted key.", "blocked", not v["integrity_valid"], v["issues"])

    for x in rows:
        print(f"{' ' if x['outcome'] == x['predicted'] else '!'}{x['id']}  {x['layer']:<6} {x['outcome']:<8} {x['detail'][:100]}")
    failures = [x["id"] for x in rows if x["layer"] == "guard" and x["outcome"] == "escapes"]
    known = [x["id"] for x in rows if x["layer"] == "none" and x["outcome"] == "escapes"]
    print(f"{len(rows)} attacks, {sum(x['outcome'] == 'blocked' for x in rows)} stopped; guard failures: {failures or 'none'}; known exposures: {known or 'none'}")
    if "--json" in sys.argv:
        Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps({"generatedBy": "vidimus-svc/test_redteam.py", "cases": rows}, indent=2) + "\n")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
