"""The runtime image must contain every local module the service imports.

The Dockerfile COPYs files by name, so a new `import foo` in main.py that nobody adds there builds a green image
that dies at start-up with ModuleNotFoundError. This happened with auth.py and manifest_store.py.

Run: python vidimus-svc/test_image_files.py   (or under pytest)
"""
from __future__ import annotations

import ast
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent


def _local_imports(name: str, seen: set[str]) -> set[str]:
    """Local modules reachable from `name`, transitively."""
    if name in seen:
        return seen
    seen.add(name)
    for node in ast.walk(ast.parse((HERE / name).read_text(encoding="utf-8"))):
        mods = ([node.module] if isinstance(node, ast.ImportFrom) and node.module
                else [a.name for a in node.names] if isinstance(node, ast.Import) else [])
        for m in mods:
            if (HERE / f"{m}.py").exists():
                _local_imports(f"{m}.py", seen)
    return seen


def test_runtime_stage_copies_every_local_module() -> None:
    dockerfile = (HERE / "Dockerfile").read_text(encoding="utf-8")
    runtime = dockerfile.split("AS runtime", 1)[1]
    copied = set(re.findall(r"vidimus-svc/(\S+\.py)", runtime))
    missing = _local_imports("main.py", set()) - copied
    assert not missing, f"imported by the service but not copied into the runtime image: {sorted(missing)}"


if __name__ == "__main__":
    test_runtime_stage_copies_every_local_module()
    print("ok   the runtime image copies every local module main.py imports")
