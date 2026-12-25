import hmac
from typing import Annotated

from fastapi import Header, HTTPException, Request, status

from app.core.config import get_settings
from app.core.web_session import (
    CLIENT_HEADER,
    CLIENT_HEADER_VALUE,
    SESSION_COOKIE,
    is_valid_session,
)

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def has_web_session(request: Request) -> bool:
    """True when the request carries a valid browser login cookie."""
    settings = get_settings()
    password_hash = settings.web_password_hash
    token = request.cookies.get(SESSION_COOKIE)
    if not token or not password_hash or not settings.api_key:
        return False
    return is_valid_session(token, settings.api_key, password_hash.get_secret_value())


def require_api_key(
    request: Request,
    x_api_key: Annotated[str | None, Header(alias="X-API-Key")] = None,
) -> None:
    """Accept the ``X-API-Key`` of an agent or the login cookie of the owner."""
    expected_api_key = get_settings().api_key
    if not expected_api_key:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="API key is not configured.",
        )
    if x_api_key is not None:
        if hmac.compare_digest(x_api_key.encode(), expected_api_key.encode()):
            return
    elif has_web_session(request):
        if (
            request.method in _SAFE_METHODS
            or request.headers.get(CLIENT_HEADER) == CLIENT_HEADER_VALUE
        ):
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Browser writes require the {CLIENT_HEADER} header.",
        )
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid API key.",
    )


def require_login(
    request: Request,
    x_api_key: Annotated[str | None, Header(alias="X-API-Key")] = None,
) -> None:
    """Router-level guard for every route except health and auth (T063)."""
    require_api_key(request, x_api_key)
