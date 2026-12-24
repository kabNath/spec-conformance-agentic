"""The manifest directory must be usable, and durable where that is demanded, or the service must not start.

Run: python vidimus-svc/test_manifest_durability.py   (or under pytest)
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest import mock

import manifest_store
from manifest_store import ManifestStore, ManifestStoreError

HERE = Path(__file__).resolve().parent


def _refusal(store: ManifestStore, **kw) -> str:
    try:
        store.check_durable(**kw)
    except ManifestStoreError as e:
        return str(e)
    return ""


def test_plain_directory_is_accepted_unless_a_mount_is_required() -> None:
    with tempfile.TemporaryDirectory() as d:
        store = ManifestStore(Path(d) / "m")
        assert _refusal(store) == ""
        assert "not a mounted volume" in _refusal(store, require_mount=True)
        with mock.patch.object(manifest_store, "_is_mount", return_value=True):
            assert _refusal(store, require_mount=True) == ""
        assert list(store.root.iterdir()) == [], "the probe must leave nothing behind"


def test_mount_detection_does_not_rely_on_the_device_number() -> None:
    if not Path("/proc/self/mountinfo").exists():
        return
    with mock.patch.object(manifest_store.os.path, "ismount", return_value=False):   # same disk as its parent
        assert manifest_store._is_mount(Path("/proc"))
        assert not manifest_store._is_mount(HERE)


def test_unwritable_directory_is_refused() -> None:
    with tempfile.TemporaryDirectory() as d:
        store = ManifestStore(Path(d))
        # patched rather than chmod'ed: the suite also runs as root, which ignores the mode
        with mock.patch.object(manifest_store.tempfile, "TemporaryFile", side_effect=PermissionError(13, "Permission denied")):
            assert "not writable" in _refusal(store)


def test_a_commit_flushes_the_directory_entry() -> None:
    with tempfile.TemporaryDirectory() as d, mock.patch.object(manifest_store, "_fsync_dir") as sync:
        store = ManifestStore(Path(d))
        store.commit_expected("r1", {"a": 1})
        sync.assert_called_once_with(Path(d))


def test_the_service_refuses_to_start_without_the_required_mount() -> None:
    code = "import main\nfrom fastapi.testclient import TestClient\nwith TestClient(main.app) as c: print(c.get('/health').status_code)"
    with tempfile.TemporaryDirectory() as d:
        env = {**os.environ, "VIDIMUS_MANIFEST_DIR": f"{d}/m", "VIDIMUS_KEYS_DIR": f"{d}/k",
               "VIDIMUS_ALLOW_EPHEMERAL": "1", "VIDIMUS_AUTH_TOKEN": "t" * 40}
        run = lambda **kw: subprocess.run([sys.executable, "-c", code], cwd=HERE, env={**env, **kw}, capture_output=True, text=True, timeout=60)
        ok = run()
        assert ok.returncode == 0 and "200" in ok.stdout, ok.stderr[-800:]
        bad = run(VIDIMUS_MANIFEST_REQUIRE_MOUNT="1")
        assert bad.returncode != 0 and "not a mounted volume" in bad.stderr, bad.stderr[-800:]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok  ", name)
