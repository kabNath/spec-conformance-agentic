"""Authentication tests for the signing sidecar, including adversarial cases.

Run: python vidimus-svc/test_auth.py   (from the repository root)
"""

from __future__ import annotations

import os
import secrets
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

GOOD = secrets.token_hex(32)
FAILURES: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f"  [{detail}]" if detail and not cond else ""))
    if not cond:
        FAILURES.append(name)


def fresh_env(**over):
    for k in ("VIDIMUS_AUTH_TOKEN", "VIDIMUS_AUTH_TOKEN_FILE",
              "VIDIMUS_ALLOW_INSECURE"):
        os.environ.pop(k, None)
    os.environ.update({k: v for k, v in over.items() if v is not None})


def body():
    return {"requirement": "The UE shall do X.", "verdict": "conformant",
            "assessor_confidence": 0.9, "verifier_confidence": 0.9,
            "verifier_agrees": True, "citations": [{"display": "5.3.3.2"}]}


def main() -> int:
    import auth
    from auth import Authenticator, AuthConfigError, load_token

    print("\n[1] token loading policy")
    fresh_env()
    try:
        load_token()
        check("refuses to start with no token", False, "no exception raised")
    except AuthConfigError as e:
        check("refuses to start with no token", "Refusing to start" in str(e))

    fresh_env(VIDIMUS_AUTH_TOKEN="tooshort")
    try:
        load_token()
        check("rejects a short token", False)
    except AuthConfigError as e:
        check("rejects a short token", "shorter than" in str(e))

    fresh_env(VIDIMUS_AUTH_TOKEN=GOOD)
    tok, src = load_token()
    check("loads a token from the environment", tok == GOOD and "env" in src)

    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "tok"
        f.write_text(GOOD + "\n")
        fresh_env(VIDIMUS_AUTH_TOKEN_FILE=str(f))
        tok, src = load_token()
        check("loads a token from a file, trimming whitespace", tok == GOOD)

    fresh_env(VIDIMUS_AUTH_TOKEN_FILE="/nonexistent/token")
    try:
        load_token()
        check("unreadable token file is an error", False)
    except AuthConfigError as e:
        check("unreadable token file is an error", "cannot be read" in str(e))

    fresh_env(VIDIMUS_ALLOW_INSECURE="1")
    tok, src = load_token()
    check("insecure escape hatch works and is explicit", tok is None and "disabled" in src)

    print("\n[2] the token never reaches a log or an error message")
    a = Authenticator(GOOD, "test")
    from fastapi import HTTPException
    leaked = []
    for presented in (None, "Bearer wrong", "Basic " + GOOD, GOOD):
        try:
            a.check(presented)
        except HTTPException as e:
            if GOOD in str(e.detail):
                leaked.append(presented)
    check("no error message contains the token", not leaked)
    check("fingerprint is not the token", auth._fingerprint(GOOD) not in GOOD)

    print("\n[3] endpoint behaviour (FastAPI TestClient)")
    from fastapi.testclient import TestClient

    with tempfile.TemporaryDirectory() as keys:
        fresh_env(VIDIMUS_AUTH_TOKEN=GOOD)
        os.environ["VIDIMUS_KEYS_DIR"] = keys
        os.environ["VIDIMUS_MANIFEST_DIR"] = keys + "/manifests"  # default is /data, root only
        os.environ["VIDIMUS_ALLOW_EPHEMERAL"] = "1"
        for m in ("main", "auth"):
            sys.modules.pop(m, None)
        import main as svc

        with TestClient(svc.app) as c:
            check("/health is open", c.get("/health").status_code == 200)
            check("/pubkey is open", c.get("/pubkey").status_code == 200)

            for path, payload in (("/attest", body()),
                                  ("/verify", {"requirement": "x", "verdict": "y",
                                               "citations": [], "attestation": {}}),
                                  ("/sign-call", {"tool": "t", "org_id_sha256": "o",
                                                  "request_id": "r", "input_sha256": "i",
                                                  "outcome": "ok", "latency_ms": 1})):
                r = c.post(path, json=payload)
                check(f"{path} rejects a request with no credential",
                      r.status_code == 401, f"got {r.status_code}")
                r = c.post(path, json=payload,
                           headers={"Authorization": "Bearer " + secrets.token_hex(32)})
                check(f"{path} rejects a wrong token",
                      r.status_code == 403, f"got {r.status_code}")
                r = c.post(path, json=payload,
                           headers={"Authorization": "Basic " + GOOD})
                check(f"{path} rejects a non-Bearer scheme",
                      r.status_code == 401, f"got {r.status_code}")
                r = c.post(path, json=payload,
                           headers={"Authorization": "Bearer " + GOOD[:-1]})
                check(f"{path} rejects a truncated token",
                      r.status_code == 403, f"got {r.status_code}")

            r = c.post("/attest", json=body(),
                       headers={"Authorization": f"Bearer {GOOD}"})
            check("/attest accepts the right token and signs",
                  r.status_code == 200 and "signature" in r.json(),
                  f"got {r.status_code}")

            # the signature produced under auth must still verify normally
            if r.status_code == 200:
                from vidimus.audit.keys import public_key_from_hex
                from vidimus.audit.signing import verify_hex
                d = r.json()
                ok = verify_hex(public_key_from_hex(d["public_key"]),
                                d["signature"], d["content_hash"].encode())
                check("signature from an authenticated call still verifies", ok)

            r = c.post("/attest", json=body(),
                       headers={"Authorization": f"bearer {GOOD}"})
            check("scheme comparison is case-insensitive",
                  r.status_code == 200, f"got {r.status_code}")

    print("\n[4] insecure mode still serves (local development)")
    with tempfile.TemporaryDirectory() as keys:
        fresh_env(VIDIMUS_ALLOW_INSECURE="1")
        os.environ["VIDIMUS_KEYS_DIR"] = keys
        os.environ["VIDIMUS_MANIFEST_DIR"] = keys + "/manifests"  # default is /data, root only
        os.environ["VIDIMUS_ALLOW_EPHEMERAL"] = "1"
        for m in ("main", "auth"):
            sys.modules.pop(m, None)
        import main as svc2
        with TestClient(svc2.app) as c:
            check("unauthenticated call works when explicitly allowed",
                  c.post("/attest", json=body()).status_code == 200)

    print("\n[5] startup refuses when misconfigured")
    with tempfile.TemporaryDirectory() as keys:
        fresh_env()
        os.environ["VIDIMUS_KEYS_DIR"] = keys
        os.environ["VIDIMUS_MANIFEST_DIR"] = keys + "/manifests"  # default is /data, root only
        os.environ["VIDIMUS_ALLOW_EPHEMERAL"] = "1"
        for m in ("main", "auth"):
            sys.modules.pop(m, None)
        import main as svc3
        refused = False
        try:
            with TestClient(svc3.app) as c:
                c.get("/health")
        except AuthConfigError:
            refused = True
        except Exception as e:
            refused = isinstance(e.__cause__, AuthConfigError) or "Refusing" in str(e)
        check("app refuses to start with no token and no escape hatch", refused)

    print()
    if FAILURES:
        print(f"{len(FAILURES)} FAILED: {', '.join(FAILURES)}")
        return 1
    print("all authentication tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
