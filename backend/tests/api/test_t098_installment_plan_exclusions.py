"""T098. Exact amounts win, equal ones stay human, and a person can say "not this plan"."""

from datetime import date, time

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_plan_exclusion import InstallmentPlanExclusion
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.transaction import Transaction
from app.services.monthly_projection_service import (
    _load_expense_lines,
    _partition_lines,
)

SUGGESTIONS = "/api/v1/installment-transaction-suggestions"
EXCLUSIONS = "/api/v1/installment-plan-exclusions"
ACCEPT = "/api/v1/transactions/installment-links/accept-suggestions"
LINKS = "/api/v1/installment-transaction-links"
CANDIDATES = "/api/v1/installment-plan-candidates"
FIRST = date(2031, 1, 10)


async def _plan(
    db: AsyncSession, name: str, amount: int, *, method: str | None = "합성 카드"
) -> int:
    plan = InstallmentPlan(
        display_name=name,
        merchant="합성 상점",
        payment_method=method,
        total_installments=12,
        monthly_amount=amount,
        first_payment_date=FIRST,
    )
    db.add(plan)
    await db.commit()
    return plan.id


async def _tx(
    db: AsyncSession, amount: int, *, day: date = FIRST, **fields: object
) -> int:
    row = Transaction(
        **{
            "date": day,
            "time": time(9),
            "type": "지출",
            "category_major": "합성 분류",
            "description": "합성 결제",
            "merchant": "합성 상점",
            "amount": -amount,
            "payment_method": "합성 카드",
            **fields,
        }
    )
    db.add(row)
    await db.commit()
    return row.id


async def _link(db: AsyncSession, tx: int, plan: int, number: int = 1) -> None:
    db.add(
        InstallmentTransactionLink(
            transaction_id=tx,
            installment_plan_id=plan,
            installment_number=number,
            source="manual",
        )
    )
    await db.commit()


async def _pairs(client: AsyncClient, **params: object) -> dict:
    response = await client.get(SUGGESTIONS, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == len(body["items"])
    return {
        (item["transaction"]["transaction_id"], item["installment_plan_id"]): (
            "excluded"
            if item["review_status"] == "not_this_plan"
            else item["conflict_reason"]
        )
        for item in body["items"]
    }


async def _review(client, headers, tx, plan, action="exclude", status=200):
    response = await client.put(
        EXCLUSIONS,
        headers=headers,
        json={"action": action, "transaction_id": tx, "installment_plan_id": plan},
    )
    assert response.status_code == status, response.text
    return response.json()


async def test_same_day_payments_with_near_amounts_go_to_their_exact_plans(
    async_client, db_session, api_headers
):
    a, b = (
        await _plan(db_session, "가", 100_000),
        await _plan(db_session, "나", 104_000),
    )
    pay_a, pay_b = await _tx(db_session, 100_000), await _tx(db_session, 104_000)
    assert await _pairs(async_client) == {(pay_a, a): None, (pay_b, b): None}
    # The plan filter must not resurrect the discarded near-amount pair.
    assert await _pairs(async_client, installment_plan_id=a) == {(pay_a, a): None}
    accepted = await async_client.post(
        ACCEPT,
        headers=api_headers,
        json={
            "items": [
                {
                    "transaction_id": tx,
                    "installment_plan_id": plan,
                    "installment_number": 1,
                }
                for tx, plan in ((pay_a, a), (pay_b, b))
            ]
        },
    )
    assert accepted.status_code == 200, accepted.text
    assert await _pairs(async_client) == {}


async def test_near_amount_loses_its_installment_to_an_exact_or_linked_payment(
    async_client, db_session
):
    plan = await _plan(db_session, "가", 100_000)
    near = await _tx(db_session, 101_000)
    assert await _pairs(async_client) == {(near, plan): None}
    exact = await _tx(db_session, 100_000)
    assert await _pairs(async_client) == {(exact, plan): None}
    await _link(db_session, exact, plan)
    # The ordinary purchase leaves both the suggestions and the link worklist.
    assert await _pairs(async_client) == {}
    links = (await async_client.get(LINKS, params={"linked": "unlinked"})).json()
    assert links["total"] == 0
    # An exact duplicate still needs a person.
    again = await _tx(db_session, 100_000)
    assert await _pairs(async_client) == {
        (again, plan): "installment_number_already_linked"
    }


async def test_near_amounts_without_an_exact_match_stay_ambiguous(
    async_client, db_session
):
    a, b = (
        await _plan(db_session, "가", 100_000),
        await _plan(db_session, "나", 104_000),
    )
    tx = await _tx(db_session, 101_000)
    assert await _pairs(async_client) == dict.fromkeys(
        [(tx, a), (tx, b)], "ambiguous_plan_match"
    )


async def test_equal_plans_are_chosen_by_a_person_and_the_other_payment_follows(
    async_client, db_session, api_headers
):
    a, b = (
        await _plan(db_session, "가", 100_000),
        await _plan(db_session, "나", 100_000),
    )
    one, two = await _tx(db_session, 100_000), await _tx(db_session, 100_000)
    assert await _pairs(async_client) == dict.fromkeys(
        [(one, a), (one, b), (two, a), (two, b)], "ambiguous_plan_match"
    )
    refused = await async_client.post(
        ACCEPT,
        headers=api_headers,
        json={
            "items": [
                {
                    "transaction_id": one,
                    "installment_plan_id": a,
                    "installment_number": 1,
                }
            ]
        },
    )
    assert refused.status_code == 409
    chosen = await async_client.put(
        f"/api/v1/transactions/{one}/installment-link",
        headers=api_headers,
        json={"installment_plan_id": a, "installment_number": 1},
    )
    assert chosen.status_code == 200, chosen.text
    assert await _pairs(async_client) == {(two, b): None}


async def test_a_stale_link_on_the_exact_plan_still_beats_another_near_plan(
    async_client, db_session
):
    a = await _plan(db_session, "가", 100_000)
    await _plan(db_session, "나", 104_000)
    await _link(db_session, await _tx(db_session, 100_000, is_deleted=True), a)
    tx = await _tx(db_session, 100_000)
    assert await _pairs(async_client) == {(tx, a): "inactive_installment_link"}


async def test_exclusion_is_per_pair_resolves_the_rest_and_can_be_restored(
    async_client, db_session, api_headers
):
    a, b = (
        await _plan(db_session, "가", 100_000),
        await _plan(db_session, "나", 100_000),
    )
    tx = await _tx(db_session, 100_000)
    assert await _review(async_client, api_headers, tx, a) == {"updated": 1}
    assert await _review(async_client, api_headers, tx, a) == {"updated": 0}
    assert await _pairs(async_client) == {(tx, b): None}
    assert await _pairs(async_client, include_dismissed=True) == {
        (tx, b): None,
        (tx, a): "excluded",
    }
    listed = await async_client.get(SUGGESTIONS, params={"include_dismissed": True})
    assert [item["is_usable"] for item in listed.json()["items"]] == [True, False]
    refused = await async_client.post(
        ACCEPT,
        headers=api_headers,
        json={
            "items": [
                {
                    "transaction_id": tx,
                    "installment_plan_id": a,
                    "installment_number": 1,
                }
            ]
        },
    )
    assert refused.status_code == 409
    # Another payment of the excluded plan is untouched.
    later = await _tx(db_session, 100_000, day=date(2031, 2, 10))
    assert (later, a) in await _pairs(async_client)
    assert await _review(async_client, api_headers, tx, a, "restore") == {"updated": 1}
    assert (await _pairs(async_client))[(tx, a)] == "ambiguous_plan_match"


async def test_an_excluded_exact_payment_frees_the_near_one(
    async_client, db_session, api_headers
):
    plan = await _plan(db_session, "가", 100_000)
    exact, near = await _tx(db_session, 100_000), await _tx(db_session, 101_000)
    await _review(async_client, api_headers, exact, plan)
    assert await _pairs(async_client) == {(near, plan): None}


async def test_an_explicit_link_overrides_the_exclusion(
    async_client, db_session, api_headers
):
    plan = await _plan(db_session, "가", 100_000)
    ids = [
        await _tx(db_session, 100_000, day=date(2031, month, 10)) for month in (1, 2)
    ]
    for tx in ids:
        await _review(async_client, api_headers, tx, plan)
    single = await async_client.put(
        f"/api/v1/transactions/{ids[0]}/installment-link",
        headers=api_headers,
        json={"installment_plan_id": plan, "installment_number": 1},
    )
    assert single.status_code == 200, single.text
    bulk = await async_client.put(
        "/api/v1/transactions/installment-links/bulk",
        headers=api_headers,
        json={
            "transaction_ids": ids[1:],
            "installment_plan_id": plan,
            "start_installment_number": 2,
        },
    )
    assert bulk.status_code == 200, bulk.text
    assert (await db_session.scalars(select(InstallmentPlanExclusion))).all() == []


async def test_exclusion_rejects_stale_malformed_and_unauthenticated_requests(
    async_client, db_session, api_headers
):
    plan = await _plan(db_session, "가", 100_000)
    unrelated = await _tx(
        db_session, 100_000, merchant="다른 상점", description="다른 결제"
    )
    linked = await _tx(db_session, 100_000)
    await _link(db_session, linked, plan)
    for tx in (unrelated, linked, 999_999):
        await _review(async_client, api_headers, tx, plan, status=409)
    await _review(async_client, api_headers, 0, plan, status=422)
    await _review(async_client, api_headers, unrelated, plan, "dismiss", status=422)
    denied = await async_client.put(
        EXCLUSIONS,
        json={
            "action": "exclude",
            "transaction_id": unrelated,
            "installment_plan_id": plan,
        },
    )
    assert denied.status_code == 401
    assert (await db_session.scalars(select(InstallmentPlanExclusion))).all() == []


async def test_forecast_stops_treating_an_excluded_payment_as_the_plan(
    async_client, db_session, api_headers
):
    plan_id = await _plan(db_session, "가", 100_000)
    tx = await _tx(db_session, 100_000)
    plan = await db_session.get(InstallmentPlan, plan_id)

    async def buckets():
        lines = await _load_expense_lines(db_session, FIRST, FIRST)
        return {
            kind
            for kind, rows in _partition_lines(
                lines, FIRST, [plan], [], {"installment": []}
            ).items()
            if rows
        }

    assert await buckets() == {"installment"}
    await _review(async_client, api_headers, tx, plan_id)
    assert "installment" not in await buckets()
    await _review(async_client, api_headers, tx, plan_id, "restore")
    assert await buckets() == {"installment"}


@pytest.mark.parametrize("excluded", [False, True])
async def test_an_excluded_series_can_become_its_own_plan_candidate(
    async_client, db_session, api_headers, excluded
):
    plan = await _plan(db_session, "가", 100_000)
    ids = [
        await _tx(db_session, 100_000, day=date(2031, month, 10)) for month in (1, 2, 3)
    ]
    if excluded:
        for tx in ids:
            await _review(async_client, api_headers, tx, plan)
    items = (await async_client.get(CANDIDATES)).json()["items"]
    assert [item["transaction_ids"] for item in items] == ([ids] if excluded else [])
