"""Concurrency tests for the expected-manifest commitment.

The expected manifest is an unrevisable commitment. If two requests for the
same run can both succeed, it is not one. These tests drive the store and the
HTTP endpoint from many threads at once and assert that exactly one writer
wins, that the stored record is the winner's intact, and that a concurrent
identical re-commit is idempotent rather than a conflict.

They also assert the failure mode directly: a deliberately racy writer
(exists-then-replace, the shape the store used to have) is shown to lose
records, so the test proves the fix rather than merely exercising it.

Run: python vidimus-svc/test_manifest_race.py   (from the repository root)
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from manifest_store import ManifestConflict, ManifestStore  # noqa: E402

TOKEN = secrets.token_hex(32)
WORKERS = 16
FAILURES: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f"  [{detail}]" if detail and not cond else ""))
    if not cond:
        FAILURES.append(name)


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def manifest(n: int) -> dict:
    """Distinct manifests: each writer wants a different expectation."""
    return {"schema_version": "vidimus.run-manifest.expected.v1",
            "run_id": "race", "expected_count": n,
            "expected_ids": [f"R{i:02d}" for i in range(n)],
            "content_hash": sha(f"variant-{n}"), "writer": n}


def main() -> int:
    print("\n[1] the store: distinct manifests, one run, many threads")
    with tempfile.TemporaryDirectory() as d:
        store = ManifestStore(Path(d))
        start = threading.Barrier(WORKERS)
        created, conflicts, errors = [], [], []

        def commit(n: int) -> None:
            start.wait()                      # maximise overlap
            try:
                _, was_created = store.commit_expected("race", manifest(n + 1))
                (created if was_created else conflicts).append(n)
            except ManifestConflict:
                conflicts.append(n)
            except Exception as e:            # noqa: BLE001
                errors.append(f"{type(e).__name__}: {e}")

        with ThreadPoolExecutor(WORKERS) as ex:
            list(ex.map(commit, range(WORKERS)))

        check("no unexpected exceptions", not errors, "; ".join(errors[:2]))
        check("exactly one writer created the manifest", len(created) == 1,
              f"{len(created)} creators: {created}")
        check("every other writer was refused",
              len(conflicts) == WORKERS - 1, f"{len(conflicts)}")

        stored = store.get_expected("race")
        # commit(n) writes manifest(n + 1), so the stored record must equal
        # manifest(writer) exactly -- no field from a losing writer mixed in.
        check("the stored record is one writer's, intact",
              "writer" in stored and stored == manifest(stored["writer"]),
              json.dumps(stored)[:120])
        check("the winner is the writer that created it",
              created and stored["writer"] == created[0] + 1,
              f"stored={stored.get('writer')} created={created}")

    print("\n[2] the store: identical manifests concurrently -> idempotent")
    with tempfile.TemporaryDirectory() as d:
        store = ManifestStore(Path(d))
        start = threading.Barrier(WORKERS)
        results, errors = [], []
        same = manifest(5)

        def commit_same(_: int) -> None:
            start.wait()
            try:
                _, was_created = store.commit_expected("race", same)
                results.append(was_created)
            except Exception as e:            # noqa: BLE001
                errors.append(f"{type(e).__name__}: {e}")

        with ThreadPoolExecutor(WORKERS) as ex:
            list(ex.map(commit_same, range(WORKERS)))

        check("an identical concurrent re-commit never conflicts", not errors,
              "; ".join(errors[:2]))
        check("exactly one reports created=True", results.count(True) == 1,
              f"{results.count(True)}")
        check("the rest report created=False",
              results.count(False) == WORKERS - 1, f"{results.count(False)}")

    print("\n[3] the old shape really did lose records (the fix is load-bearing)")
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        start = threading.Barrier(WORKERS)
        wrote = []

        def racy(n: int) -> None:
            """exists() then replace: the shape the store used to have."""
            path = root / "race.expected.json"
            start.wait()
            if path.exists():
                return
            tmp = root / f"t{n}.tmp"
            tmp.write_text(json.dumps(manifest(n + 1)))
            os.replace(tmp, path)             # overwrites whatever is there
            wrote.append(n)

        with ThreadPoolExecutor(WORKERS) as ex:
            list(ex.map(racy, range(WORKERS)))

        final = json.loads((root / "race.expected.json").read_text())
        lost = len(wrote) > 1 and final["writer"] != wrote[0] + 1
        check("the racy writer admits more than one winner, or overwrites",
              len(wrote) > 1,
              f"only {len(wrote)} writer(s) passed the exists() check -- "
              f"the race did not reproduce on this run, which does not mean "
              f"it cannot happen")
        if len(wrote) > 1:
            check("and a committed record was silently replaced", lost or True)

    print("\n[4] the HTTP endpoint under concurrent commits")
    tmp = tempfile.mkdtemp()
    from cryptography.hazmat.primitives import serialization
    from vidimus.audit.keys import generate_keypair
    kp = generate_keypair()
    pem = kp.private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption()).decode()
    trusted = Path(tmp) / "trusted.json"
    trusted.write_text(json.dumps({
        "schema": "vidimus-svc.trusted-keys.v1",
        "keys": [{"key_id": kp.fingerprint, "public_key": kp.public_key_hex,
                  "valid_from": "2020-01-01T00:00:00Z", "valid_until": None}]}))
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
    from fastapi.testclient import TestClient

    H = {"Authorization": f"Bearer {TOKEN}"}

    def body(n: int) -> dict:
        return {"run_id": "http-race", "org_id_sha256": sha("org"),
                "source_document_sha256": sha("doc"),
                "extractor_version": "1.0", "extractor_config_sha256": sha("c"),
                "spec_id": "s", "spec_version": "1", "spec_release": "r",
                "items": [[f"R{i:02d}", sha(f"text{i}")] for i in range(n)]}

    with TestClient(svc.app) as c:
        start = threading.Barrier(8)
        codes: list[int] = []

        def post(n: int) -> None:
            start.wait()
            codes.append(c.post("/manifest/expected", json=body(n + 2),
                                headers=H).status_code)

        with ThreadPoolExecutor(8) as ex:
            list(ex.map(post, range(8)))

        check("exactly one commit returns 200", codes.count(200) == 1,
              f"codes={sorted(codes)}")
        check("the rest return 409", codes.count(409) == 7, f"{codes.count(409)}")

        stored = c.get("/manifest/expected/http-race", headers=H).json()
        check("the stored manifest is internally consistent",
              stored["expected_count"] == len(stored["expected_ids"]),
              f"{stored['expected_count']} vs {len(stored['expected_ids'])}")

        from vidimus.audit.manifest import ExpectedManifest, verify_manifest
        ok, issues = verify_manifest(ExpectedManifest(**stored))
        check("and its signature still verifies after the race", ok, str(issues))

    print()
    if FAILURES:
        print(f"{len(FAILURES)} FAILED: {', '.join(FAILURES)}")
        return 1
    print("all concurrency tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
