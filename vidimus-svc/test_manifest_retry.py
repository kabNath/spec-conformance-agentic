"""A retried manifest request is idempotent even when it is signed again a second later.

The service signs each request with the time in whole seconds (created_at, issued_at). A retry
after a dropped connection that crosses a second boundary used to differ byte for byte from the
stored manifest and was refused with 409. The clock is moved explicitly, so the test does not
depend on when it runs.

Run: python vidimus-svc/test_manifest_retry.py   (or under pytest)
"""
from __future__ import annotations

import os
import tempfile
from datetime import datetime, timedelta, timezone
from unittest import mock

TOKEN = "r" * 40
H = {"Authorization": f"Bearer {TOKEN}"}


class Clock:
    def __init__(self) -> None:
        self.t = datetime(2026, 12, 28, 10, 0, 0, tzinfo=timezone.utc)

    def now(self) -> str:
        return self.t.isoformat(timespec="seconds").replace("+00:00", "Z")


def _client(d: str):  # type: ignore[no-untyped-def]
    os.environ.update({"VIDIMUS_MANIFEST_DIR": f"{d}/m", "VIDIMUS_KEYS_DIR": f"{d}/k",
                       "VIDIMUS_ALLOW_EPHEMERAL": "1", "VIDIMUS_AUTH_TOKEN": TOKEN})
    import importlib
    import main
    importlib.reload(main)
    from fastapi.testclient import TestClient
    return TestClient(main.app)


def _expected(items: list[str]) -> dict:
    h = "0" * 64
    return {"run_id": "run-retry", "org_id_sha256": h, "source_document_sha256": h,
            "extractor_version": "1", "extractor_config_sha256": h, "spec_id": "ts38331",
            "spec_version": "19.3.0", "spec_release": "Rel-19", "items": items}


def test_retry_after_a_second_boundary_is_idempotent_and_keeps_the_first_signature() -> None:
    import importlib
    vm = importlib.import_module("vidimus.audit.manifest")  # `vidimus.audit` is shadowed by the decorator
    clock = Clock()
    items = [["R1", "1" * 64], ["R2", "2" * 64]]
    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", clock.now):
        c = _client(d)
        first = c.post("/manifest/expected", json=_expected(items), headers=H)
        assert first.status_code == 200 and first.json()["created"] is True, first.text[:300]
        clock.t += timedelta(seconds=2)                       # the retry is signed later
        again = c.post("/manifest/expected", json=_expected(items), headers=H)
        assert again.status_code == 200, f"a retry must not conflict: {again.status_code} {again.text[:200]}"
        assert again.json()["created"] is False
        assert again.json()["manifest"] == first.json()["manifest"], "the first signed manifest stands"
        assert again.json()["manifest_sha256"] == first.json()["manifest_sha256"]
        # a different expectation is still refused, whatever the time
        clock.t += timedelta(seconds=2)
        changed = c.post("/manifest/expected", json=_expected(items[:1]), headers=H)
        assert changed.status_code == 409, changed.text[:200]


def test_store_compares_content_and_key_not_signing_time() -> None:
    from manifest_store import ManifestConflict, ManifestStore
    base = {"run_id": "r", "expected_ids": ["a"], "key_id": "k1", "public_key": "p1",
            "created_at": "2026-12-28T10:00:00Z", "issued_at": "2026-12-28T10:00:00Z",
            "content_hash": "h1", "signature": "s1"}
    with tempfile.TemporaryDirectory() as d:
        s = ManifestStore(__import__("pathlib").Path(d))
        assert s.commit_expected("r", base) == (base, True)
        later = {**base, "created_at": "2026-12-28T10:00:03Z", "issued_at": "2026-12-28T10:00:03Z",
                 "content_hash": "h2", "signature": "s2"}
        assert s.commit_expected("r", later) == (base, False)
        for field, value in (("expected_ids", ["a", "b"]), ("key_id", "k2"), ("public_key", "p2")):
            try:
                s.commit_expected("r", {**later, field: value})
            except ManifestConflict:
                continue
            raise AssertionError(f"a different {field} must conflict")



# --- properties checked before publication ------------------------------------------------------

def _vm():  # type: ignore[no-untyped-def]
    import importlib
    return importlib.import_module("vidimus.audit.manifest")


def _items() -> list[list[str]]:
    return [["R1", "1" * 64], ["R2", "2" * 64], ["R3", "3" * 64]]


def _stored_bytes(d: str) -> bytes:
    from pathlib import Path
    (f,) = [p for p in Path(f"{d}/m").rglob("*") if p.is_file() and "expected" in p.name]
    return f.read_bytes()


def test_returned_manifest_is_the_first_one_and_its_signature_verifies() -> None:
    vm, clock = _vm(), Clock()
    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", clock.now):
        c = _client(d)
        first = c.post("/manifest/expected", json=_expected(_items()), headers=H).json()
        on_disk = _stored_bytes(d)
        clock.t += timedelta(seconds=5)
        again = c.post("/manifest/expected", json=_expected(_items()), headers=H).json()
        assert _stored_bytes(d) == on_disk, "a retry must not rewrite the stored manifest"
        m = vm.ExpectedManifest(**again["manifest"])
        ok, issues = vm.verify_manifest(m)
        assert ok, issues
        assert m.issued_at == "2026-12-28T10:00:00Z", "the first signing time stands, not the retry's"
        assert again["manifest_sha256"] == first["manifest_sha256"] == vm.manifest_sha256(m)


def test_every_change_of_the_committed_content_is_refused() -> None:
    vm, clock = _vm(), Clock()
    h = "f" * 64
    changes = {
        "items (one dropped)": {"items": _items()[:2]},
        "items (one added)": {"items": _items() + [["R4", "4" * 64]]},
        "items (text hash of one changed)": {"items": [["R1", h]] + _items()[1:]},
        "items (reordered: the digest is over the ordered pairs)": {"items": [_items()[1], _items()[0], _items()[2]]},
        "org": {"org_id_sha256": h},
        "source document": {"source_document_sha256": h},
        "extractor version": {"extractor_version": "2"},
        "extractor config": {"extractor_config_sha256": h},
        "spec id": {"spec_id": "ts38300"},
        "spec version": {"spec_version": "19.4.0"},
        "spec release": {"spec_release": "Rel-20"},
    }
    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", clock.now):
        c = _client(d)
        assert c.post("/manifest/expected", json=_expected(_items()), headers=H).status_code == 200
        on_disk = _stored_bytes(d)
        for label, change in changes.items():
            clock.t += timedelta(seconds=1)
            r = c.post("/manifest/expected", json={**_expected(_items()), **change}, headers=H)
            assert r.status_code in (409, 422), f"{label}: {r.status_code} {r.text[:160]}"
        assert _stored_bytes(d) == on_disk, "a refused change must leave the stored manifest intact"


def test_the_same_content_signed_by_another_key_is_refused() -> None:
    import importlib
    vm, clock = _vm(), Clock()
    keys = importlib.import_module("vidimus.audit.keys")
    other = keys.generate_keypair()            # in memory only, never written
    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", clock.now):
        c = _client(d)
        import main as svc  # reloaded by _client
        assert c.post("/manifest/expected", json=_expected(_items()), headers=H).status_code == 200
        on_disk = _stored_bytes(d)
        with mock.patch.object(svc, "get_signing_key", lambda: other):
            r = c.post("/manifest/expected", json=_expected(_items()), headers=H)
        assert r.status_code == 409, f"another signer must conflict: {r.status_code}"
        assert _stored_bytes(d) == on_disk


def test_completion_retry_is_idempotent_and_client_dates_are_part_of_the_content() -> None:
    vm, clock = _vm(), Clock()
    def root_for(ids: list[str]) -> str:
        import json
        from vidimus.audit.merkle import MerkleTree
        return MerkleTree([json.dumps({"id": i, "verdict": "conformant"}, separators=(",", ":"),
                                      sort_keys=True).encode() for i in ids]).root.hex()
    ids = ["R1", "R2", "R3"]
    body = {"run_id": "run-retry", "verdict_ids": ids, "committed_count": 3, "abstention_count": 0,
            "merkle_root": root_for(ids), "calibration_version": "cal-1",
            "started_at": "2026-12-28T10:00:01Z", "completed_at": "2026-12-28T10:00:02Z", "status": "complete"}
    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", clock.now):
        c = _client(d)
        assert c.post("/manifest/expected", json=_expected(_items()), headers=H).status_code == 200
        clock.t += timedelta(seconds=3)
        first = c.post("/manifest/complete", json=body, headers=H)
        assert first.status_code == 200, first.text[:300]
        clock.t += timedelta(seconds=2)
        again = c.post("/manifest/complete", json=body, headers=H)
        assert again.status_code == 200, f"a completion retry must not conflict: {again.text[:200]}"
        assert again.json()["manifest"] == first.json()["manifest"]
        for change in ({"completed_at": "2026-12-28T10:00:09Z"}, {"verdict_ids": ids[:2], "merkle_root": root_for(ids[:2])},
                       {"status": "partial"}, {"calibration_version": "cal-2"}):
            clock.t += timedelta(seconds=1)
            r = c.post("/manifest/complete", json={**body, **change}, headers=H)
            assert r.status_code in (409, 422), f"{change}: {r.status_code} {r.text[:160]}"


def test_concurrent_retries_signed_at_different_seconds() -> None:
    import threading
    from concurrent.futures import ThreadPoolExecutor
    vm = _vm()
    n = 12
    tick = {"i": 0}
    lock = threading.Lock()

    def ticking_now() -> str:                   # every signature gets its own second
        with lock:
            tick["i"] += 1
            t = datetime(2026, 12, 28, 10, 0, 0, tzinfo=timezone.utc) + timedelta(seconds=tick["i"])
        return t.isoformat(timespec="seconds").replace("+00:00", "Z")

    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", ticking_now):
        c = _client(d)
        gate = threading.Barrier(n)

        def same(_: int):  # type: ignore[no-untyped-def]
            gate.wait()
            return c.post("/manifest/expected", json=_expected(_items()), headers=H)

        with ThreadPoolExecutor(n) as ex:
            rs = list(ex.map(same, range(n)))
        assert [r.status_code for r in rs] == [200] * n, [r.status_code for r in rs]
        created = [r for r in rs if r.json()["created"]]
        assert len(created) == 1
        winner = created[0].json()["manifest"]
        assert all(r.json()["manifest"] == winner for r in rs), "every retry returns the winner's manifest"
        assert vm.verify_manifest(vm.ExpectedManifest(**winner))[0]

    with tempfile.TemporaryDirectory() as d, mock.patch.object(vm, "_utcnow", ticking_now):
        c = _client(d)
        gate = threading.Barrier(n)

        def different(k: int):  # type: ignore[no-untyped-def]
            gate.wait()
            return c.post("/manifest/expected", json=_expected([["R1", f"{k:064x}"]]), headers=H)

        with ThreadPoolExecutor(n) as ex:
            codes = sorted(r.status_code for r in ex.map(different, range(n)))
        assert codes == [200] + [409] * (n - 1), codes

if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok  ", name)
