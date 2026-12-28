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


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok  ", name)
