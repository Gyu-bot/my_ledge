"""T101: a person corrects 지출·수입·이체 and can undo it exactly."""

import sys
from datetime import date, time
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan import Loan
from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.models.transfer_purpose import TransferPurposeOverride, TransferPurposeRule

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services"))
from transaction_type_scenarios import (  # noqa: E402
    check_every_read_uses_the_effective_type,
    tx,
)

JULY = "/api/v1/metrics/monthly-flow?start_period=2026-07&end_period=2026-07"


@pytest.fixture
def add(db_session):
    async def insert(*rows):
        db_session.add_all(rows)
        await db_session.commit()
        return rows

    return insert


@pytest.fixture
def set_type(async_client, api_headers):
    async def patch(transaction, type_user, status=200):
        response = await async_client.patch(
            f"/api/v1/transactions/{transaction.id}",
            json={"type_user": type_user},
            headers=api_headers,
        )
        assert response.status_code == status, response.text
        return response.json()

    return patch


@pytest.fixture
def preview(async_client):
    async def request(transaction, type_user=None):
        response = await async_client.get(
            f"/api/v1/transactions/{transaction.id}/type-preview",
            params={"type_user": type_user} if type_user else {},
        )
        assert response.status_code == 200, response.text
        return response.json()

    return request


@pytest.fixture
def july(async_client, api_headers):
    async def request():
        response = await async_client.get(JULY, headers=api_headers)
        assert response.status_code == 200, response.text
        [month] = response.json()["items"]
        return month

    return request


async def test_every_read_uses_the_effective_type(async_client, db_session):
    await check_every_read_uses_the_effective_type(async_client, db_session)


async def test_month_totals_move_by_the_amount_and_come_back(
    add, set_type, july, db_session
):
    meal, _ = await add(tx("meal", -8_000, 6, type="이체"), tx("other", -1_000, 7))
    before = await july()

    changed = await set_type(meal, "지출")
    assert (changed["id"], changed["amount"]) == (meal.id, -8_000)
    assert (changed["type"], changed["type_original"], changed["type_user"]) == (
        "지출",
        "이체",
        "지출",
    )
    assert changed["is_edited"] is True
    after = await july()
    assert after["total_outflow"] == before["total_outflow"] + 8_000
    assert after["living_spend"] == before["living_spend"] + 8_000
    assert after["transfer_net"] == before["transfer_net"] + 8_000
    row = (
        await db_session.execute(
            select(Transaction.type, Transaction.type_user).where(
                Transaction.id == meal.id
            )
        )
    ).one()
    assert tuple(row) == ("이체", "지출")

    undone = await set_type(meal, None)
    assert undone["type"] == "이체" and undone["is_edited"] is False
    assert await july() == before
    # Choosing the source type again is the same as undoing.
    await set_type(meal, "수입")
    assert (await set_type(meal, "이체"))["type_user"] is None
    assert await july() == before
    assert await db_session.scalar(select(func.count(Transaction.id))) == 2


async def test_write_contract(async_client, api_headers, add):
    (row,) = await add(tx("meal", -8_000, 6, type="이체"))
    path = f"/api/v1/transactions/{row.id}"
    for body in (
        {"type_user": "환불"},
        {"type_user": ""},
        {"type": "지출"},
        {"amount": -1},
        {"date": "2026-07-01"},
    ):
        response = await async_client.patch(path, json=body, headers=api_headers)
        assert response.status_code == 422, body
    # Selecting rows in bulk never changes a type.
    response = await async_client.patch(
        "/api/v1/transactions/bulk-update",
        json={"ids": [row.id], "type_user": "지출"},
        headers=api_headers,
    )
    assert response.status_code == 422, response.text
    response = await async_client.patch(path, json={"type_user": "지출"})
    assert response.status_code == 401
    # Leaving the type out keeps the correction.
    await async_client.patch(path, json={"type_user": "지출"}, headers=api_headers)
    response = await async_client.patch(
        path, json={"memo": "점심", "category_major_user": "식비"}, headers=api_headers
    )
    assert (response.json()["type"], response.json()["memo"]) == ("지출", "점심")
    gone = "/api/v1/transactions/999"
    assert (await async_client.get(gone + "/type-preview")).status_code == 404
    missing = await async_client.patch(
        gone, json={"type_user": "지출"}, headers=api_headers
    )
    assert missing.status_code == 404
    unknown = await async_client.get(path + "/type-preview?type_user=환불")
    assert unknown.status_code == 422


async def test_positive_expense_stays_a_refund_and_signs_are_announced(
    add, preview, set_type, july
):
    received, sent, _ = await add(
        tx("received", 5_000, 6, type="이체"),
        tx("sent", -3_000, 7, type="이체"),
        tx("other", -20_000, 8),
    )
    before = await july()
    expected = {
        (received.id, "지출"): "expense_refund",
        (received.id, "수입"): None,
        (received.id, "이체"): None,
        (sent.id, "지출"): None,
        (sent.id, "수입"): "income_negative",
    }
    for row in (received, sent):
        for type_ in ("지출", "수입", "이체"):
            notice = (await preview(row, type_))["sign_notice"]
            assert notice == expected.get((row.id, type_)), (row.merchant, type_)

    await set_type(received, "지출")
    refunded = await july()
    assert refunded["total_outflow"] == before["total_outflow"] - 5_000
    assert refunded["income_total"] == before["income_total"]
    await set_type(received, None)
    await set_type(sent, "수입")
    assert (await july())["income_total"] == before["income_total"] - 3_000
    await set_type(sent, None)
    assert await july() == before


def _names(effects):
    return [(e["kind"], e["origin"], e["label"]) for e in effects]


async def test_preview_names_every_link_of_an_expense(
    add, preview, set_type, db_session
):
    account = LoanAccount(lender="lender-a", product_name="loan-a")
    plan = InstallmentPlan(
        display_name="phone",
        merchant="shop",
        total_installments=3,
        monthly_amount=9_000,
        first_payment_date=date(2026, 7, 1),
    )
    bundle = RecurringCommitment(
        label="gym",
        match_scope="merchant",
        merchant="gym",
        category_major="category-05",
        origin="user",
    )
    event = OneOffEvent(name="trip")
    loan, installment, member, trip, purchase, refund = await add(
        tx("bank", -50_000, 1),
        tx("shop", -9_000, 2),
        tx("gym", -7_000, 3),
        tx("hotel", -80_000, 4),
        tx("clothes", -60_000, 5),
        tx("clothes", 25_000, 6),
    )
    await add(account, plan, bundle, event)
    await add(
        LoanTransactionLink(transaction_id=loan.id, loan_account_id=account.id),
        InstallmentTransactionLink(
            transaction_id=installment.id,
            installment_plan_id=plan.id,
            installment_number=2,
        ),
        TransactionNatureOverride(
            transaction_id=trip.id, adjustability="adjustable", source="user"
        ),
        OneOffEventMember(transaction_id=trip.id, event_id=event.id),
        SettlementMatch(
            original_transaction_id=purchase.id,
            settlement_transaction_id=refund.id,
            status="user_confirmed",
            matched_amount=25_000,
        ),
        TransferPurposeRule(
            match_scope="merchant", merchant="gym", purpose="internal_move"
        ),
    )
    expected = {
        loan.id: ([("loan", "stored", "lender-a loan-a")], []),
        installment.id: ([("installment", "stored", "phone")], []),
        member.id: (
            [("recurring", "rule", "gym")],
            [("transfer_purpose", "rule", "internal_move")],
        ),
        trip.id: (
            [("adjustability", "stored", "adjustable"), ("one_off", "stored", "trip")],
            [],
        ),
        purchase.id: ([("refund", "stored", "clothes")], []),
        refund.id: ([("refund", "stored", "clothes")], []),
    }
    for row in (loan, installment, member, trip, purchase, refund):
        body = await preview(row, "이체")
        stops, starts = expected[row.id]
        assert (_names(body["stops"]), _names(body["starts"])) == (stops, starts)
        assert body["changes_type"] and body["in_analysis"]
        # Asking changes nothing; saving then undoing is the exact mirror.
        assert row.type_user is None
        await set_type(row, "이체")
        back = await preview(row)
        assert back["type_next"] == "지출"
        assert (back["stops"], back["starts"]) == (body["starts"], body["stops"])
        await set_type(row, None)
        assert await preview(row, "이체") == body
    assert (await preview(installment, "이체"))["stops"][0]["installment_number"] == 2
    [effect] = (await preview(purchase, "이체"))["stops"]
    assert (effect["related_transaction_id"], effect["amount"]) == (refund.id, 25_000)
    same = await preview(loan, "지출")
    assert (same["changes_type"], same["stops"], same["starts"]) == (False, [], [])
    # Every link row is still there after the round trips.
    for model in (LoanTransactionLink, InstallmentTransactionLink, SettlementMatch):
        assert await db_session.scalar(select(func.count()).select_from(model)) == 1


async def test_deleted_transactions_have_nothing_to_release(add, preview):
    (row,) = await add(tx("gone", -10, 1, is_deleted=True))
    body = await preview(row, "이체")
    assert (body["in_analysis"], body["stops"], body["starts"]) == (False, [], [])


async def test_loan_principal_transfer_is_never_counted_twice(
    add, preview, set_type, july
):
    """T106: as 지출 the row is spending, as 이체 it is principal. Never both."""
    row, _ = await add(tx("bank", -600_000, 11, type="이체"), tx("other", -1_000, 12))
    await add(TransferPurposeOverride(transaction_id=row.id, purpose="loan_principal"))
    before = await july()
    assert before["transfer_loan_principal_amount"] == 600_000
    body = await preview(row, "지출")
    assert _names(body["stops"]) == [("transfer_purpose", "stored", "loan_principal")]

    await set_type(row, "지출")
    after = await july()
    assert after["transfer_loan_principal_amount"] == 0
    assert after["transfer_net"] == 0
    assert after["total_outflow"] == before["total_outflow"] + 600_000
    await set_type(row, None)
    assert await july() == before


@pytest.mark.parametrize(
    ("direction", "counted"), [("sent", 600_000), ("any", 600_000), ("received", 0)]
)
async def test_loan_principal_rule_follows_a_corrected_type_and_direction(
    add, preview, set_type, july, direction, counted
):
    """T106: 지출 corrected to 이체 meets the rule only in its direction."""
    row, _ = await add(tx("bank", -600_000, 11), tx("other", -1_000, 12))
    await add(
        TransferPurposeRule(
            match_scope="merchant",
            merchant="bank",
            purpose="loan_principal",
            direction=direction,
        )
    )
    before = await july()
    assert before["transfer_loan_principal_amount"] == 0
    starts = _names((await preview(row, "이체"))["starts"])
    assert starts == (
        [("transfer_purpose", "rule", "loan_principal")] if counted else []
    )

    await set_type(row, "이체")
    after = await july()
    assert after["transfer_loan_principal_amount"] == counted
    assert after["transfer_loan_principal_sent_total"] == counted
    assert after["transfer_loan_principal_received_total"] == 0
    assert after["transfer_loan_principal_net"] == -counted
    assert after["transfer_net"] == -600_000
    assert after["total_outflow"] == before["total_outflow"] - 600_000
    await set_type(row, None)
    assert await july() == before


async def test_corrected_expense_cannot_exceed_its_refund_allocations(
    add, preview, set_type, july, db_session
):
    """A purchase refunded elsewhere while its first refund was not 지출."""
    purchase, first, second = await add(
        tx("clothes", -60_000, 5),
        tx("clothes", 60_000, 6, type_user="이체"),
        tx("clothes", 60_000, 7),
    )
    await add(
        *(
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=60_000,
            )
            for refund in (first, second)
        )
    )
    before = await july()
    first_id = first.id
    await set_type(first, None, status=409)
    assert (await july()) == before
    assert (
        await db_session.scalar(
            select(Transaction.type_user).where(Transaction.id == first_id)
        )
        == "이체"
    )


async def test_loan_estimate_follows_the_type(add, set_type, db_session):
    account = LoanAccount(lender="lender-a", product_name="loan-a")
    loan = Loan(
        snapshot_date=date(2026, 7, 31), lender="lender-a", product_name="loan-a"
    )
    rows = [
        tx("bank", -amount, 10, date=date(2026, month, 10))
        for month, amount in ((5, 40_000), (6, 40_000), (7, 40_000))
    ]
    await add(account, loan, *rows)
    await add(
        *(
            LoanTransactionLink(transaction_id=row.id, loan_account_id=account.id)
            for row in rows
        )
    )

    async def estimate():
        return (
            await db_session.execute(
                select(Loan.monthly_payment, Loan.monthly_payment_source)
            )
        ).one()

    for row in rows:
        await set_type(row, "이체")
    assert tuple(await estimate())[0] is None
    for row in rows:
        await set_type(row, None)
    payment, _ = await estimate()
    assert payment == 40_000


async def test_dormant_installment_link_can_be_replaced(
    async_client, api_headers, add, set_type
):
    plan = InstallmentPlan(
        display_name="phone",
        merchant="shop",
        payment_method="card-a",
        total_installments=3,
        monthly_amount=9_000,
        first_payment_date=date(2026, 7, 2),
    )
    first, other = await add(
        tx("shop", -9_000, 2), tx("shop", -9_000, 2, time=time(10))
    )
    await add(plan)
    await add(
        InstallmentTransactionLink(
            transaction_id=first.id, installment_plan_id=plan.id, installment_number=1
        )
    )

    async def linked():
        response = await async_client.get("/api/v1/installment-plans")
        return response.json()["items"][0]["linked_installment_count"]

    assert await linked() == 1
    await set_type(first, "이체")
    assert await linked() == 0
    [candidate] = (
        await async_client.get("/api/v1/installment-transaction-suggestions")
    ).json()["items"]
    assert candidate["transaction"]["transaction_id"] == other.id
    assert candidate["conflict_reason"] == "inactive_installment_link"
    assert candidate["conflicting_transaction_state"] == "not_expense"

    path = f"/api/v1/transactions/{first.id}/installment-link?require_inactive=true"
    removed = await async_client.delete(path, headers=api_headers)
    assert removed.status_code in (200, 204), removed.text
    [candidate] = (
        await async_client.get("/api/v1/installment-transaction-suggestions")
    ).json()["items"]
    assert candidate["is_usable"] is True


async def test_list_filters_and_options_use_the_effective_type(
    async_client, add, set_type
):
    row, _ = await add(
        tx("meal", -8_000, 6, type="이체"), tx("move", -5, 7, type="이체")
    )
    await set_type(row, "지출")

    async def ids(query):
        response = await async_client.get(f"/api/v1/transactions?{query}")
        return [item["id"] for item in response.json()["items"]]

    assert await ids("type=지출") == [row.id]
    assert row.id not in await ids("type=이체")
    assert await ids("is_edited=true&type=all") == [row.id]
