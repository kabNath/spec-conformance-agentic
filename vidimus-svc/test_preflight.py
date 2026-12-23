"""The preflight list must not drift from what the sidecar actually imports.

A hand-maintained list of required names is only useful while it is true. This
parses the sidecar's own sources with `ast` and compares them against
REQUIRED, so a new `from vidimus... import ...` that nobody added to the list
fails here rather than in CI against a resolved vidimus ref.

Run: python vidimus-svc/test_preflight.py   (or under pytest)
"""

from __future__ import annotations

import ast
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from preflight import REQUIRED, check  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent

#: Test modules exercise the library directly and may legitimately reach for
#: names the service itself does not import; the runtime modules are what the
#: deployed sidecar needs. Both are checked, with runtime treated as required.
RUNTIME_FILES = ("main.py", "auth.py", "calibration.py", "sign_document.py")


def _vidimus_imports(path: pathlib.Path) -> dict[str, set[str]]:
    """Every `from vidimus... import a, b` in one file."""
    found: dict[str, set[str]] = {}
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            if node.module == "vidimus" or node.module.startswith("vidimus."):
                found.setdefault(node.module, set()).update(
                    a.name for a in node.names)
        elif isinstance(node, ast.Import):
            for a in node.names:
                if a.name == "vidimus" or a.name.startswith("vidimus."):
                    found.setdefault(a.name, set())
    return found


def test_required_covers_every_runtime_import() -> None:
    gaps: list[str] = []
    for name in RUNTIME_FILES:
        path = HERE / name
        if not path.exists():
            continue
        for module, names in _vidimus_imports(path).items():
            if module not in REQUIRED:
                gaps.append(f"{name}: module {module} is imported but not in REQUIRED")
                continue
            for n in sorted(names - set(REQUIRED[module])):
                gaps.append(f"{name}: {module}.{n} is imported but not in REQUIRED")
    assert not gaps, (
        "vidimus-svc/preflight.py REQUIRED has drifted from the sidecar's own "
        "imports. Add the entries below, so a missing dependency is reported "
        "by preflight instead of as an import error deep inside main.py:\n  "
        + "\n  ".join(gaps))


def test_required_lists_nothing_the_sidecar_does_not_import() -> None:
    """The reverse drift: a stale entry claims a dependency that is gone."""
    imported: dict[str, set[str]] = {}
    for path in sorted(HERE.glob("*.py")):
        for module, names in _vidimus_imports(path).items():
            imported.setdefault(module, set()).update(names)
    stale = [m for m in REQUIRED if m not in imported]
    assert not stale, (
        "preflight REQUIRED names modules the sidecar no longer imports, so it "
        f"would block a perfectly good vidimus: {', '.join(sorted(stale))}")


def test_check_reports_the_installed_version_and_a_verdict() -> None:
    r = check()
    assert set(r) == {"vidimus_version", "missing_modules", "missing_names", "ok"}
    assert isinstance(r["ok"], bool)
    # `ok` must be exactly "nothing missing" — never true alongside a gap.
    assert r["ok"] == (not r["missing_modules"] and not r["missing_names"])


if __name__ == "__main__":
    failed = 0
    for fn in (test_required_covers_every_runtime_import,
               test_required_lists_nothing_the_sidecar_does_not_import,
               test_check_reports_the_installed_version_and_a_verdict):
        try:
            fn()
            print(f"ok   {fn.__name__}")
        except AssertionError as e:
            failed += 1
            print(f"FAIL {fn.__name__}\n     {e}")
    raise SystemExit(1 if failed else 0)
