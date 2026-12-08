"""T073 bulk edit eligibility, atomicity and idempotence on a synthetic ledger."""

from datetime import UTC, date, datetime, time

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.models.transfer_purpose import TransferPurposeOverride, TransferPurposeRule

ADJUSTABILITY = "/api/v1/nature/transactions/bulk-adjustability"
TRANSFER_PURPOSE = "/api/v1/transfer-purposes/transactions/bulk"
STAMP = datetime(2020, 1, 1, tzinfo=UTC)


def _transaction(tx_type: str = "지출", **overrides) -> Transaction:
    return Transaction(
        **{
            "date": date(2026, 3, 8),
            "time": time(12),
            "type": tx_type,
            "amount": -1000,
            "currency": "KRW",
            "category_major": "중분류 없음",
            "description": "",
            "merchant": "판매자",
            **overrides,
        }
    )


async def _table_rows(db: AsyncSession, model) -> list[dict]:
    table = model.__table__
    return [
        dict(row)
        for row in (
            await db.execute(select(table).order_by(table.c.transaction_id))
        ).mappings()
    ]


@pytest.mark.parametrize(
    ("path", "field", "value"),
    [
        (ADJUSTABILITY, "adjustability", "adjustable"),
        (TRANSFER_PURPOSE, "purpose", "savings"),
    ],
)
async def test_bulk_auth_and_request_shape(
    async_client: AsyncClient, api_headers: dict[str, str], path, field, value
) -> None:
    body = {"transaction_ids": [1], field: value}
    assert (await async_client.put(path, json=body)).status_code == 401
    for payload in (
        *(
            {**body, "transaction_ids": ids}
            for ids in ([], [0], [-1], [True], ["1"], [1, 1], list(range(1, 202)))
        ),
        {"transaction_ids": [1]},
        {**body, field: "undecided"},
        {**body, "unexpected": True},
    ):
        response = await async_client.put(path, json=payload, headers=api_headers)
        assert response.status_code == 422, payload
        assert isinstance(response.json()["detail"], list)


@pytest.mark.parametrize(
    ("path", "field", "value", "tx_type", "model"),
    [
        (
            ADJUSTABILITY,
            "adjustability",
            "adjustable",
            "지출",
            TransactionNatureOverride,
        ),
        (TRANSFER_PURPOSE, "purpose", "savings", "이체", TransferPurposeOverride),
    ],
)
async def test_bulk_rejects_every_ineligible_id_and_writes_nothing(
    async_client: AsyncClient,
    api_headers: dict[str, str],
    db_session: AsyncSession,
    path,
    field,
    value,
    tx_type,
    model,
) -> None:
    eligible = _transaction(tx_type)
    deleted = _transaction(tx_type, is_deleted=True)
    wrong_type = _transaction("수입", amount=1000)
    foreign = _transaction(tx_type, currency="USD")
    superseded_status = _transaction(tx_type, source_lifecycle_status="superseded")
    db_session.add_all([eligible, deleted, wrong_type, foreign, superseded_status])
    await db_session.flush()
    merged = _transaction(tx_type, merged_into_id=eligible.id)
    superseded_id = _transaction(tx_type, superseded_by_transaction_id=eligible.id)
    db_session.add_all([merged, superseded_id])
    await db_session.flush()
    eligible_id = eligible.id
    rejections = [
        (9999, "not_found"),
        (deleted.id, "inactive"),
        (merged.id, "inactive"),
        (superseded_status.id, "inactive"),
        (superseded_id.id, "inactive"),
        (foreign.id, "not_krw"),
        (wrong_type.id, "wrong_type"),
        (2**40, "not_found"),
    ]
    if model is TransactionNatureOverride:
        override = TransactionNatureOverride(
            transaction_id=eligible_id, adjustability="protected", source="migration"
        )
    else:
        override = TransferPurposeOverride(
            transaction_id=eligible_id, purpose="investment"
        )
    db_session.add(override)
    await db_session.commit()
    before = await _table_rows(db_session, model)

    for target in (value, None):
        response = await async_client.put(
            path,
            json={
                "transaction_ids": [eligible_id, *(tx_id for tx_id, _ in rejections)],
                field: target,
            },
            headers=api_headers,
        )
        assert response.status_code == 422, response.text
        detail = response.json()["detail"]
        assert detail["code"] == "bulk_transaction_edit_rejected"
        assert [
            (row["transaction_id"], row["reason_code"]) for row in detail["rejections"]
        ] == rejections
        assert all(row["detail"] for row in detail["rejections"])
        assert await _table_rows(db_session, model) == before


async def test_bulk_adjustability_allocation_and_link_eligibility(
    async_client: AsyncClient, api_headers: dict[str, str], db_session: AsyncSession
) -> None:
    charge_a, charge_b, loan_tx, installment_tx = [_transaction() for _ in range(4)]
    stale_charge = _transaction(is_deleted=True)
    full, partial = [_transaction(amount=800) for _ in range(2)]
    loan = LoanAccount(lender="은행", product_name="상품")
    installment = InstallmentPlan(
        display_name="할부",
        merchant="판매자",
        total_installments=3,
        monthly_amount=1000,
        first_payment_date=date(2026, 3, 1),
    )
    db_session.add_all(
        [
            charge_a,
            charge_b,
            stale_charge,
            loan_tx,
            installment_tx,
            full,
            partial,
            loan,
            installment,
        ]
    )
    await db_session.flush()
    db_session.add_all(
        [
            LoanTransactionLink(transaction_id=loan_tx.id, loan_account_id=loan.id),
            InstallmentTransactionLink(
                transaction_id=installment_tx.id,
                installment_plan_id=installment.id,
                installment_number=1,
            ),
            SettlementMatch(
                original_transaction_id=charge_a.id,
                settlement_transaction_id=full.id,
                status="user_confirmed",
                matched_amount=300,
            ),
            SettlementMatch(
                original_transaction_id=charge_b.id,
                settlement_transaction_id=full.id,
                status="auto_confirmed",
                matched_amount=500,
            ),
            SettlementMatch(
                original_transaction_id=charge_a.id,
                settlement_transaction_id=partial.id,
                status="user_confirmed",
                matched_amount=200,
            ),
            SettlementMatch(
                original_transaction_id=stale_charge.id,
                settlement_transaction_id=partial.id,
                status="user_confirmed",
                matched_amount=300,
            ),
            SettlementMatch(
                original_transaction_id=charge_b.id,
                settlement_transaction_id=partial.id,
                status="review_required",
                matched_amount=300,
            ),
        ]
    )
    ids = [partial.id, loan_tx.id, installment_tx.id, full.id]
    await db_session.commit()

    response = await async_client.put(
        ADJUSTABILITY,
        json={"transaction_ids": ids, "adjustability": "protected"},
        headers=api_headers,
    )
    assert response.status_code == 422
    assert [
        (row["transaction_id"], row["reason_code"])
        for row in response.json()["detail"]["rejections"]
    ] == list(
        zip(
            ids[1:],
            ("loan_linked", "installment_linked", "fully_allocated_refund"),
            strict=True,
        )
    )
    assert await _table_rows(db_session, TransactionNatureOverride) == []

    response = await async_client.put(
        ADJUSTABILITY,
        json={"transaction_ids": ids[:1], "adjustability": "protected"},
        headers=api_headers,
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"transaction_ids": ids[:1], "changed_count": 1}


async def test_bulk_adjustability_set_and_clear_keep_other_override_fields(
    async_client: AsyncClient, api_headers: dict[str, str], db_session: AsyncSession
) -> None:
    member = _transaction(currency="krw")
    excluded = _transaction()
    new = _transaction()
    already_clear = _transaction()
    commitment = RecurringCommitment(
        match_scope="merchant",
        merchant=member.merchant,
        category_major=member.category_major,
        origin="migration",
    )
    db_session.add_all([member, excluded, new, already_clear, commitment])
    await db_session.flush()
    ids = [new.id, excluded.id, member.id]
    commitment_id = commitment.id
    db_session.add_all(
        [
            TransactionNatureOverride(
                transaction_id=member.id,
                commitment_id=commitment_id,
                adjustability="adjustable",
                necessity_conflict=True,
                installment_link_unconfirmed=True,
                source="migration",
            ),
            TransactionNatureOverride(
                transaction_id=excluded.id,
                adjustability="protected",
                excluded_from_commitments=True,
                necessity_conflict=True,
                source="migration",
            ),
            TransactionNatureOverride(
                transaction_id=already_clear.id,
                necessity_conflict=True,
                source="migration",
                updated_at=STAMP,
            ),
        ]
    )
    clear_ids = [*ids, already_clear.id]
    await db_session.commit()

    for changed_count in (3, 0):
        put = await async_client.put(
            ADJUSTABILITY,
            json={"transaction_ids": ids, "adjustability": "adjustable"},
            headers=api_headers,
        )
        assert put.status_code == 200, put.text
        assert put.json() == {"transaction_ids": ids, "changed_count": changed_count}
        current = await _table_rows(db_session, TransactionNatureOverride)
        if changed_count == 3:
            set_state = current
        else:
            assert current == set_state

    stored = {row["transaction_id"]: row for row in set_state}
    assert stored[member.id]["commitment_id"] == commitment_id
    assert stored[member.id]["installment_link_unconfirmed"]
    assert stored[excluded.id]["excluded_from_commitments"]
    for tx_id in ids:
        assert stored[tx_id]["adjustability"] == "adjustable"
        assert not stored[tx_id]["necessity_conflict"]
        assert stored[tx_id]["source"] == "user"

    # A clear must preserve an existing conflict, even when it removes a value.
    excluded_override = await db_session.get(TransactionNatureOverride, excluded.id)
    excluded_override.necessity_conflict = True
    await db_session.commit()

    for changed_count in (3, 0):
        clear = await async_client.put(
            ADJUSTABILITY,
            json={"transaction_ids": clear_ids, "adjustability": None},
            headers=api_headers,
        )
        assert clear.status_code == 200, clear.text
        assert clear.json() == {
            "transaction_ids": clear_ids,
            "changed_count": changed_count,
        }
        current = await _table_rows(db_session, TransactionNatureOverride)
        if changed_count == 3:
            clear_state = current
        else:
            assert current == clear_state
    stored = {row["transaction_id"]: row for row in clear_state}
    assert new.id not in stored
    assert stored[member.id]["commitment_id"] == commitment_id
    assert stored[member.id]["installment_link_unconfirmed"]
    assert stored[excluded.id]["excluded_from_commitments"]
    assert stored[excluded.id]["necessity_conflict"]
    assert stored[already_clear.id] == set_state[-1]
    assert all(row["adjustability"] is None for row in clear_state)

    # An already-empty override row (only source='user') is pruned on first clear
    # and becomes a no-op on repeat.
    empty_tx = _transaction()
    db_session.add(empty_tx)
    await db_session.flush()
    db_session.add(
        TransactionNatureOverride(
            transaction_id=empty_tx.id,
            adjustability=None,
            commitment_id=None,
            excluded_from_commitments=False,
            installment_link_unconfirmed=False,
            necessity_conflict=False,
            source="user",
        )
    )
    await db_session.commit()
    for expected_changed in (1, 0):
        prune = await async_client.put(
            ADJUSTABILITY,
            json={"transaction_ids": [empty_tx.id], "adjustability": None},
            headers=api_headers,
        )
        assert prune.status_code == 200, prune.text
        assert prune.json() == {
            "transaction_ids": [empty_tx.id],
            "changed_count": expected_changed,
        }
    assert await db_session.get(TransactionNatureOverride, empty_tx.id) is None


async def test_bulk_transfer_set_clear_and_rule_fallback(
    async_client: AsyncClient, api_headers: dict[str, str], db_session: AsyncSession
) -> None:
    existing, new, untouched = [
        _transaction("이체", merchant=merchant) for merchant in ("규칙", "신규", "해제")
    ]
    db_session.add_all([existing, new, untouched])
    await db_session.flush()
    db_session.add_all(
        [
            TransferPurposeOverride(
                transaction_id=existing.id, purpose="savings", updated_at=STAMP
            ),
            TransferPurposeRule(
                match_scope="merchant", merchant=existing.merchant, purpose="investment"
            ),
        ]
    )
    ids = [new.id, existing.id]
    clear_ids = [untouched.id, *ids]
    await db_session.commit()
    original = (await _table_rows(db_session, TransferPurposeOverride))[0]

    for changed_count in (1, 0):
        put = await async_client.put(
            TRANSFER_PURPOSE,
            json={"transaction_ids": ids, "purpose": "savings"},
            headers=api_headers,
        )
        assert put.status_code == 200, put.text
        assert put.json() == {"transaction_ids": ids, "changed_count": changed_count}
        current = await _table_rows(db_session, TransferPurposeOverride)
        assert current[0] == original
        if changed_count:
            set_state = current
        else:
            assert current == set_state

    for changed_count in (2, 0):
        clear = await async_client.put(
            TRANSFER_PURPOSE,
            json={"transaction_ids": clear_ids, "purpose": None},
            headers=api_headers,
        )
        assert clear.status_code == 200, clear.text
        assert clear.json() == {
            "transaction_ids": clear_ids,
            "changed_count": changed_count,
        }
        assert await _table_rows(db_session, TransferPurposeOverride) == []

    explain = await async_client.get(
        f"/api/v1/transfer-purposes/transactions/{existing.id}", headers=api_headers
    )
    assert explain.json()["purpose"] == "investment"
    assert explain.json()["purpose_source"] == "rule_merchant"
