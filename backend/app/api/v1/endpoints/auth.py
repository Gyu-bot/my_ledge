from fastapi import APIRouter, HTTPException, Request, Response, status

from app.core.config import get_settings
from app.core.security import has_web_session
from app.core.web_session import (
    SESSION_COOKIE,
    SESSION_COOKIE_PATH,
    SESSION_SECONDS,
    issue_session,
    login_throttle,
    verify_password,
)
from app.schemas.auth import LoginRequest, SessionResponse

router = APIRouter(prefix="/auth", tags=["auth"])


def _is_https(request: Request) -> bool:
    forwarded = request.headers.get("X-Forwarded-Proto", "")
    scheme = forwarded.split(",")[0].strip() or request.url.scheme
    return scheme.lower() == "https"


@router.get("/session", response_model=SessionResponse)
async def read_session(request: Request, response: Response) -> SessionResponse:
    response.headers["Cache-Control"] = "no-store"
    return SessionResponse(
        authenticated=has_web_session(request),
        password_configured=get_settings().web_password_hash is not None,
    )


# Sync on purpose: scrypt is CPU-bound, so it runs in the worker thread pool.
@router.post("/login", response_model=SessionResponse)
def login(
    payload: LoginRequest, request: Request, response: Response
) -> SessionResponse:
    settings = get_settings()
    if settings.web_password_hash is None or not settings.api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Web login is not configured.",
        )
    retry_after = login_throttle.begin_attempt()
    if retry_after:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts.",
            headers={"Retry-After": str(retry_after)},
        )
    password_hash = settings.web_password_hash.get_secret_value()
    if not verify_password(payload.password.get_secret_value(), password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong password."
        )
    login_throttle.reset()
    response.set_cookie(
        SESSION_COOKIE,
        issue_session(settings.api_key, password_hash),
        max_age=SESSION_SECONDS,
        path=SESSION_COOKIE_PATH,
        secure=_is_https(request),
        httponly=True,
        samesite="strict",
    )
    response.headers["Cache-Control"] = "no-store"
    return SessionResponse(authenticated=True, password_configured=True)


@router.post("/logout", response_model=SessionResponse)
async def logout(request: Request, response: Response) -> SessionResponse:
    response.delete_cookie(
        SESSION_COOKIE,
        path=SESSION_COOKIE_PATH,
        secure=_is_https(request),
        httponly=True,
        samesite="strict",
    )
    return SessionResponse(
        authenticated=False,
        password_configured=get_settings().web_password_hash is not None,
    )
