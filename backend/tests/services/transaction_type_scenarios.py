"""T101 scenarios shared by the SQLite and PostgreSQL tests. Synthetic data only."""

from datetime import date, time

from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import app
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.models.transfer_purpose import TransferPurposeRule
from app.services.loan_mapping_service import (
    apply_loan_repayment_estimates_for_accounts,
)
from read_surface_ledger import build_read_surface_ledger

HEADERS = {"X-API-Key": "test-api-key"}
# The only response fields allowed to tell a corrected type from a source type.
PROVENANCE = {"type_original", "type_user", "is_edited", "updated_at"}
WINDOWS = (
    "/metrics/monthly-flow?start_period=2026-07&end_period=2026-07",
    "/metrics/spend-cube?start_period=2026-07&end_period=2026-07",
    "/read/monthly-flow?start_period=2025-01&end_period=2026-07",
    "/read/daily-flow?period=2026-07",
    "/read/commitments?period=2026-07",
    "/read/commitments?view=summary",
    "/transfer-purposes/transactions?start_date=2026-07-01&end_date=2026-07-31&per_page=200",
    "/transactions/summary?start_date=2026-07-01&end_date=2026-07-31&type=all",
    "/transactions/by-category?type=이체",
    *(
        f"/transactions?type={type_}&per_page=200&start_date=2026-06-01"
        for type_ in ("지출", "수입", "이체", "all")
    ),
)


def tx(merchant: str, amount: int, day: int, **fields) -> Transaction:
    values = {
        "date": date(2026, 7, day),
        "time": time(9, 30),
        "type": "지출",
        "category_major": "category-05",
        "description": merchant,
        "merchant": merchant,
        "amount": amount,
        "currency": "KRW",
        "payment_method": "card-a",
    }
    return Transaction(**(values | fields))


async def seed_every_link(db: AsyncSession) -> dict[int, str]:
    """A 20-month ledger, and the type to give one row of each linked kind."""
    ledger = await build_read_surface_ledger(db, purchases_per_month=8)
    meal = tx("meal", -8_000, 6, type="이체")
    salary = tx("side-income", 70_000, 7, type="이체")
    purchase = tx("returned-shop", -90_000, 8)
    refund = tx("returned-shop", 40_000, 9)
    trip = tx("trip", -300_000, 10)
    principal = tx("loan-principal", -600_000, 11, type="이체")
    foreign = tx("abroad", -30, 12, currency="USD")
    db.add_all([meal, salary, purchase, refund, trip, principal, foreign])
    event = OneOffEvent(name="trip-event")
    db.add(event)
    await db.flush()
    db.add_all(
        [
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=40_000,
            ),
            OneOffEventMember(transaction_id=trip.id, event_id=event.id),
            TransferPurposeRule(
                match_scope="merchant",
                merchant="loan-principal",
                purpose="loan_principal",
            ),
        ]
    )

    async def last(merchant: str, period_end: date) -> int:
        return await db.scalar(
            select(Transaction.id)
            .where(
                Transaction.merchant == merchant,
                Transaction.date <= period_end,
                Transaction.is_deleted.is_(False),
            )
            .order_by(Transaction.date.desc())
            .limit(1)
        )

    july = date(2026, 7, 31)
    changes = {
        meal.id: "지출",
        salary.id: "수입",
        refund.id: "이체",
        trip.id: "이체",
        principal.id: "지출",
        foreign.id: "이체",
        await last("lender-a", july): "이체",
        await last("service-sub", july): "이체",
        await last("shop-installment", date(2026, 5, 31)): "이체",
        await last("payer-a", july): "이체",
        await last("savings-a", july): "지출",
    }
    assert None not in changes and len(changes) == 11
    # The link API estimates the payment when a person links a repayment.
    await apply_loan_repayment_estimates_for_accounts(
        db, account_ids={ledger.loan_account_id}
    )
    await db.commit()
    assert ledger.transaction_count > 100
    return changes


def _without_provenance(value):
    if isinstance(value, dict):
        return {
            key: _without_provenance(item)
            for key, item in value.items()
            if key not in PROVENANCE
        }
    if isinstance(value, list):
        return [_without_provenance(item) for item in value]
    return value


async def read_everything(client: AsyncClient) -> dict[str, object]:
    """Every GET that needs no argument, plus dated windows over the changes."""
    paths = [
        path.removeprefix("/api/v1")
        for path, methods in app.openapi()["paths"].items()
        if path.startswith("/api/v1/")
        and "get" in methods
        and not any(
            parameter.get("required")
            for parameter in methods["get"].get("parameters", [])
        )
    ]
    assert len(paths) > 55
    bodies = {}
    for path in (*paths, *WINDOWS):
        response = await client.get("/api/v1" + path, headers=HEADERS)
        assert response.status_code == 200, (path, response.text)
        bodies[path] = response.json()
    return bodies


async def check_every_read_uses_the_effective_type(
    client: AsyncClient, db: AsyncSession
) -> None:
    """A corrected type must read exactly like a ledger imported that way.

    A reader that still used the source type would disagree between the two.
    """
    changes = await seed_every_link(db)
    before = await read_everything(client)
    source_types = {
        id_: await db.scalar(select(Transaction.type).where(Transaction.id == id_))
        for id_ in changes
    }

    for id_, type_ in changes.items():
        response = await client.patch(
            f"/api/v1/transactions/{id_}", json={"type_user": type_}, headers=HEADERS
        )
        assert response.status_code == 200, response.text
        assert response.json()["id"] == id_
        assert response.json()["type"] == type_
        assert response.json()["type_original"] == source_types[id_]
    corrected = await read_everything(client)
    # Not vacuous: the surfaces the task names all moved.
    for path in (
        "/read/monthly-flow?start_period=2025-01&end_period=2026-07",
        "/read/daily-flow?period=2026-07",
        "/read/commitments?period=2026-07",
        "/metrics/monthly-flow?start_period=2026-07&end_period=2026-07",
        "/metrics/spend-cube?start_period=2026-07&end_period=2026-07",
        "/transfer-purposes/transactions?start_date=2026-07-01&end_date=2026-07-31&per_page=200",
        "/analytics/monthly-cashflow",
        "/transactions/by-category?type=이체",
        "/installment-plans",
        "/one-off-events",
    ):
        assert _without_provenance(corrected[path]) != _without_provenance(
            before[path]
        ), path

    imported = "UPDATE transactions SET type = :type, type_user = NULL WHERE id = :id"
    for id_, type_ in changes.items():
        await db.execute(text(imported), {"type": type_, "id": id_})
    await db.commit()
    db.expire_all()
    as_imported = await read_everything(client)
    for path in before:
        assert _without_provenance(corrected[path]) == _without_provenance(
            as_imported[path]
        ), path

    # Back to the corrected ledger, then undo every correction through the API.
    for id_, type_ in changes.items():
        await db.execute(
            text("UPDATE transactions SET type = :s, type_user = :u WHERE id = :id"),
            {"s": source_types[id_], "u": type_, "id": id_},
        )
    await db.commit()
    db.expire_all()
    for id_ in changes:
        response = await client.patch(
            f"/api/v1/transactions/{id_}", json={"type_user": None}, headers=HEADERS
        )
        assert response.status_code == 200, response.text
        assert response.json()["type_user"] is None
    restored = await read_everything(client)
    for path in before:
        assert _drop_updated_at(restored[path]) == _drop_updated_at(before[path]), path


def _drop_updated_at(value):
    if isinstance(value, dict):
        return {k: _drop_updated_at(v) for k, v in value.items() if k != "updated_at"}
    if isinstance(value, list):
        return [_drop_updated_at(item) for item in value]
    return value
