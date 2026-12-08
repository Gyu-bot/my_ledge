import pytest
from httpx import AsyncClient
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import date
from decimal import Decimal

from app.models.asset_snapshot import AssetSnapshot

PATH = "/api/v1/read/hygiene-summary"


async def test_hygiene_summary_requires_auth_and_rejects_unknown_parameters(
    async_client: AsyncClient, api_headers: dict[str, str]
) -> None:
    assert (await async_client.get(PATH)).status_code == 401
    response = await async_client.get(
        PATH, headers=api_headers, params={"start_date": "2026-02-01"}
    )
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", "start_date"]


async def test_hygiene_summary_empty_sources_and_index(
    async_client: AsyncClient, api_headers: dict[str, str]
) -> None:
    response = await async_client.get(PATH, headers=api_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "not_imported"
    assert body["status_reasons"][0]["code"] == "no_transactions_imported"
    rows = body["data"]["items"]
    assert len(rows) == 7
    assert all(row["count"] == 0 and row["as_of"] is None for row in rows)

    index = await async_client.get("/api/v1/read/index", headers=api_headers)
    entries = {entry["key"]: entry for entry in index.json()["entries"]}
    summary = entries["hygiene_summary"]
    assert summary["path"] == PATH
    assert not summary["parameters"]
    assert summary["availability"] == "live"


async def test_hygiene_summary_reports_snapshot_gaps_without_transactions(
    async_client: AsyncClient,
    db_session: AsyncSession,
    api_headers: dict[str, str],
) -> None:
    db_session.add(
        AssetSnapshot(
            snapshot_date=date(2026, 1, 31),
            side="asset",
            category="sample",
            product_name="snapshot account",
            amount=Decimal(100),
        )
    )
    await db_session.commit()
    response = await async_client.get(PATH, headers=api_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["as_of"]["transaction_as_of"] is None
    rows = {row["key"]: row for row in body["data"]["items"]}
    assert rows["asset_liquidity_metadata_missing"]["count"] == 1
    assert rows["asset_liquidity_metadata_missing"]["as_of"] == "2026-01-31"


async def test_hygiene_summary_handles_database_failure(
    async_client: AsyncClient,
    db_session: AsyncSession,
    api_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    original_execute = db_session.execute

    async def broken(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("database unavailable"))

    monkeypatch.setattr(db_session, "execute", broken)
    response = await async_client.get(PATH, headers=api_headers)
    assert response.status_code == 503
    error = response.json()
    assert error["status"] == "query_failed"
    assert error["surface"] == "hygiene_summary"
    assert "data" not in error
    assert "database unavailable" not in error["detail"]

    monkeypatch.setattr(db_session, "execute", original_execute)
    assert (await async_client.get(PATH, headers=api_headers)).status_code == 200
