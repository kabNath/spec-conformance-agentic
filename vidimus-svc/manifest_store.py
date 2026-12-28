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
* is **idempotent** for a re-commit of the same content and key (signing time aside), so a retried request after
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


def _fsync_dir(path: Path) -> None:
    """Make a new directory entry durable: fsync of the file alone does not cover its name after a power loss."""
    if os.name == "nt":     # directories cannot be opened there
        return
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _is_mount(path: Path) -> bool:
    """Is something mounted exactly here? os.path.ismount alone compares device numbers, so it misses a volume mounted
    inside another one of the same disk, which is what `VOLUME /data` plus a volume on a sub-directory gives."""
    if os.path.ismount(path):
        return True
    try:
        table = Path("/proc/self/mountinfo").read_text(encoding="utf-8")
    except OSError:
        return False
    here = os.path.realpath(path)
    return any(re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), line.split()[4]) == here for line in table.splitlines())


def _check_run_id(run_id: str) -> str:
    if not RUN_ID.fullmatch(run_id or ""):  # not match(): `$` also accepts a final line break
        raise ManifestStoreError(
            "run_id must be 1-128 characters of letters, digits, dot, "
            "underscore or hyphen, starting with a letter or digit"
        )
    return run_id


class ManifestStore:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def check_durable(self, require_mount: bool = False) -> None:
        """Raise unless commitments can be written here and, with `require_mount`, will outlive the container.

        Called at start-up. Without it a volume the service cannot write, or one that was never attached, shows up
        only as runs that carry no completeness claim: the application deliberately continues without a manifest.
        """
        if require_mount and not _is_mount(self.root):
            raise ManifestStoreError(
                f"{self.root} is not a mounted volume: run manifests would be lost when this machine stops")
        try:
            with tempfile.TemporaryFile(dir=self.root):
                pass
        except OSError as e:
            raise ManifestStoreError(f"{self.root} is not writable by uid {getattr(os, 'getuid', lambda: '?')()}: {e.strerror}") from e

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
            _fsync_dir(path.parent)
            return True
        finally:
            Path(tmp).unlink(missing_ok=True)

    # Fields the service writes at signing time. A retried request is signed again, so these
    # differ by the clock (whole seconds) even when the client sent exactly the same thing.
    _SIGNING_TIME_FIELDS = frozenset({"created_at", "issued_at", "content_hash", "signature"})

    @classmethod
    def _same_commitment(cls, existing: dict, presented: dict) -> bool:
        """True when two signed manifests commit to the same content with the same key.

        Every field is compared except the signing time and what depends on it (content hash,
        signature). The stored manifest is kept unchanged: the first signature stands.
        """
        def strip(m: dict) -> dict:
            return {k: v for k, v in m.items() if k not in cls._SIGNING_TIME_FIELDS}
        return strip(existing) == strip(presented)

    def commit_expected(self, run_id: str, manifest: dict) -> tuple[dict, bool]:
        """Write the expected manifest. Returns (stored, created).

        A re-commit of the same content with the same key is idempotent and returns the
        stored manifest with created=False, even if it was signed again a second later.
        Anything else for an existing run raises ManifestConflict.
        """
        path = self._expected_path(run_id)
        # No exists() check first: the create itself decides the winner, so two
        # concurrent commits cannot both succeed.
        if self._write_exclusive(path, manifest):
            return manifest, True
        existing = json.loads(path.read_text())
        if self._same_commitment(existing, manifest):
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
        if self._same_commitment(existing, manifest):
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
