"""Caller authentication for vidimus-svc.

THE IMPLEMENTATION LIVES IN THE LIBRARY NOW. This module's token loading and
header checking were the more complete of two copies -- they distinguished 401
from 403, sent a WWW-Authenticate challenge, read a token from a file as well
as a variable, enforced a minimum length, and logged only a fingerprint.
`vidimus.service` had only the single-variable form. So the code was promoted
INTO the library rather than deleted from here, and this module now delegates.

What stays local is what is local: PUBLIC_PATHS is this service's route list,
and require_auth is its FastAPI dependency.

Every public name this module exported is still exported, with the same
behaviour, so nothing importing it needs to change.

Configuration
-------------
    VIDIMUS_AUTH_TOKEN        the shared secret (preferred: a file)
    VIDIMUS_AUTH_TOKEN_FILE   path to a file holding it (Docker/Fly secret)
    VIDIMUS_ALLOW_INSECURE=1  local development only: run with no auth

Requires a Vidimus that provides vidimus.service.TokenPolicy. The pinned
commit in requirements.txt predates it; this module is on a branch whose merge
is gated on that pin moving.
"""

from __future__ import annotations

import logging

from vidimus.service import (MIN_TOKEN_LENGTH, AuthConfigError,  # noqa: F401
                             TokenPolicy, load_token, token_fingerprint)
from fastapi import Header

log = logging.getLogger("vidimus-svc.auth")

#: Endpoints reachable without a credential. Everything else is protected.
PUBLIC_PATHS = frozenset({"/health", "/pubkey"})

#: Kept as an alias: callers and tests import `Authenticator` by that name, and
#: renaming it would be a breaking change for no benefit. It IS TokenPolicy.
Authenticator = TokenPolicy

#: Also an alias. `_fingerprint` is private by name but test_auth.py calls it,
#: so it is part of this module's contract in practice; dropping it would make
#: a refactor look like a passing test suite until someone ran that script.
_fingerprint = token_fingerprint

__all__ = ["Authenticator", "AuthConfigError", "MIN_TOKEN_LENGTH",
           "PUBLIC_PATHS", "TokenPolicy", "load_token", "require_auth",
           "token_fingerprint"]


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
