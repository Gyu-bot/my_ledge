"""T077. A completed installment is a reversible decision about specific rows."""

from datetime import date, time

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.nature_axes import TransactionNatureOverride
from app.models.transaction import Transaction
from app.services.metric_views import MONTHLY_FLOW_SUMMARY_VIEW
from app.services.monthly_projection_service import (
    _load_expense_lines,
    _partition_lines,
)

REVIEW = "/api/v1/installment-completion-reviews"
LINKS = "/api/v1/installment-transaction-links"
CANDIDATES = "/api/v1/installment-plan-candidates"
SUGGESTIONS = "/api/v1/installment-transaction-suggestions"


async def _seed(db: AsyncSession, *months: int, flagged: bool = True) -> list[int]:
    rows = [
        Transaction(
            date=date(2031, month, 10),
            time=time(9),
            type="지출",
            category_major="합성 분류",
            description="기기 할부",
            merchant="합성 상점",
            amount=-30_000,
            payment_method="합성 카드",
        )
        for month in months
    ]
    db.add_all(rows)
    await db.flush()
    ids = [row.id for row in rows]
    if flagged:
        db.add_all(
            TransactionNatureOverride(
                transaction_id=tx_id,
                installment_link_unconfirmed=True,
                source="migration",
            )
            for tx_id in ids
        )
    await db.commit()
    return ids


async def _mappings(client: AsyncClient, **params: bool) -> set[int]:
    response = await client.get(LINKS, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    ids = {row["transaction_id"] for row in body["items"]}
    assert len(ids) == body["total"]
    return ids


async def _check_unconfirmed(client, headers, ids):
    assert await _mappings(client, unconfirmed_only=True) == set(ids)
    hygiene = await client.get("/api/v1/read/hygiene-summary", headers=headers)
    item = next(
        item
        for item in hygiene.json()["data"]["items"]
        if item["key"] == "installment_link_unconfirmed"
    )
    assert (item["count"], item["amount"]) == (len(ids), len(ids) * 30_000)
    status = await client.get("/api/v1/read/data-status", headers=headers)
    classification = status.json()["data"]["classification"]
    assert classification["installment_link_unconfirmed_transaction_count"] == len(ids)


async def _change(client, headers, ids, *, action="complete", status=200, **extra):
    response = await client.put(
        REVIEW,
        headers=headers,
        json={"action": action, "transaction_ids": ids, **extra},
    )
    assert response.status_code == status, response.text
    if status == 200:
        assert response.json() == {"updated": len(ids)}


async def test_unconfirmed_completion_and_restore_preserve_ledger_and_flags(
    async_client, db_session, api_headers
):
    ids = await _seed(db_session, 1, 2, 3)
    flow = MONTHLY_FLOW_SUMMARY_VIEW
    totals = select(flow.c.period, flow.c.total_outflow, flow.c.residual).order_by(
        flow.c.period
    )
    before = (await db_session.execute(totals)).all()
    assert len(before) == 3
    await _check_unconfirmed(async_client, api_headers, ids)
    await _change(async_client, api_headers, ids[:2])
    await _check_unconfirmed(async_client, api_headers, ids[2:])
    assert await _mappings(async_client) == set(ids[2:])
    assert await _mappings(async_client, completed_only=True) == set(ids[:2])
    assert (await async_client.get(CANDIDATES)).json()["items"] == []
    assert (await db_session.execute(totals)).all() == before
    assert await db_session.scalar(select(InstallmentPlan.id)) is None
    assert await db_session.scalar(select(InstallmentTransactionLink.id)) is None
    flags = await db_session.scalars(
        select(TransactionNatureOverride.transaction_id).where(
            TransactionNatureOverride.installment_link_unconfirmed.is_(True)
        )
    )
    assert set(flags) == set(ids)

    # A stale restore must leave every selected review intact.
    await _change(async_client, api_headers, ids, action="restore", status=409)
    assert await _mappings(async_client, completed_only=True) == set(ids[:2])
    await _change(async_client, api_headers, ids[:2], action="restore")
    await _check_unconfirmed(async_client, api_headers, ids)
    assert await _mappings(async_client, completed_only=True) == set()
    assert (await db_session.execute(totals)).all() == before


async def test_completed_payment_keeps_its_forecast_bucket_without_a_missing_plan_warning(
    async_client, db_session, api_headers
):
    ids = await _seed(db_session, 1)
    day = date(2031, 1, 10)
    for action in ("complete", "restore"):
        await _change(async_client, api_headers, ids, action=action)
        lines = await _load_expense_lines(db_session, day, day)
        reasons = {"installment": []}
        buckets = _partition_lines(lines, day, [], [], reasons)
        assert [line["transaction_id"] for line in buckets["installment"]] == ids
        assert not buckets["variable"]
        assert bool(reasons["installment"]) is (action == "restore")


async def test_completion_is_not_a_permanent_series_dismissal(
    async_client, db_session, api_headers
):
    ids = await _seed(db_session, 1, 2, 3, flagged=False)
    [original] = (await async_client.get(CANDIDATES)).json()["items"]
    key = original["series_key"]
    # A newly observed payment changes the candidate after the screen loaded.
    ids += await _seed(db_session, 4, flagged=False)
    await _change(async_client, api_headers, ids[:3], series_key=key, status=409)
    await _change(async_client, api_headers, ids, status=409)
    assert await _mappings(async_client, completed_only=True) == set()
    await _change(async_client, api_headers, ids, series_key=key)
    assert await _mappings(async_client, completed_only=True) == set(ids)
    assert (
        await async_client.get(CANDIDATES, params={"include_dismissed": True})
    ).json()["items"] == []
    assert await db_session.scalar(select(InstallmentPlan.id)) is None

    new_ids = await _seed(db_session, 5, 6, 7, flagged=False)
    [fresh] = (await async_client.get(CANDIDATES)).json()["items"]
    assert fresh["series_key"] == key
    assert fresh["transaction_ids"] == new_ids
    await _change(async_client, api_headers, ids[-1:], action="restore")
    assert await _mappings(async_client, completed_only=True) == set(ids[:-1])
    [restored] = (await async_client.get(CANDIDATES)).json()["items"]
    assert restored["transaction_ids"] == ids[-1:] + new_ids
    assert await _mappings(async_client, unconfirmed_only=True) == set()


async def test_existing_links_survive_and_suggestions_follow_completion(
    async_client, db_session, api_headers
):
    first, second = await _seed(db_session, 1, 2)
    plan = InstallmentPlan(
        display_name="합성 계획",
        merchant="합성 상점",
        total_installments=2,
        monthly_amount=30_000,
        first_payment_date=date(2031, 1, 10),
    )
    db_session.add(plan)
    await db_session.flush()
    plan_id = plan.id
    db_session.add(
        InstallmentTransactionLink(
            transaction_id=first,
            installment_plan_id=plan_id,
            installment_number=1,
        )
    )
    await db_session.commit()
    await _change(async_client, api_headers, [second, first], status=409)
    assert await _mappings(async_client, completed_only=True) == set()
    assert (await async_client.get(SUGGESTIONS)).json()["total"] == 1
    await _change(async_client, api_headers, [second])
    assert (await async_client.get(SUGGESTIONS)).json()["total"] == 0
    assert await _mappings(async_client) == {first}
    # Stale manual and suggestion-driven writes cannot resurrect a completed payment.
    target = {"installment_plan_id": plan_id, "installment_number": 2}
    manual = await async_client.put(
        f"/api/v1/transactions/{second}/installment-link",
        headers=api_headers,
        json=target,
    )
    bulk = await async_client.put(
        "/api/v1/transactions/installment-links/bulk",
        headers=api_headers,
        json={
            "transaction_ids": [second],
            "installment_plan_id": plan_id,
            "start_installment_number": 2,
        },
    )
    accepted = await async_client.post(
        "/api/v1/transactions/installment-links/accept-suggestions",
        headers=api_headers,
        json={"items": [dict(target, transaction_id=second)]},
    )
    assert manual.status_code == bulk.status_code == accepted.status_code == 409
    await _change(async_client, api_headers, [second], action="restore")
    [suggestion] = (await async_client.get(SUGGESTIONS)).json()["items"]
    assert suggestion["transaction"]["transaction_id"] == second
    link = (
        await async_client.get(f"/api/v1/transactions/{first}/installment-link")
    ).json()["link"]
    assert (link["installment_plan_id"], link["installment_number"]) == (plan_id, 1)


@pytest.mark.parametrize(
    "invalid",
    [
        {"currency": "USD"},
        {"type": "수입"},
        {"is_deleted": True},
        {"source_lifecycle_status": "superseded"},
    ],
)
async def test_ineligible_transaction_rejects_entire_batch(
    async_client, db_session, api_headers, invalid
):
    ids = await _seed(db_session, 1, 2)
    row = await db_session.get(Transaction, ids[1])
    for key, value in invalid.items():
        setattr(row, key, value)
    await db_session.commit()
    await _change(async_client, api_headers, ids, status=409)
    assert await _mappings(async_client, unconfirmed_only=True) == {ids[0]}
    assert await _mappings(async_client, completed_only=True) == set()


async def test_completion_requires_auth_and_valid_selection(
    async_client, db_session, api_headers
):
    ids = await _seed(db_session, 1)
    for action in ("complete", "restore"):
        await _change(async_client, {}, ids, action=action, status=401)
    conflicting = await async_client.get(
        LINKS, params={"unconfirmed_only": True, "completed_only": True}
    )
    assert conflicting.status_code == 422
    await _change(
        async_client,
        api_headers,
        ids,
        action="restore",
        series_key="a" * 64,
        status=422,
    )
    for invalid in ([], [0], [True], ids * 2, list(range(1, 202))):
        await _change(async_client, api_headers, invalid, status=422)
    assert await _mappings(async_client, unconfirmed_only=True) == set(ids)
