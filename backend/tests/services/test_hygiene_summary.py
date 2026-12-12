"""The same full-ledger checklist agrees with the screens on both databases."""

from datetime import UTC, date, datetime, time
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset_snapshot import AssetSnapshot
from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan import Loan
from app.models.loan_account import LoanAccount
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.models.transfer_purpose import TransferPurposeOverride, TransferPurposeRule
from app.services import (
    installment_candidate_service,
    installment_suggestion_service,
    loan_account_suggestion_service,
    loan_mapping_service,
    recurring_candidate_service,
)
from test_metric_views_postgresql import (
    migrated_url as migrated_url,
    pg_client as pg_client,
    pg_session as pg_session,
)

TRANSACTION_DATE = date(2026, 1, 31)
CATALOG_DATE = datetime(2026, 2, 1, 12, tzinfo=UTC)
OLD_SNAPSHOT = date(2025, 12, 28)
LOAN_SNAPSHOT = date(2026, 2, 5)
ASSET_SNAPSHOT = date(2026, 2, 9)


def _tx(
    name: str,
    amount: int,
    *,
    kind: str = "지출",
    category: str = "식비",
    user_category: str | None = None,
    currency: str = "KRW",
) -> Transaction:
    return Transaction(
        date=TRANSACTION_DATE,
        time=time(12),
        type=kind,
        description=name,
        merchant=name,
        category_major=category,
        category_major_user=user_category,
        currency=currency,
        amount=amount,
    )


async def _seed_transactions(db: AsyncSession) -> set[int]:
    purchase = _tx("flagged purchase", -1_000, user_category="")
    allocated_refund = _tx("refund", 300)
    unspecified = _tx("explicit uncategorized", -400, category="미분류")
    edited = _tx("classified by user", -200, category="", user_category="식비")
    ignored_income = _tx("uncategorized income", 5_000, kind="수입", category="")
    linked = _tx("already linked installment", -888)
    deleted = _tx("deleted", -900, category="")
    deleted.is_deleted = True
    merged = _tx("merged", -900, category="")
    superseded = _tx("superseded", -900, category="")
    foreign = _tx("foreign expense", -900, category="", currency="USD")
    override_transfer = _tx("override transfer", -1_000, kind="이체", category="")
    undecided_out = _tx("undecided transfer out", -600, kind="이체", category="")
    undecided_in = _tx("undecided transfer in", 600, kind="이체", category="")
    rule_transfer = _tx("rule transfer", -900, kind="이체")
    non_krw_transfer = _tx("foreign transfer", -900, kind="이체", currency="USD")
    plan = InstallmentPlan(
        display_name="plan",
        merchant=linked.merchant,
        total_installments=2,
        monthly_amount=888,
        first_payment_date=TRANSACTION_DATE,
    )
    db.add_all(
        [
            purchase,
            allocated_refund,
            unspecified,
            edited,
            ignored_income,
            linked,
            deleted,
            merged,
            superseded,
            foreign,
            override_transfer,
            undecided_out,
            undecided_in,
            rule_transfer,
            non_krw_transfer,
            plan,
        ]
    )
    await db.flush()
    merged.merged_into_id = purchase.id
    superseded.superseded_by_transaction_id = purchase.id
    superseded.source_lifecycle_status = "superseded"
    db.add_all(
        [
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=allocated_refund.id,
                status="user_confirmed",
                matched_amount=300,
            ),
            InstallmentTransactionLink(
                transaction_id=linked.id,
                installment_plan_id=plan.id,
                installment_number=1,
            ),
            TransferPurposeOverride(
                transaction_id=override_transfer.id, purpose="internal_move"
            ),
            TransferPurposeRule(
                match_scope="merchant",
                merchant=rule_transfer.merchant,
                purpose="savings",
            ),
            *(
                TransactionNatureOverride(
                    transaction_id=row.id,
                    adjustability="protected",
                    source="user",
                )
                for row in (allocated_refund, unspecified, edited)
            ),
            *(
                TransactionNatureOverride(
                    transaction_id=row.id,
                    installment_link_unconfirmed=True,
                    source="migration",
                )
                for row in (purchase, linked, deleted, merged, superseded, foreign)
            ),
        ]
    )
    return {purchase.id}


async def _seed_other_evidence(db: AsyncSession) -> None:
    for name, origin, ended, confirmed in [
        ("active pending", "migration", False, False),
        ("ended pending", "migration", True, False),
        ("migration confirmed", "migration", False, True),
        ("user recorded", "user", False, False),
    ]:
        db.add(
            RecurringCommitment(
                label=name,
                origin=origin,
                match_scope="category",
                category_major=name,
                end_date=OLD_SNAPSHOT if ended else None,
                attributes_confirmed_at=CATALOG_DATE if confirmed else None,
                updated_at=CATALOG_DATE,
            )
        )

    db.add_all(
        [
            LoanAccount(lender="sample", product_name="hidden", is_hidden=True),
            LoanAccount(lender="sample", product_name="derived", loan_kind="bullet"),
            LoanAccount(
                lender="sample", product_name="manual unknown", loan_kind="bullet"
            ),
        ]
    )
    for product, snapshot, maturity, monthly, method, source, balance in [
        ("no monthly", LOAN_SNAPSHOT, None, None, "interest_only", "manual", "800"),
        ("no method", LOAN_SNAPSHOT, LOAN_SNAPSHOT, 0, None, None, "700"),
        ("neither", LOAN_SNAPSHOT, None, None, None, None, None),
        ("derived", LOAN_SNAPSHOT, None, 1, "unknown", None, "600"),
        ("manual unknown", LOAN_SNAPSHOT, None, 1, "unknown", "manual", "500"),
        ("recorded zero", LOAN_SNAPSHOT, None, 0, "interest_only", "manual", "400"),
        ("hidden", LOAN_SNAPSHOT, None, None, None, None, "300"),
        ("matured", LOAN_SNAPSHOT, OLD_SNAPSHOT, None, None, None, "200"),
        ("historical", OLD_SNAPSHOT, None, None, None, None, "100"),
    ]:
        db.add(
            Loan(
                snapshot_date=snapshot,
                lender="sample",
                product_name=product,
                balance=Decimal(balance) if balance is not None else None,
                maturity_date=maturity,
                monthly_payment=monthly,
                repayment_method=method,
                repayment_method_source=source,
            )
        )

    for name, snapshot, side, amount, tier, cash in [
        ("no tier", ASSET_SNAPSHOT, "asset", "102", None, False),
        ("automatic cash", ASSET_SNAPSHOT, "asset", "305", "immediate", None),
        ("both blank", ASSET_SNAPSHOT, "asset", "-3", None, None),
        ("explicitly not cash", ASSET_SNAPSHOT, "asset", "40", "near_liquid", False),
        ("historic asset", OLD_SNAPSHOT, "asset", "1", None, None),
        ("liability", ASSET_SNAPSHOT, "liability", "70", None, None),
    ]:
        db.add(
            AssetSnapshot(
                snapshot_date=snapshot,
                side=side,
                category="sample",
                product_name=name,
                amount=Decimal(amount),
                liquidity_tier=tier,
                is_cash_equivalent=cash,
            )
        )
    await db.commit()


async def _assert_hygiene_parity(
    db: AsyncSession,
    client: AsyncClient,
    headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    installment_flags = await _seed_transactions(db)
    await _seed_other_evidence(db)

    async def read(path: str, **params) -> dict:
        response = await client.get(f"/api/v1/{path}", params=params, headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    classification = (await read("read/data-status"))["data"]["classification"]
    cube = await read("metrics/spend-cube", adjustability="undecided", limit=1)
    unlinked = await read(
        "installment-transaction-links",
        linked="unlinked",
        unconfirmed_only="true",
        per_page=200,
    )
    assert {row["transaction_id"] for row in unlinked["items"]} == installment_flags
    recurring = await read("nature/recurring-commitments")
    transfers = await read(
        "transfer-purposes/transactions", purpose="undecided", limit=1
    )
    active_loan_products = {
        loan["product_name"]
        for loan in (await read("loan-accounts"))["items"]
        if loan["included_in_active_summary"]
    }
    missing_loans = [
        row
        for row in (await read("loans/summary"))["items"]
        if row["product_name"] in active_loan_products
        and (
            row["monthly_payment"] is None
            or row["repayment_method"] in (None, "", "unknown")
        )
    ]
    missing_assets = [
        row
        for row in (await read("assets/snapshots"))["asset_items"]
        if not row["liquidity_tier"] or row["is_cash_equivalent"] is None
    ]

    async def no_scan(*args, **kwargs):
        pytest.fail("hygiene-summary must not invoke a candidate or observation scan")

    for module, names in [
        (recurring_candidate_service, ("list_renamed_candidates",)),
        (installment_candidate_service, ("list_installment_plan_candidates",)),
        (installment_suggestion_service, ("load_installment_suggestion_candidates",)),
        (loan_account_suggestion_service, ("load_history_suggestions",)),
        (loan_mapping_service, ("get_loan_repayment_estimate_metadata",)),
    ]:
        for name in names:
            monkeypatch.setattr(module, name, no_scan)

    response = await read("read/hygiene-summary")
    assert response["surface"] == "hygiene_summary"
    assert list(response["data"]) == ["items"]
    items = {item["key"]: item for item in response["data"]["items"]}
    assert len(items) == 7
    for item in items.values():
        assert item["label"] and item["unit_label"] and item["description"]
        assert item["route"].startswith("/data/")
        assert item["as_of"] is not None
        if item["amount"] is not None:
            assert item["amount_basis"]

    item = items["adjustability_undecided"]
    assert (
        item["count"]
        == classification["adjustability_undecided_transaction_count"]
        == 2
    )
    assert (
        item["amount"]
        == classification["adjustability_undecided_total"]
        == cube["total_amount"]
        == 700
    )
    assert (
        item["gross_amount"]
        == classification["adjustability_undecided_gross_total"]
        == 1_300
    )
    assert item["unit"] == "transaction"
    assert item["as_of"] == TRANSACTION_DATE.isoformat()

    item = items["uncategorized_major"]
    assert (
        item["count"] == classification["uncategorized_expense_transaction_count"] == 3
    )
    assert item["amount"] == classification["uncategorized_expense_total"] == 1_100
    assert item["route"] == "/data/transactions?uncategorized_major=1"
    ledger = await read("transactions", uncategorized_major="1")
    assert ledger["total"] == item["count"]
    assert {tx["description"] for tx in ledger["items"]} == {
        "flagged purchase",
        "refund",
        "explicit uncategorized",
    }
    blank = await read("transactions", uncategorized_major="1", category_major="")
    assert {tx["description"] for tx in blank["items"]} == {
        "flagged purchase",
        "refund",
    }

    item = items["installment_link_unconfirmed"]
    assert item["count"] == unlinked["total"] == len(unlinked["items"]) == 1
    assert item["amount"] == -sum(row["amount"] for row in unlinked["items"]) == 1_000
    assert (
        item["route"]
        == "/data/installments?tab=links&linked=unlinked&unconfirmed_only=1"
    )

    item = items["recurring_confirmation_pending"]
    assert item["count"] == recurring["pending_confirmation_count"] == 2
    assert any(
        row["end_date"]
        for row in recurring["items"]
        if row["needs_attribute_confirmation"]
    )
    assert item["amount"] is None
    assert item["unit"] == "commitment"
    assert item["as_of"] == CATALOG_DATE.date().isoformat()

    item = items["transfer_purpose_undecided"]
    assert item["count"] == transfers["undecided_count"] == 2
    assert item["amount"] == transfers["undecided_activity_total"] == 1_200
    assert len(transfers["items"]) == 1

    item = items["loan_repayment_metadata_missing"]
    assert item["count"] == len(missing_loans) == 4
    assert (
        item["amount"]
        == sum(Decimal(row["balance"] or "0") for row in missing_loans)
        == 2_000
    )
    assert item["unit"] == "loan"
    assert item["as_of"] == LOAN_SNAPSHOT.isoformat()

    item = items["asset_liquidity_metadata_missing"]
    assert item["count"] == len(missing_assets) == 3
    assert (
        item["amount"] == sum(Decimal(row["amount"]) for row in missing_assets) == 404
    )
    assert item["unit"] == "asset"
    assert item["as_of"] == ASSET_SNAPSHOT.isoformat()


async def test_uncategorized_ledger_updates_split_refund_after_edit(
    db_session: AsyncSession,
    async_client: AsyncClient,
    api_headers: dict[str, str],
) -> None:
    first = _tx("prior purchase", -100, category="")
    first.date = OLD_SNAPSHOT
    second = _tx("purchase", -200, category="미분류")
    refund = _tx("split refund", 150)
    db_session.add_all([first, second, refund])
    await db_session.flush()
    for purchase, amount in [(first, 100), (second, 50)]:
        db_session.add(
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=amount,
            )
        )
    await db_session.commit()

    async def assert_ledger(expected: set[int]) -> None:
        checklist = await async_client.get(
            "/api/v1/read/hygiene-summary", headers=api_headers
        )
        assert checklist.status_code == 200
        item = next(
            i
            for i in checklist.json()["data"]["items"]
            if i["key"] == "uncategorized_major"
        )
        response = await async_client.get(
            "/api/v1/transactions?uncategorized_major=true"
        )
        assert response.status_code == 200
        assert response.json()["total"] == item["count"] == len(expected)
        assert {tx["id"] for tx in response.json()["items"]} == expected

    await assert_ledger({first.id, second.id, refund.id})
    for purchase, remaining in [(first, {second.id, refund.id}), (second, set())]:
        result = await async_client.patch(
            f"/api/v1/transactions/{purchase.id}",
            headers=api_headers,
            json={"category_major_user": "식비"},
        )
        assert result.status_code == 200
        await assert_ledger(remaining)


async def test_hygiene_summary_matches_cleanup_sources(
    db_session: AsyncSession,
    async_client: AsyncClient,
    api_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _assert_hygiene_parity(db_session, async_client, api_headers, monkeypatch)


async def _assert_int32_min_hygiene(
    db: AsyncSession, client: AsyncClient, headers: dict[str, str]
) -> None:
    int32_min = -2_147_483_648
    expense = _tx("int32 min expense", int32_min, category="")
    transfer = _tx("int32 min transfer", int32_min, kind="이체", category="")
    db.add_all([expense, transfer])
    await db.flush()
    db.add(
        TransactionNatureOverride(
            transaction_id=expense.id,
            installment_link_unconfirmed=True,
            source="migration",
        )
    )
    await db.commit()

    response = await client.get("/api/v1/read/hygiene-summary", headers=headers)
    assert response.status_code == 200, response.text
    items = {item["key"]: item for item in response.json()["data"]["items"]}
    assert items["adjustability_undecided"]["amount"] == 2_147_483_648
    assert items["adjustability_undecided"]["gross_amount"] == 2_147_483_648
    assert items["uncategorized_major"]["amount"] == 2_147_483_648
    assert items["installment_link_unconfirmed"]["amount"] == 2_147_483_648
    assert items["transfer_purpose_undecided"]["amount"] == 2_147_483_648


async def test_hygiene_summary_handles_int32_min_amounts(
    db_session: AsyncSession,
    async_client: AsyncClient,
    api_headers: dict[str, str],
) -> None:
    await _assert_int32_min_hygiene(db_session, async_client, api_headers)


async def test_postgresql_hygiene_summary_matches_cleanup_sources(
    pg_session: AsyncSession,
    pg_client: AsyncClient,
    api_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _assert_hygiene_parity(pg_session, pg_client, api_headers, monkeypatch)


async def test_postgresql_hygiene_summary_handles_int32_min_amounts(
    pg_session: AsyncSession,
    pg_client: AsyncClient,
    api_headers: dict[str, str],
) -> None:
    await _assert_int32_min_hygiene(pg_session, pg_client, api_headers)
