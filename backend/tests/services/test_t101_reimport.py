"""T101: importing again never duplicates or overwrites a corrected type."""

from datetime import date, time

import pytest
from sqlalchemy import select

from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.models.upload_log import UploadLog
from app.schemas.upload import UploadApplyRequest, UploadApplySelection
from app.services.metric_views import (
    METRIC_TRANSACTIONS_VIEW,
    TRANSACTION_NATURE_VIEW,
)
from app.services.transaction_source_lifecycle_service import (
    reconcile_transaction_source_lifecycle,
)
from app.services.upload_apply_service import apply_transaction_upload_from_rows
from app.services.upload_preview_service import preview_transaction_upload_from_rows
from app.services.upload_review_planner import build_review_entries


def _row(**changes):
    return {
        "date": date(2026, 7, 6),
        "time": time(12, 30),
        "type": "이체",
        "category_major": "category-a",
        "category_minor": None,
        "description": "meal",
        "merchant": "meal",
        "amount": -8_000,
        "currency": "KRW",
        "payment_method": "account-a",
        "memo": None,
    } | changes


async def _import(db, rows):
    """The approve-everything lane of the upload screen."""
    preview = await preview_transaction_upload_from_rows(db, rows)
    changes = (*preview.safe_changes, *preview.review_required_changes)
    result = await apply_transaction_upload_from_rows(
        db_session=db,
        parsed_rows=rows,
        filename="synthetic.xlsx",
        snapshot_date=date(2026, 7, 31),
        apply_request=UploadApplyRequest(
            confirmation=True,
            selections=[
                UploadApplySelection(
                    change_type=change.change_type,
                    source_row_hash=change.source_row_hash or "",
                    existing_transaction_id=change.existing_transaction_id,
                )
                for change in changes
            ],
        ),
    )
    return result, [change.change_type for change in changes]


async def _legacy_import(db, rows):
    """The lane the CLI and the plain upload endpoint use."""
    log = UploadLog(filename="synthetic.xlsx", status="processing")
    db.add(log)
    await db.flush()
    await db.refresh(log)
    result = await reconcile_transaction_source_lifecycle(db, rows, log)
    await db.commit()
    return result, []


@pytest.fixture(params=[_import, _legacy_import], ids=["reviewed", "plain"])
def import_rows(request, db_session):
    return lambda rows: request.param(db_session, rows)


async def _stored(db):
    db.expire_all()
    return list(await db.scalars(select(Transaction).order_by(Transaction.id)))


async def _counted(db):
    view = METRIC_TRANSACTIONS_VIEW
    rows = await db.execute(select(view.c.type, view.c.amount).order_by(view.c.id))
    return [tuple(row) for row in rows]


@pytest.fixture
async def corrected(db_session, import_rows):
    await import_rows([_row()])
    [transaction] = await _stored(db_session)
    transaction.type_user = "지출"
    await db_session.commit()
    return transaction.id


@pytest.mark.parametrize(
    "changes",
    [
        {},
        {"time": time(12, 30, 20)},
        {"category_major": "category-b"},
    ],
    ids=["same file", "time shifted", "source changed"],
)
async def test_same_transaction_keeps_its_corrected_type(
    db_session, import_rows, corrected, changes
):
    for _ in range(2):
        result, _ = await import_rows([_row(**changes)])
        assert result.tx_new == 0
    [transaction] = await _stored(db_session)
    assert transaction.id == corrected
    assert (transaction.type, transaction.type_user) == ("이체", "지출")
    assert await _counted(db_session) == [("지출", -8_000)]


async def test_source_corrected_the_same_way_is_not_a_second_transaction(
    db_session, import_rows, corrected
):
    result, _ = await import_rows([_row(type="지출")])
    assert result.tx_new == 0
    [transaction] = await _stored(db_session)
    assert transaction.id == corrected
    # The source caught up, so nothing is corrected any more.
    assert (transaction.type, transaction.type_user) == ("지출", None)
    assert await _counted(db_session) == [("지출", -8_000)]
    result, _ = await import_rows([_row(type="지출")])
    assert result.tx_new == 0 and len(await _stored(db_session)) == 1


@pytest.mark.parametrize("reverse", [False, True])
async def test_a_real_second_transaction_is_still_added(
    db_session, import_rows, corrected, reverse
):
    """Same shop, amount and minute, but the export holds both rows."""
    rows = [_row(), _row(type="지출")]
    result, _ = await import_rows(rows[::-1] if reverse else rows)
    assert result.tx_new == 1
    first, second = await _stored(db_session)
    assert (first.id, first.type, first.type_user) == (corrected, "이체", "지출")
    assert (second.type, second.type_user) == ("지출", None)


async def test_uncorrected_transactions_match_as_before(db_session, import_rows):
    await import_rows([_row()])
    result, _ = await import_rows([_row(type="지출")])
    assert result.tx_new == 1


async def test_review_plan_recognises_the_source_correction(db_session):
    await _import(db_session, [_row()])
    [transaction] = await _stored(db_session)
    transaction.type_user = "지출"
    await db_session.commit()
    [entry] = await build_review_entries(db_session, [_row()])
    assert entry.change_type.value == "unchanged"
    [entry] = await build_review_entries(db_session, [_row(type="지출")])
    assert (entry.change_type.value, entry.recommended_action) == (
        "source_fields_changed",
        "update",
    )
    assert entry.recommended_target_id == transaction.id


async def test_replacement_carries_the_corrected_type_and_links(db_session):
    await _import(db_session, [_row(type="지출")])
    [old] = await _stored(db_session)
    account = LoanAccount(lender="lender-a", product_name="loan-a")
    db_session.add(account)
    await db_session.flush()
    db_session.add(
        LoanTransactionLink(transaction_id=old.id, loan_account_id=account.id)
    )
    old.type_user = "이체"
    await db_session.commit()

    preview = await preview_transaction_upload_from_rows(
        db_session, [_row(type="지출", description="renamed", merchant="renamed")]
    )
    [change] = preview.review_required_changes
    assert change.change_type == "possible_replacement"
    assert "type_user" in change.preserved_user_fields

    await _import(
        db_session, [_row(type="지출", description="renamed", merchant="renamed")]
    )
    old, new = await _stored(db_session)
    assert old.superseded_by_transaction_id == new.id
    assert (new.type, new.type_user) == ("지출", "이체")
    assert await _counted(db_session) == [("이체", -8_000)]
    link = await db_session.scalar(select(LoanTransactionLink))
    assert link.transaction_id == new.id


@pytest.mark.parametrize("corrected_side", ["purchase", "refund"])
@pytest.mark.parametrize("replaced_side", ["purchase", "refund"])
async def test_undo_after_a_replacement_brings_the_refund_back(
    db_session, corrected_side, replaced_side
):
    """A refund match resting under a corrected type follows the new row."""
    rows = {
        "purchase": _row(type="지출", description="shop", merchant="shop"),
        "refund": _row(type="지출", description="shop", merchant="shop", amount=5_000),
    }
    await _import(db_session, list(rows.values()))
    ids = {
        "purchase" if row.amount < 0 else "refund": row.id
        for row in await _stored(db_session)
    }
    db_session.add(
        SettlementMatch(
            original_transaction_id=ids["purchase"],
            settlement_transaction_id=ids["refund"],
            status="user_confirmed",
            matched_amount=5_000,
        )
    )
    await db_session.commit()
    (await db_session.get(Transaction, ids[corrected_side])).type_user = "이체"
    await db_session.commit()

    rows[replaced_side] |= {"description": "renamed", "merchant": "renamed"}
    _, changes = await _import(db_session, list(rows.values()))
    assert "possible_replacement" in changes
    replacement = (await _stored(db_session))[-1]
    assert replacement.id not in ids.values()
    ids[replaced_side] = replacement.id
    match = await db_session.scalar(select(SettlementMatch))
    assert (match.original_transaction_id, match.settlement_transaction_id) == (
        ids["purchase"],
        ids["refund"],
    )

    view = METRIC_TRANSACTIONS_VIEW.c
    refunded = select(view.settlement_refund_total).where(view.id == ids["purchase"])
    assert await db_session.scalar(refunded) == 0
    (await db_session.get(Transaction, ids[corrected_side])).type_user = None
    await db_session.commit()
    assert await db_session.scalar(refunded) == 5_000


async def test_undo_after_a_replacement_brings_the_rule_bundle_back(db_session):
    await _import(db_session, [_row(type="지출")])
    [old] = await _stored(db_session)
    bundle = RecurringCommitment(
        label="meal",
        merchant="meal",
        category_major="category-a",
        match_scope="merchant",
        origin="user",
    )
    db_session.add(bundle)
    old.type_user = "이체"
    await db_session.commit()
    await _import(
        db_session, [_row(type="지출", description="renamed", merchant="renamed")]
    )
    _, new = await _stored(db_session)
    view = TRANSACTION_NATURE_VIEW.c
    member_of = select(view.recurring_commitment_id).where(
        view.transaction_id == new.id
    )
    assert await db_session.scalar(member_of) is None
    new.type_user = None
    await db_session.commit()
    assert await db_session.scalar(member_of) is not None
