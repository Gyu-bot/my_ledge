"""Single-owner browser login (T063).

The browser never receives ``API_KEY``. The owner types one password, the
backend checks it against ``WEB_PASSWORD_HASH`` and answers with a signed,
expiring HttpOnly cookie. Nothing is stored server-side: the signing key is
derived from ``API_KEY`` and the password hash, so rotating either one signs
every browser out.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import threading
import time

SESSION_COOKIE = "my_ledge_session"
SESSION_COOKIE_PATH = "/api"
SESSION_SECONDS = 30 * 24 * 60 * 60
# Required on cookie-authenticated writes. A page on another origin cannot send
# it without a CORS preflight, which covers same-site sibling subdomains that
# SameSite=Strict does not.
CLIENT_HEADER = "X-My-Ledge-Client"
CLIENT_HEADER_VALUE = "web"

MAX_PASSWORD_LENGTH = 256
_SCRYPT_N = 2**15
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_MAXMEM = 128 * 1024 * 1024


def _encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(
        password.encode(), salt=salt, n=n, r=r, p=p, maxmem=_SCRYPT_MAXMEM, dklen=32
    )


def hash_password(password: str) -> str:
    """``scrypt:n:r:p:salt:hash``. No ``$``, which Compose would interpolate."""
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, _SCRYPT_N, _SCRYPT_R, _SCRYPT_P)
    return ":".join(
        [
            "scrypt",
            str(_SCRYPT_N),
            str(_SCRYPT_R),
            str(_SCRYPT_P),
            _encode(salt),
            _encode(digest),
        ]
    )


def verify_password(password: str, stored: str) -> bool:
    """False for a wrong password and for an unreadable stored hash."""
    if len(password) > MAX_PASSWORD_LENGTH:
        return False
    try:
        scheme, n, r, p, salt, expected = stored.split(":")
        if scheme != "scrypt":
            return False
        actual = _scrypt(password, _decode(salt), int(n), int(r), int(p))
        return hmac.compare_digest(actual, _decode(expected))
    except ValueError:
        return False


def _signature(expires_at: int, api_key: str, password_hash: str) -> str:
    key = hmac.new(
        api_key.encode(), b"my-ledge-web-session:" + password_hash.encode(), "sha256"
    ).digest()
    return _encode(hmac.new(key, f"v1.{expires_at}".encode(), "sha256").digest())


def issue_session(api_key: str, password_hash: str, now: float | None = None) -> str:
    expires_at = int(time.time() if now is None else now) + SESSION_SECONDS
    return f"v1.{expires_at}.{_signature(expires_at, api_key, password_hash)}"


def is_valid_session(
    token: str, api_key: str, password_hash: str, now: float | None = None
) -> bool:
    try:
        version, expires_text, signature = token.split(".")
        expires_at = int(expires_text)
    except ValueError:
        return False
    if version != "v1":
        return False
    expected = _signature(expires_at, api_key, password_hash)
    if not hmac.compare_digest(signature.encode(), expected.encode()):
        return False
    return expires_at > (time.time() if now is None else now)


class LoginThrottle:
    """Caps password guesses for the whole process.

    One owner uses this app and requests arrive through proxies, so attempts
    are counted together instead of per address. An attempt is counted before
    the password is checked, so parallel guesses cannot slip past the cap.
    """

    def __init__(self, max_attempts: int = 10, window_seconds: int = 300) -> None:
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._attempts: list[float] = []
        self._lock = threading.Lock()

    def begin_attempt(self) -> int:
        """Count one attempt; return 0, or the seconds to wait when refused."""
        now = time.monotonic()
        with self._lock:
            self._attempts = [
                at for at in self._attempts if now - at < self._window_seconds
            ]
            if len(self._attempts) >= self._max_attempts:
                return max(1, int(self._attempts[0] + self._window_seconds - now) + 1)
            self._attempts.append(now)
            return 0

    def reset(self) -> None:
        with self._lock:
            self._attempts.clear()


login_throttle = LoginThrottle()
