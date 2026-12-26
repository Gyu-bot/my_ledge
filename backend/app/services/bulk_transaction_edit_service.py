"""Validate and serialize bulk classification edits before any override is written."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import case, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.transaction import Transaction, effective_type_expression
from app.schemas.bulk_transaction_edit import (
    BulkTransactionEditErrorDetail,
    BulkTransactionEditReason,
    BulkTransactionEditRejection,
)
from app.services.metric_views import (
    EXPENSE,
    METRIC_CURRENCY,
    REFUND_ALLOCATIONS_VIEW,
    _is_effective,
)
from app.services.recurring_configuration_lock import lock_recurring_configuration
from app.services.upload_rollback_service import lock as lock_upload_rollback

_REJECTION_DETAILS: dict[BulkTransactionEditReason, str] = {
    "not_found": "Transaction does not exist.",
    "inactive": "Deleted, merged, and superseded transactions cannot be edited.",
    "not_krw": "Only KRW transactions can be edited.",
    "wrong_type": "Transaction must be of type {required_type}.",
    "loan_linked": "A linked loan fixes adjustability to protected.",
    "installment_linked": "A linked installment fixes adjustability to protected.",
    "fully_allocated_refund": "All confirmed refund allocations use the original purchases' adjustability.",
}


async def lock_transaction_rows(db_session: AsyncSession, ids: list[int]) -> None:
    # Loan/installment writers lock these same rows. The following read is a
    # separate statement so it sees links committed by a writer we just waited on.
    await db_session.execute(
        select(Transaction.id)
        .where(Transaction.id.in_(ids))
        .order_by(Transaction.id)
        .with_for_update()
    )


async def _validate_transactions(
    db_session: AsyncSession,
    ids: list[int],
    required_type: Literal["지출", "이체"],
) -> None:
    tx = Transaction.__table__.c
    conditions = [
        (~_is_effective(Transaction.__table__), "inactive"),
        (func.upper(tx.currency) != METRIC_CURRENCY, "not_krw"),
        (effective_type_expression(tx) != required_type, "wrong_type"),
    ]
    if required_type == EXPENSE:
        allocations = REFUND_ALLOCATIONS_VIEW.c
        allocated_total = (
            select(func.sum(allocations.matched_amount))
            .where(allocations.refund_transaction_id == tx.id)
            .scalar_subquery()
        )
        # Same rule used to omit a self line in vw_metric_flow_lines. Only
        # canonical confirmed allocations count, after checking both participants.
        conditions.extend(
            [
                (
                    exists().where(LoanTransactionLink.transaction_id == tx.id),
                    "loan_linked",
                ),
                (
                    exists().where(InstallmentTransactionLink.transaction_id == tx.id),
                    "installment_linked",
                ),
                (
                    (tx.amount > 0) & (tx.amount <= allocated_total),
                    "fully_allocated_refund",
                ),
            ]
        )
    # Outside the ledger's integer PK range, an ID is missing rather than an
    # asyncpg bind overflow. Keep it in the rejection report in request order.
    possible_ids = [tx_id for tx_id in ids if tx_id <= 2_147_483_647]
    reasons: dict[int, BulkTransactionEditReason | None] = {}
    if possible_ids:
        await lock_transaction_rows(db_session, possible_ids)
        reasons = dict(
            (
                await db_session.execute(
                    select(tx.id, case(*conditions)).where(tx.id.in_(possible_ids))
                )
            )
            .tuples()
            .all()
        )
    rejections = [
        BulkTransactionEditRejection(
            transaction_id=tx_id,
            reason_code=reason,
            detail=_REJECTION_DETAILS[reason].format(required_type=required_type),
        )
        for tx_id in ids
        if (reason := reasons.get(tx_id, "not_found")) is not None
    ]
    if rejections:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=BulkTransactionEditErrorDetail(rejections=rejections).model_dump(),
        )


@asynccontextmanager
async def bulk_transaction_edit(
    db_session: AsyncSession,
    ids: list[int],
    *,
    required_type: Literal["지출", "이체"],
) -> AsyncIterator[None]:
    try:
        await lock_upload_rollback(db_session)
        if required_type == EXPENSE:
            # Match _membership_write lock order so commitment deletion cannot
            # drop a TransactionNatureOverride row concurrently.
            await lock_recurring_configuration(db_session)
        await _validate_transactions(db_session, ids, required_type)
        yield
        await db_session.commit()
    except Exception:
        await db_session.rollback()
        raise
