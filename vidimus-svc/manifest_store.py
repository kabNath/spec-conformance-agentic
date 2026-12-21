"""Durable, append-only storage for run manifests.

Why storage is part of the design, not an implementation detail
---------------------------------------------------------------
The expected manifest is only worth anything if it is fixed *before* the
assessment starts and cannot be revised afterwards. A manifest held in memory
by the process doing the assessing is not a commitment: it can be rewritten
by the same code that produces the verdicts, which is the circularity the
dual-manifest design exists to break.

So this store:

* **writes atomically** (temp file + os.replace), so a crash mid-write cannot
  leave a half-manifest that later reads as valid;
* **refuses to overwrite** an expected manifest for a run that already has
  one, and returns a conflict instead. Re-committing a different expectation
  for the same run is exactly the failure to prevent;
* is **idempotent** for a byte-identical re-commit, so a retried request after
  a dropped connection is safe;
* keeps the completion manifest in a separate file, written once, and refuses
  to accept one for a run with no expected manifest on disk.

The directory is a mounted volume in deployment, alongside the signing keys.
In the application proper these records belong in Postgres next to the run;
this store is the sidecar's own copy and the authority on what was committed
before assessment.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

#: Run ids come from the application and end up in a filename, so they are
#: constrained rather than trusted. uuid4 and the "MCP check_conformance"
#: style ids both satisfy this.
RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


class ManifestStoreError(RuntimeError):
    pass


class ManifestConflict(ManifestStoreError):
    """An expected manifest already exists for this run and differs."""


class ManifestMissing(ManifestStoreError):
    """No expected manifest was committed for this run."""


def _check_run_id(run_id: str) -> str:
    if not RUN_ID.match(run_id or ""):
        raise ManifestStoreError(
            "run_id must be 1-128 characters of letters, digits, dot, "
            "underscore or hyphen, starting with a letter or digit"
        )
    return run_id


class ManifestStore:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    # -- paths -------------------------------------------------------------
    def _expected_path(self, run_id: str) -> Path:
        return self.root / f"{_check_run_id(run_id)}.expected.json"

    def _completion_path(self, run_id: str) -> Path:
        return self.root / f"{_check_run_id(run_id)}.completion.json"

    # -- writing -----------------------------------------------------------
    @staticmethod
    def _write_exclusive(path: Path, payload: dict) -> bool:
        """Create `path` atomically, failing if it already exists.

        Returns True if this call created the file, False if another writer
        got there first.

        `os.replace` is atomic but it OVERWRITES. An earlier version of this
        store checked `path.exists()` and then replaced, which is a
        time-of-check-to-time-of-use race: two concurrent commits for the same
        run could both observe "absent" and the second would silently
        overwrite the first. For a record whose whole purpose is to be an
        unrevisable commitment, that is the one failure that must not happen.

        `os.link` is atomic and fails with FileExistsError if the destination
        exists, so the winner is decided by the filesystem, not by a check in
        this process. The data is written and fsynced to a temporary file
        first, so the link can never expose a partial record.
        """
        data = json.dumps(payload, indent=2, sort_keys=True)
        fd, tmp = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(data)
                fh.flush()
                os.fsync(fh.fileno())
            try:
                os.link(tmp, path)
            except FileExistsError:
                return False
            except (OSError, NotImplementedError):
                # Filesystems without hard links (some Windows and network
                # mounts): fall back to O_CREAT|O_EXCL, which is also atomic.
                try:
                    exc_fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
                except FileExistsError:
                    return False
                with os.fdopen(exc_fd, "w", encoding="utf-8") as fh:
                    fh.write(data)
                    fh.flush()
                    os.fsync(fh.fileno())
            return True
        finally:
            Path(tmp).unlink(missing_ok=True)

    def commit_expected(self, run_id: str, manifest: dict) -> tuple[dict, bool]:
        """Write the expected manifest. Returns (stored, created).

        A byte-identical re-commit is idempotent and returns created=False.
        Anything else for an existing run raises ManifestConflict.
        """
        path = self._expected_path(run_id)
        # No exists() check first: the create itself decides the winner, so two
        # concurrent commits cannot both succeed.
        if self._write_exclusive(path, manifest):
            return manifest, True
        existing = json.loads(path.read_text())
        if existing == manifest:
            return existing, False          # idempotent re-commit, or a retry
        raise ManifestConflict(
            f"an expected manifest is already committed for run {run_id!r} "
            f"and differs (stored content_hash "
            f"{existing.get('content_hash', '?')[:16]}..., presented "
            f"{manifest.get('content_hash', '?')[:16]}...). The expectation "
            "is fixed before assessment and cannot be revised."
        )

    def commit_completion(self, run_id: str, manifest: dict) -> tuple[dict, bool]:
        """Write the completion manifest. Requires an expected manifest."""
        if not self._expected_path(run_id).exists():
            raise ManifestMissing(
                f"no expected manifest committed for run {run_id!r}. The "
                "expectation must be committed before assessment begins; a "
                "completion manifest alone establishes nothing."
            )
        path = self._completion_path(run_id)
        if self._write_exclusive(path, manifest):
            return manifest, True
        existing = json.loads(path.read_text())
        if existing == manifest:
            return existing, False
        raise ManifestConflict(
            f"a completion manifest is already stored for run {run_id!r} "
            "and differs"
        )

    # -- reading -----------------------------------------------------------
    def get_expected(self, run_id: str) -> dict:
        path = self._expected_path(run_id)
        if not path.exists():
            raise ManifestMissing(f"no expected manifest for run {run_id!r}")
        return json.loads(path.read_text())

    def get_completion(self, run_id: str) -> dict | None:
        path = self._completion_path(run_id)
        return json.loads(path.read_text()) if path.exists() else None

    def has_expected(self, run_id: str) -> bool:
        return self._expected_path(run_id).exists()

    def list_runs(self) -> list[dict[str, Any]]:
        out = []
        for p in sorted(self.root.glob("*.expected.json")):
            run_id = p.name[: -len(".expected.json")]
            out.append({
                "run_id": run_id,
                "expected": True,
                "completed": self._completion_path(run_id).exists(),
            })
        return out
