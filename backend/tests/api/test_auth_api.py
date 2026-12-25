"""T063: browser login, and no financial read or write without credentials."""

from collections.abc import AsyncIterator, Iterator
import re

from fastapi.routing import APIRoute
from httpx import ASGITransport, AsyncClient
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import web_session
from app.core.config import get_settings
from app.core.database import get_db_session
from app.main import app

API_KEY = "test-api-key"
PASSWORD = "synthetic-password"
PASSWORD_HASH = web_session.hash_password(PASSWORD)
WEB = {"X-My-Ledge-Client": "web"}
READ = "/api/v1/transactions"
WRITE = "/api/v1/settings/analytics"
PUBLIC = {
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/auth/session"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/logout"),
}


@pytest.fixture(autouse=True)
def fresh_throttle() -> Iterator[None]:
    web_session.login_throttle.reset()
    yield
    web_session.login_throttle.reset()


@pytest.fixture
async def client(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[AsyncClient]:
    """The real app with no auth override."""
    monkeypatch.setenv("API_KEY", API_KEY)
    monkeypatch.setenv("WEB_PASSWORD_HASH", PASSWORD_HASH)
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://u:p@localhost:5432/none")
    get_settings.cache_clear()

    async def sessions() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = sessions
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as http:
        yield http
    app.dependency_overrides.clear()


async def sign_in(client: AsyncClient) -> None:
    response = await client.post("/api/v1/auth/login", json={"password": PASSWORD})
    assert response.status_code == 200


def _routes() -> list[tuple[str, str]]:
    return sorted(
        (method, route.path)
        for route in app.routes
        if isinstance(route, APIRoute)
        for method in route.methods
    )


async def test_every_route_except_health_and_auth_rejects_anonymous_calls(
    client: AsyncClient,
) -> None:
    routes = _routes()
    assert PUBLIC <= set(routes)
    assert len(routes) > 100
    allowed = []
    for method, path in routes:
        if (method, path) in PUBLIC:
            continue
        url = re.sub(r"\{[^}]+\}", "1", path)
        for headers in ({}, {"X-API-Key": "wrong"}, WEB):
            response = await client.request(method, url, headers=headers)
            if response.status_code != 401:
                allowed.append((method, path, response.status_code))
    assert allowed == []


async def test_api_key_still_reads_and_writes_without_the_browser_header(
    client: AsyncClient,
) -> None:
    headers = {"X-API-Key": API_KEY}
    assert (await client.get(READ, headers=headers)).status_code == 200
    assert (await client.patch(WRITE, headers=headers, json={})).status_code == 200


async def test_login_cookie_reads_and_writes_until_logout(client: AsyncClient) -> None:
    before = await client.get("/api/v1/auth/session")
    assert before.json() == {"authenticated": False, "password_configured": True}
    response = await client.post("/api/v1/auth/login", json={"password": PASSWORD})
    assert response.json() == {"authenticated": True, "password_configured": True}
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie
    assert "Path=/api" in cookie and "Max-Age=2592000" in cookie
    assert "Secure" not in cookie
    assert API_KEY not in cookie and PASSWORD_HASH not in cookie

    session = await client.get("/api/v1/auth/session")
    assert session.json()["authenticated"] is True
    assert session.headers["cache-control"] == "no-store"
    assert (await client.get(READ)).status_code == 200
    assert (await client.patch(WRITE, headers=WEB, json={})).status_code == 200

    await client.post("/api/v1/auth/logout")
    assert (await client.get(READ)).status_code == 401


async def test_cookie_write_without_the_browser_header_is_refused(
    client: AsyncClient,
) -> None:
    await sign_in(client)
    response = await client.patch(WRITE, json={})
    assert response.status_code == 403


async def test_wrong_api_key_is_not_rescued_by_a_cookie(client: AsyncClient) -> None:
    await sign_in(client)
    response = await client.get(READ, headers={"X-API-Key": "wrong"})
    assert response.status_code == 401


async def test_cookie_is_secure_behind_an_https_proxy(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"password": PASSWORD},
        headers={"X-Forwarded-Proto": "https"},
    )
    assert "Secure" in response.headers["set-cookie"]


async def test_wrong_passwords_are_refused_then_throttled(client: AsyncClient) -> None:
    for _ in range(10):
        response = await client.post("/api/v1/auth/login", json={"password": "wrong"})
        assert response.status_code == 401
        assert "set-cookie" not in response.headers
    response = await client.post("/api/v1/auth/login", json={"password": PASSWORD})
    assert response.status_code == 429
    assert 0 < int(response.headers["retry-after"]) <= 301


async def test_overlong_password_is_refused_without_echo(client: AsyncClient) -> None:
    secret = "p" * 300
    response = await client.post("/api/v1/auth/login", json={"password": secret})
    assert response.status_code == 401
    assert secret not in response.text


async def test_login_is_closed_when_no_password_is_configured(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await sign_in(client)
    monkeypatch.setenv("WEB_PASSWORD_HASH", "")
    get_settings.cache_clear()
    session = await client.get("/api/v1/auth/session")
    assert session.json() == {"authenticated": False, "password_configured": False}
    response = await client.post("/api/v1/auth/login", json={"password": PASSWORD})
    assert response.status_code == 503
    assert (await client.get(READ)).status_code == 401


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("API_KEY", "rotated-api-key"),
        ("WEB_PASSWORD_HASH", web_session.hash_password("another-password")),
    ],
)
async def test_rotating_the_key_or_password_signs_browsers_out(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    await sign_in(client)
    monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    assert (await client.get(READ)).status_code == 401


def test_session_tokens_expire_and_cannot_be_edited() -> None:
    token = web_session.issue_session(API_KEY, PASSWORD_HASH, now=1000)
    ends = 1000 + web_session.SESSION_SECONDS

    def valid(value: str, now: float = 1001) -> bool:
        return web_session.is_valid_session(value, API_KEY, PASSWORD_HASH, now=now)

    assert valid(token)
    assert not valid(token, now=ends)
    assert not valid(token.replace(str(ends), str(ends + 1)))
    for junk in ("", "v1", "v1.x.y", "v2" + token[2:], token + "x", "v1.1.é"):
        assert not valid(junk)


def test_password_hash_survives_compose_and_rejects_junk() -> None:
    assert "$" not in PASSWORD_HASH
    assert PASSWORD not in PASSWORD_HASH
    assert web_session.hash_password(PASSWORD) != PASSWORD_HASH
    assert web_session.verify_password(PASSWORD, PASSWORD_HASH)
    for stored in ("", "scrypt:1", "plain:1:1:1:a:b", "scrypt:x:8:1:a:b"):
        assert not web_session.verify_password(PASSWORD, stored)
