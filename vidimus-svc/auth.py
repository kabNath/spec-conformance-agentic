"""Caller authentication for the signing sidecar.

Threat being closed
-------------------
`/attest` and `/sign-call` put an Ed25519 signature on whatever payload they
are handed. Unauthenticated, the service is a signing oracle: anything that
can reach it can obtain a signature that verifies against the production key
and is indistinguishable, to any verifier, from one the pipeline produced.
Network isolation was the only control, which makes a single misconfiguration
-- a published port, a shared Docker network, a sidecar moved to a hosted
platform -- sufficient to forge verdicts.

Design
------
* Shared bearer token, compared in constant time. The sidecar sits behind the
  app on a private network; a symmetric secret is proportionate, and avoids a
  second key-management problem on top of the signing key.
* The policy mirrors the signing key's: refuse to start with no secret unless
  VIDIMUS_ALLOW_INSECURE=1 is set explicitly for local development.
* `/health` and `/pubkey` stay open. Health must answer an orchestrator with
  no credential, and the public key is public by definition -- withholding it
  would break offline verification, which is the point of the system.
* Tokens are never logged. Only a short fingerprint of the accepted token is
  logged at startup, so an operator can tell which secret is loaded.

Configuration
-------------
    VIDIMUS_AUTH_TOKEN        the shared secret (preferred: a file)
    VIDIMUS_AUTH_TOKEN_FILE   path to a file holding it (Docker/Fly secret)
    VIDIMUS_ALLOW_INSECURE=1  local development only: run with no auth
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
from pathlib import Path

from fastapi import Header, HTTPException, status

log = logging.getLogger("vidimus-svc.auth")

#: Endpoints reachable without a credential. Everything else is protected.
PUBLIC_PATHS = frozenset({"/health", "/pubkey"})

MIN_TOKEN_LENGTH = 32


class AuthConfigError(RuntimeError):
    """Raised at startup when the authentication configuration is unusable."""


def _fingerprint(token: str) -> str:
    """A short, non-reversible label for logs. Never the token itself."""
    return hashlib.sha256(token.encode()).hexdigest()[:12]


def load_token() -> tuple[str | None, str]:
    """Return (token, source). A None token means authentication is disabled.

    Order: VIDIMUS_AUTH_TOKEN, then VIDIMUS_AUTH_TOKEN_FILE, then the
    insecure escape hatch. Refuses to start otherwise.
    """
    tok = os.getenv("VIDIMUS_AUTH_TOKEN")
    if tok:
        tok = tok.strip()
        if len(tok) < MIN_TOKEN_LENGTH:
            raise AuthConfigError(
                f"VIDIMUS_AUTH_TOKEN is shorter than {MIN_TOKEN_LENGTH} characters. "
                "Use at least 32 bytes of entropy, e.g. `openssl rand -hex 32`."
            )
        return tok, "env VIDIMUS_AUTH_TOKEN"

    path = os.getenv("VIDIMUS_AUTH_TOKEN_FILE")
    if path:
        try:
            tok = Path(path).read_text().strip()
        except OSError:
            raise AuthConfigError(
                "VIDIMUS_AUTH_TOKEN_FILE is set but the file cannot be read"
            ) from None
        if len(tok) < MIN_TOKEN_LENGTH:
            raise AuthConfigError(
                f"the token in VIDIMUS_AUTH_TOKEN_FILE is shorter than "
                f"{MIN_TOKEN_LENGTH} characters"
            )
        return tok, f"file {path}"

    if os.getenv("VIDIMUS_ALLOW_INSECURE") == "1":
        log.warning(
            "AUTHENTICATION DISABLED (VIDIMUS_ALLOW_INSECURE=1). Every caller "
            "that can reach this service can obtain a signature from the "
            "production key. Local development only."
        )
        return None, "disabled (VIDIMUS_ALLOW_INSECURE=1)"

    raise AuthConfigError(
        "No caller token configured. Set VIDIMUS_AUTH_TOKEN or "
        "VIDIMUS_AUTH_TOKEN_FILE. Refusing to start: without one, this "
        "service signs for anyone who can reach it. For LOCAL DEVELOPMENT "
        "ONLY, set VIDIMUS_ALLOW_INSECURE=1."
    )


class Authenticator:
    """Holds the expected token and checks presented credentials."""

    def __init__(self, token: str | None, source: str = "unknown"):
        self._token = token
        self.source = source
        self.enabled = token is not None
        if self.enabled:
            log.warning("caller authentication enabled: token=%s source=%s",
                        _fingerprint(token), source)  # type: ignore[arg-type]

    @classmethod
    def from_env(cls) -> "Authenticator":
        tok, src = load_token()
        return cls(tok, src)

    def check(self, authorization: str | None) -> None:
        """Raise HTTPException unless the header carries the right token."""
        if not self.enabled:
            return
        if not authorization:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="missing Authorization header",
                headers={"WWW-Authenticate": "Bearer"},
            )
        scheme, _, presented = authorization.partition(" ")
        if scheme.lower() != "bearer" or not presented:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authorization must be 'Bearer <token>'",
                headers={"WWW-Authenticate": "Bearer"},
            )
        # constant time: a length-sensitive or early-exit comparison leaks the
        # token one byte at a time to a caller who can measure latency.
        if not hmac.compare_digest(presented.strip(), self._token or ""):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="invalid token",
            )


async def require_auth(authorization: str | None = Header(default=None)) -> None:
    """FastAPI dependency. Bound to the app's Authenticator at startup.

    Falls back to building one from the environment if the app was created
    without running its lifespan (as a bare TestClient does). The policy is
    the same either way: no token and no escape hatch raises AuthConfigError
    rather than quietly allowing the call.
    """
    auth = require_auth.authenticator  # type: ignore[attr-defined]
    if auth is None:
        auth = Authenticator.from_env()
        require_auth.authenticator = auth  # type: ignore[attr-defined]
    auth.check(authorization)


require_auth.authenticator = None  # type: ignore[attr-defined]
