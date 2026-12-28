"""End-to-end tests for the A3 manifest endpoints.

Walks the real workflow -- extraction commits the expectation, assessment
produces verdicts, completion is signed and reconciled -- and then breaks it
in each of the ways a root-only completeness check would miss.

Run: python vidimus-svc/test_manifest_api.py   (from the repository root)
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

TOKEN = secrets.token_hex(32)
FAILURES: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f"  [{detail}]" if detail and not cond else ""))
    if not cond:
        FAILURES.append(name)


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


REQUIREMENTS = {f"R{i:02d}": f"The node shall perform action {i}." for i in range(1, 7)}
ITEMS = [[rid, sha(txt)] for rid, txt in REQUIREMENTS.items()]
TEXT_HASHES = {rid: sha(txt) for rid, txt in REQUIREMENTS.items()}


def merkle_root_for(ids: list[str]) -> str:
    """A real root over the verdict leaves, as the pipeline would compute it."""
    from vidimus.audit.merkle import MerkleTree
    leaves = [json.dumps({"id": i, "verdict": "conformant"},
                         separators=(",", ":"), sort_keys=True).encode()
              for i in ids]
    return MerkleTree(leaves).root.hex()


def expected_body(run_id: str) -> dict:
    return {
        "run_id": run_id, "org_id_sha256": sha("org-acme"),
        "source_document_sha256": sha("impl-doc-v1"),
        "extractor_version": "1.4.0", "extractor_config_sha256": sha("cfg"),
        "spec_id": "ts38331", "spec_version": "19.3.0", "spec_release": "Rel-19",
        "items": ITEMS,
    }


def now(shift: float = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=shift)).isoformat()


def completion_body(run_id: str, ids: list[str], root: str | None = None,
                    status: str = "complete") -> dict:
    return {
        "run_id": run_id, "verdict_ids": ids,
        "committed_count": len(ITEMS), "abstention_count": 0,
        "merkle_root": root or merkle_root_for(ids),
        "calibration_version": "cal-102be0bdb9d1",
        "model_ids": {"assessor": "claude-sonnet-4.6", "verifier": "gemini-3.8-flash"},
        "guard_config": {"gap_guard": "verifier"},
        "started_at": now(), "completed_at": now(), "status": status,
    }


def main() -> int:
    from fastapi.testclient import TestClient

    tmp = tempfile.mkdtemp()

    # Generate the signing key up front and register it in a temporary
    # trusted-keys file, as a deployment does. Signing with an ephemeral key
    # that no verifier trusts is a legitimate FAILURE of the trust check, so a
    # test that wants a clean reconciliation has to register the key first.
    from cryptography.hazmat.primitives import serialization
    from vidimus.audit.keys import generate_keypair
    kp = generate_keypair()
    pem = kp.private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption()).decode()
    trusted = Path(tmp) / "trusted-keys.json"
    trusted.write_text(json.dumps({
        "schema": "vidimus-svc.trusted-keys.v1",
        "keys": [{"key_id": kp.fingerprint, "public_key": kp.public_key_hex,
                  "valid_from": "2020-01-01T00:00:00Z", "valid_until": None,
                  "note": "test key"}],
    }))

    os.environ.update({
        "VIDIMUS_AUTH_TOKEN": TOKEN,
        "VIDIMUS_KEYS_DIR": str(Path(tmp) / "keys"),
        "VIDIMUS_MANIFEST_DIR": str(Path(tmp) / "manifests"),
        "VIDIMUS_SIGNING_KEY_PEM": pem,
        "VIDIMUS_TRUSTED_KEYS": str(trusted),
    })
    os.environ.pop("VIDIMUS_ALLOW_EPHEMERAL", None)
    for m in ("main", "auth", "manifest_store"):
        sys.modules.pop(m, None)
    import main as svc

    H = {"Authorization": f"Bearer {TOKEN}"}
    all_ids = [i for i, _ in ITEMS]

    with TestClient(svc.app) as c:
        print("\n[1] the happy path: extract -> commit -> assess -> complete -> reconcile")
        r = c.post("/manifest/expected", json=expected_body("run-ok"), headers=H)
        check("expected manifest is committed", r.status_code == 200, f"{r.status_code} {r.text[:120]}")
        if r.status_code != 200:
            return 1
        exp_hash = r.json()["manifest_sha256"]
        check("commit reports it was created", r.json()["created"] is True)

        r = c.post("/manifest/complete",
                   json=completion_body("run-ok", all_ids), headers=H)
        check("completion manifest is signed and stored", r.status_code == 200,
              f"{r.status_code} {r.text[:120]}")
        comp = r.json()["manifest"]
        check("completion binds to the expected manifest by hash",
              comp["expected_manifest_sha256"] == exp_hash)

        r = c.post("/manifest/reconcile",
                   json={"run_id": "run-ok", "verdict_text_hashes": TEXT_HASHES,
                         "recomputed_merkle_root": comp["merkle_root"], "abstained_ids": []}, headers=H)
        rep = r.json()
        check("a clean run reconciles", rep["complete"] is True,
              json.dumps([k for k in rep["checks"] if not k["passed"]])[:200])
        from vidimus.audit.manifest import CHECKS
        check("every check of the library is reported",
              [k["name"] for k in rep["checks"]] == list(CHECKS))
        check("the commitment date is reported as declared, not proven",
              rep["commitment_time"]["basis"] == "declared")
        check("the report states what it does not establish",
              "factually correct" in rep["note"])

        print("\n[2] the expectation is immutable once committed")
        r = c.post("/manifest/expected", json=expected_body("run-ok"), headers=H)
        check("an identical re-commit is idempotent",
              r.status_code == 200 and r.json()["created"] is False,
              f"{r.status_code}")
        changed = expected_body("run-ok")
        changed["items"] = ITEMS[:-1]          # quietly drop a requirement
        r = c.post("/manifest/expected", json=changed, headers=H)
        check("a different re-commit is refused with 409", r.status_code == 409,
              f"{r.status_code}")
        check("the refusal explains why", "cannot be revised" in r.text)

        print("\n[3] completion requires a prior expectation")
        r = c.post("/manifest/complete",
                   json=completion_body("never-committed", all_ids), headers=H)
        check("completion without an expected manifest is refused",
              r.status_code == 409, f"{r.status_code}")
        check("the refusal names the ordering rule",
              "before assessment" in r.text)

        print("\n[4] omission: a worker dies, the root over what remains verifies")
        c.post("/manifest/expected", json=expected_body("run-omit"), headers=H)
        partial = all_ids[:-2]
        comp = c.post("/manifest/complete",
                      json=completion_body("run-omit", partial),
                      headers=H).json()["manifest"]
        rep = c.post("/manifest/reconcile",
                     json={"run_id": "run-omit", "verdict_text_hashes": TEXT_HASHES,
                           "recomputed_merkle_root": comp["merkle_root"], "abstained_ids": []},
                     headers=H).json()
        failed = {k["name"]: k for k in rep["checks"] if not k["passed"]}
        check("set integrity still passes (the root is honest)",
              "set_integrity" not in failed)
        check("omission is caught", "no_omissions" in failed)
        check("the missing ids are named",
              failed.get("no_omissions", {}).get("ids") == ["R05", "R06"],
              str(failed.get("no_omissions", {}).get("ids")))

        print("\n[5] duplicate masking an omission: cardinality alone would pass")
        c.post("/manifest/expected", json=expected_body("run-dup"), headers=H)
        dup = ["R01", "R01", "R02", "R03", "R04", "R05"]
        comp = c.post("/manifest/complete", json=completion_body("run-dup", dup),
                      headers=H).json()["manifest"]
        rep = c.post("/manifest/reconcile",
                     json={"run_id": "run-dup", "verdict_text_hashes": TEXT_HASHES,
                           "recomputed_merkle_root": comp["merkle_root"], "abstained_ids": []},
                     headers=H).json()
        by = {k["name"]: k for k in rep["checks"]}
        check("cardinality passes, as expected", by["cardinality"]["passed"])
        check("duplicates are caught", not by["no_duplicates"]["passed"])
        check("the hidden omission is caught too", not by["no_omissions"]["passed"])

        print("\n[6] substitution: same ids, one requirement's text changed")
        c.post("/manifest/expected", json=expected_body("run-sub"), headers=H)
        comp = c.post("/manifest/complete", json=completion_body("run-sub", all_ids),
                      headers=H).json()["manifest"]
        tampered = dict(TEXT_HASHES, R03=sha("an entirely different requirement"))
        rep = c.post("/manifest/reconcile",
                     json={"run_id": "run-sub", "verdict_text_hashes": tampered,
                           "recomputed_merkle_root": comp["merkle_root"], "abstained_ids": []},
                     headers=H).json()
        by = {k["name"]: k for k in rep["checks"]}
        check("substitution is caught", not by["identifier_integrity"]["passed"])
        check("ids alone still look correct", by["no_omissions"]["passed"]
              and by["cardinality"]["passed"])

        print("\n[7] wrong Merkle root")
        rep = c.post("/manifest/reconcile",
                     json={"run_id": "run-ok", "verdict_text_hashes": TEXT_HASHES,
                           "recomputed_merkle_root": "f" * 64}, headers=H).json()
        by = {k["name"]: k for k in rep["checks"]}
        check("a mismatched root is caught", not by["set_integrity"]["passed"])

        print("\n[8] unchecked inputs fail closed")
        rep = c.post("/manifest/reconcile", json={"run_id": "run-ok"},
                     headers=H).json()
        by = {k["name"]: k for k in rep["checks"]}
        check("no text hashes supplied -> identifier integrity fails",
              not by["identifier_integrity"]["passed"])
        check("no recomputed root supplied -> set integrity fails",
              not by["set_integrity"]["passed"])
        check("and the report is not 'complete'", rep["complete"] is False)

        print("\n[9] incomplete run")
        c.post("/manifest/expected", json=expected_body("run-unfinished"), headers=H)
        r = c.post("/manifest/reconcile", json={"run_id": "run-unfinished"}, headers=H)
        check("a run with no completion manifest is refused", r.status_code == 409,
              f"{r.status_code}")
        check("the refusal says it did not finish", "has not finished" in r.text)

        print("\n[10] binding: a completion that verifies but describes another run")
        c.post("/manifest/expected", json=expected_body("run-a"), headers=H)
        other = expected_body("run-b")
        other["org_id_sha256"] = sha("org-other")
        c.post("/manifest/expected", json=other, headers=H)
        c.post("/manifest/complete", json=completion_body("run-b", all_ids), headers=H)
        a_exp = c.get("/manifest/expected/run-a", headers=H).json()
        b_comp = json.loads((Path(tmp) / "manifests" / "run-b.completion.json").read_text())
        from vidimus.audit.manifest import (CompletionManifest, ExpectedManifest,
                                            reconcile as lib_reconcile)
        rep = lib_reconcile(ExpectedManifest(**a_exp), CompletionManifest(**b_comp),
                            verdict_text_hashes=TEXT_HASHES,
                            recomputed_merkle_root=b_comp["merkle_root"])
        by = {k.name: k for k in rep.checks}
        check("cross-run completion is caught by binding",
              not by["manifest_binding"].passed)
        check("both manifests are individually valid",
              by["signatures"].passed)

        print("\n[11] authentication covers the manifest endpoints")
        for path, payload in (("/manifest/expected", expected_body("x")),
                              ("/manifest/complete", completion_body("x", all_ids)),
                              ("/manifest/reconcile", {"run_id": "run-ok"})):
            check(f"{path} rejects an unauthenticated call",
                  c.post(path, json=payload).status_code == 401)
        check("/manifest/runs rejects an unauthenticated call",
              c.get("/manifest/runs").status_code == 401)

        print("\n[12] legacy compatibility: verdicts without a manifest still verify")
        att = c.post("/attest", json={
            "requirement": "The UE shall do X.", "verdict": "conformant",
            "assessor_confidence": 0.9, "verifier_confidence": 0.9,
            "verifier_agrees": True, "citations": [{"display": "5.3.3.2"}],
        }, headers=H).json()
        r = c.post("/verify", json={
            "requirement": "The UE shall do X.", "verdict": "conformant",
            "citations": [{"display": "5.3.3.2"}], "attestation": att,
        }, headers=H)
        check("a pre-manifest attestation still verifies",
              r.status_code == 200 and r.json()["integrity_valid"] is True,
              r.text[:120])
        check("verification does not require a run manifest",
              "manifest" not in r.json())

        print("\n[12b] an unregistered signer fails trust but not integrity")
        from vidimus.audit.manifest import ExpectedManifest, verify_manifest
        from vidimus.audit.manifest import reconcile as lib_reconcile2
        from vidimus.audit.manifest import CompletionManifest as CM2
        a_exp2 = ExpectedManifest(**c.get("/manifest/expected/run-ok", headers=H).json())
        ok, issues = verify_manifest(a_exp2)
        check("the stored manifest verifies on its own", ok, str(issues))
        rep = lib_reconcile2(a_exp2, CM2(**json.loads(
            (Path(tmp) / "manifests" / "run-ok.completion.json").read_text())),
            verdict_text_hashes=TEXT_HASHES,
            recomputed_merkle_root=None,
            trusted_key_ids=["0" * 64])
        by = {k.name: k for k in rep.checks}
        check("an unregistered signer fails the trust check",
              by["signer_trust"].outcome == "failed" and "not a trusted key" in by["signer_trust"].detail)
        check("and its signature is still reported as valid", by["signatures"].passed)

        def finish(run: str, abstained: list[str] = [], **over) -> tuple[int, dict]:
            """Commit, complete and reconcile one run; (status of /complete, report or refusal)."""
            c.post("/manifest/expected", json=expected_body(run), headers=H)
            r = c.post("/manifest/complete", json={**completion_body(run, all_ids), **over}, headers=H)
            if r.status_code != 200:
                return r.status_code, r.json()
            rep = c.post("/manifest/reconcile", headers=H, json={
                "run_id": run, "verdict_text_hashes": TEXT_HASHES, "abstained_ids": abstained,
                "recomputed_merkle_root": r.json()["manifest"]["merkle_root"]}).json()
            return 200, {**rep, "by": {k["name"]: k for k in rep["checks"]}}

        print("\n[12c] a failed run with complete evidence is not a complete run")
        for status in ("failed", "partial"):
            _, rep = finish(f"run-{status}", status=status)
            check(f"{status}: the evidence is complete", rep["evidence_complete"] is True)
            check(f"{status}: the run did not succeed and is not complete",
                  rep["execution"]["succeeded"] is False and rep["complete"] is False)
        check("an unknown status is refused", finish("run-status", status="done")[0] == 422)

        print("\n[12d] the commitment must come before the assessment")
        _, rep = finish("run-late", started_at=now(-3600))
        check("an assessment dated before the commitment is caught",
              not rep["by"]["chronology"]["passed"] and rep["complete"] is False)
        _, rep = finish("run-skew", started_at=now(-2))
        check("a small difference between two clocks is tolerated, and said",
              rep["by"]["chronology"]["passed"] and "clock difference allowed: 5 s" in rep["by"]["chronology"]["detail"])
        code, body = finish("run-date", started_at="yesterday")
        check("an unreadable date is refused before it is signed", code == 422 and "started_at" in body["detail"])

        print("\n[12e] counters")
        code, body = finish("run-count", committed_count=99)
        check("a wrong committed_count is refused before it is signed", code == 422 and "committed_count" in body["detail"])
        check("and the run can still be completed correctly", finish("run-count")[1]["complete"] is True)
        check("more abstentions than verdicts are refused", finish("run-abst", abstention_count=9)[0] == 422)
        check("abstentions that agree pass", finish("run-abst2", ["R02"], abstention_count=1)[1]["complete"] is True)
        _, rep = finish("run-abst3", ["R02", "R03"], abstention_count=1)
        check("abstentions that do not agree with the verdicts are caught", not rep["by"]["counters"]["passed"])

        print("\n[12f] trust ends with the key, not with the signature")
        good = trusted.read_text()
        def with_keys(**change) -> dict:
            doc = json.loads(good)
            doc["keys"] = [{**doc["keys"][0], **change}] if change else []
            trusted.write_text(json.dumps(doc))
            r = c.post("/manifest/reconcile", headers=H, json={
                "run_id": "run-ok", "verdict_text_hashes": TEXT_HASHES, "abstained_ids": [],
                "recomputed_merkle_root": merkle_root_for(all_ids)})
            return {"status": r.status_code, **{k["name"]: k for k in r.json().get("checks", [])}}
        try:
            for label, change in (("an empty list trusts nobody", {}),
                                  ("a retired key", {"valid_until": "2021-01-01T00:00:00Z"}),
                                  ("a key not valid yet", {"valid_from": "2099-01-01T00:00:00Z"})):
                k = with_keys(**change)
                check(f"{label}: the signer is not trusted, the signature is valid",
                      k["signer_trust"]["outcome"] == "failed" and k["signatures"]["passed"])
            check("a revocation this service would ignore is refused, not accepted silently",
                  with_keys(revoked_at="2026-01-01T00:00:00Z")["status"] == 503)
        finally:
            trusted.write_text(good)

        print("\n[13] run_id is constrained, not trusted")
        bad = expected_body("../../etc/passwd")
        r = c.post("/manifest/expected", json=bad, headers=H)
        check("a path-traversal run_id is refused", r.status_code == 422,
              f"{r.status_code}")

        print("\n[14] durability: the expectation survives a new store instance")
        from manifest_store import ManifestStore
        fresh = ManifestStore(Path(tmp) / "manifests")
        check("expected manifest is on disk and readable by a new process",
              fresh.has_expected("run-ok"))
        runs = {r["run_id"] for r in fresh.list_runs()}
        check("all committed runs are listed",
              {"run-ok", "run-omit", "run-dup", "run-sub", "run-a", "run-b"} <= runs,
              str(sorted(runs)))

    print()
    if FAILURES:
        print(f"{len(FAILURES)} FAILED: {', '.join(FAILURES)}")
        return 1
    print("all manifest API tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
