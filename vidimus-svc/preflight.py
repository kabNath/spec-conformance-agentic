"""Check that the installed vidimus provides what this sidecar needs.

WHY THIS EXISTS. The sidecar's vidimus version is resolved by CI from the
branch name (.github/scripts/resolve-vidimus-ref.sh): the same branch name if
it exists upstream, otherwise `main`. A spec-conformance branch whose vidimus
work sits on a DIFFERENTLY NAMED branch therefore builds against `main`, and
every import this sidecar added lands as a ModuleNotFoundError five frames
deep inside main.py, which says nothing about why.

This states it instead. It is the merge-order constraint made executable: the
vidimus pull requests must merge before the spec-conformance branch that
depends on them, and until they do, this exits non-zero with the list of what
is missing.

    python vidimus-svc/preflight.py          # report and exit 0/1
    python vidimus-svc/preflight.py --json   # machine-readable

It imports modules and looks up names. It does not call anything, start a
server, read a key or touch the network.
"""

from __future__ import annotations

import importlib
import json
import sys

#: Module -> the names this sidecar imports from it. Keep in step with the
#: sidecar's own imports; test_preflight.py checks that this list does not
#: drift from what the source actually imports.
REQUIRED: dict[str, tuple[str, ...]] = {
    "vidimus.audit.canonical": ("canonicalize",),
    "vidimus.audit.keys": (
        "KeyPair", "generate_keypair", "load_keypair", "save_keypair",
        "public_key_from_hex",
    ),
    "vidimus.audit.signing": ("sign_hex", "verify_hex"),
    "vidimus.audit.manifest": (
        "CompletionManifest", "ExpectedManifest", "build_expected",
        "check_counters", "manifest_sha256", "reconcile", "sign_manifest",
    ),
    "vidimus.audit.trust": ("TrustedKey", "load_trusted_keys", "parse_time"),
    "vidimus.metrics": ("wilson_interval",),
    "vidimus.service": (
        "MIN_TOKEN_LENGTH", "AuthConfigError", "load_token",
        "token_fingerprint", "TokenPolicy",
    ),
}


def check() -> dict[str, object]:
    """What is present and what is missing, without raising."""
    missing_modules: list[str] = []
    missing_names: list[str] = []
    for module, names in sorted(REQUIRED.items()):
        try:
            mod = importlib.import_module(module)
        except ModuleNotFoundError:
            missing_modules.append(module)
            continue
        for name in names:
            if not hasattr(mod, name):
                missing_names.append(f"{module}.{name}")

    try:
        import vidimus

        version = getattr(vidimus, "__version__", "unknown")
    except ModuleNotFoundError:
        version = "not installed"
        if "vidimus" not in missing_modules:
            missing_modules.insert(0, "vidimus")

    return {
        "vidimus_version": version,
        "missing_modules": missing_modules,
        "missing_names": missing_names,
        "ok": not missing_modules and not missing_names,
    }


def main() -> int:
    result = check()
    if "--json" in sys.argv:
        print(json.dumps(result, indent=2))
        return 0 if result["ok"] else 1

    print(f"vidimus {result['vidimus_version']}")
    if result["ok"]:
        print("preflight ok: every module and name this sidecar imports is present.")
        return 0

    print("\nPREFLIGHT FAILED. The installed vidimus does not provide what this "
          "sidecar imports.\n")
    for m in result["missing_modules"]:           # type: ignore[union-attr]
        print(f"  missing module  {m}")
    for n in result["missing_names"]:             # type: ignore[union-attr]
        print(f"  missing name    {n}")
    print(
        "\nThis is almost always a MERGE-ORDER problem, not a broken install.\n"
        "CI resolves the vidimus ref from the branch name and falls back to\n"
        "`main` when no upstream branch of that name exists, so a sidecar that\n"
        "depends on unmerged vidimus work builds against main and fails here.\n"
        "\nResolve it in this order:\n"
        "  1. merge the vidimus pull requests that add the modules above;\n"
        "  2. then merge the spec-conformance branch that depends on them;\n"
        "  3. or, to test before either is merged, install vidimus from the\n"
        "     working branch:  pip install -e /path/to/vidimus\n"
        "\nDo not 'fix' this by deleting the imports: the sidecar needs them.\n"
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
