"""User-corrected transaction type (T101).

The source ``type`` never changes. ``type_user`` wins everywhere a transaction
is analysed, so links that only apply to one type (loan, installment, bundle,
refund, transfer purpose ...) are kept but stop applying while the type does not
fit, and apply again as before once the correction is undone.

The preview runs the metric views' own SQL over the transaction with the type
replaced, so it cannot disagree with what the views show after saving.
"""

from collections.abc import Sequence

from fastapi import HTTPException, status
from sqlalchemy import String, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from app.schemas.transaction import (
    SignNotice,
    TransactionTypeEffect,
    TransactionTypePreviewResponse,
    TransactionTypeValue,
)
from app.services.bulk_transaction_edit_service import lock_transaction_rows
from app.services.metric_views import (
    EXPENSE,
    INCOME,
    METRIC_CURRENCY,
    _metric_transactions_select,
    _refund_allocations_select,
    _transaction_nature_select,
    _transfer_purpose_select,
)
from app.services.recurring_configuration_lock import lock_recurring_configuration
from app.services.settlement_match_service import (
    SettlementReplacementConflict,
    ensure_settlements_within_amounts,
)
from app.services.upload_rollback_service import lock as lock_upload_rollback


async def lock_for_type_change(db_session: AsyncSession, transaction_id: int) -> None:
    await lock_upload_rollback(db_session)
    await lock_recurring_configuration(db_session)
    await lock_transaction_rows(db_session, [transaction_id])


async def apply_type_change(
    db_session: AsyncSession, transaction: Transaction, type_user: str | None
) -> None:
    """Store the correction; the caller holds the locks and commits."""
    previous = transaction.effective_type
    transaction.type_user = None if type_user == transaction.type else type_user
    if transaction.effective_type == previous:
        return
    await db_session.flush()
    affected = {
        transaction.id,
        *await _settlement_counterparts(db_session, transaction.id),
    }
    if transaction.effective_type == EXPENSE:
        # The other side may have been allocated elsewhere in the meantime.
        try:
            await ensure_settlements_within_amounts(db_session, affected)
        except SettlementReplacementConflict as exc:
            await db_session.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    # A refund carries its purchase's loan, so both sides can move an estimate.
    from app.services.transactions_service import refresh_linked_loan_estimates

    await refresh_linked_loan_estimates(db_session, sorted(affected))


async def preview_transaction_type(
    db_session: AsyncSession,
    transaction_id: int,
    type_user: TransactionTypeValue | None,
) -> TransactionTypePreviewResponse:
    transaction = await db_session.get(Transaction, transaction_id)
    if transaction is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction not found.")
    current = transaction.effective_type
    after = type_user or transaction.type
    in_analysis, before_effects = await _effects(db_session, transaction, current)
    _, after_effects = await _effects(db_session, transaction, after)
    return TransactionTypePreviewResponse(
        transaction_id=transaction.id,
        amount=transaction.amount,
        type_original=transaction.type,
        type_current=current,
        type_next=after,
        changes_type=after != current,
        in_analysis=in_analysis,
        sign_notice=_sign_notice(after, transaction.amount),
        stops=[effect for effect in before_effects if effect not in after_effects],
        starts=[effect for effect in after_effects if effect not in before_effects],
    )


def _sign_notice(type_: str, amount: int) -> SignNotice | None:
    if type_ == EXPENSE and amount > 0:
        return "expense_refund"
    if type_ == INCOME and amount < 0:
        return "income_negative"
    return None


async def _settlement_counterparts(
    db_session: AsyncSession, transaction_id: int
) -> Sequence[int]:
    original = SettlementMatch.original_transaction_id
    refund = SettlementMatch.settlement_transaction_id
    rows = await db_session.execute(
        select(original, refund).where(
            or_(original == transaction_id, refund == transaction_id)
        )
    )
    return [
        refund_id if original_id == transaction_id else original_id
        for original_id, refund_id in rows
    ]


async def _effects(
    db_session: AsyncSession, transaction: Transaction, type_: str
) -> tuple[bool, list[TransactionTypeEffect]]:
    """Everything that applies to the transaction if its type were ``type_``."""
    tx_id = transaction.id
    stored = Transaction.__table__
    # The transaction as it would be, next to its unchanged refund partners.
    projected = (
        select(
            *[
                literal(type_, String(10)).label("type_user")
                if field.name == "type_user"
                else field
                for field in stored.c
            ]
        )
        .where(stored.c.id == tx_id)
        .union_all(
            select(stored).where(
                stored.c.id.in_(await _settlement_counterparts(db_session, tx_id)),
                stored.c.id != tx_id,
            )
        )
        .cte("type_preview_transactions")
    )
    allocations = _refund_allocations_select(projected).cte("type_preview_allocations")
    metrics = _metric_transactions_select(projected, allocations).cte(
        "type_preview_metrics"
    )
    nature = _transaction_nature_select(metrics).cte("type_preview_nature")
    row = (
        (
            await db_session.execute(
                select(nature).where(nature.c.transaction_id == tx_id)
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return False, []

    effects: list[TransactionTypeEffect] = []
    if row["type"] == EXPENSE:
        if row["loan_account_id"] is not None:
            effects.append(await _loan_effect(db_session, tx_id))
        if row["installment_plan_id"] is not None:
            effects.append(await _installment_effect(db_session, tx_id))
        if row["recurring_commitment_id"] is not None:
            commitment = await db_session.get_one(
                RecurringCommitment, row["recurring_commitment_id"]
            )
            effects.append(
                TransactionTypeEffect(
                    kind="recurring",
                    origin="rule" if row["commitment_match"] == "rule" else "stored",
                    label=commitment.label
                    or commitment.merchant
                    or commitment.category_major,
                )
            )
        if row["adjustability_source"] == "transaction":
            effects.append(
                TransactionTypeEffect(
                    kind="adjustability", origin="stored", label=row["adjustability"]
                )
            )
        event_name = await db_session.scalar(
            select(OneOffEvent.name)
            .join(OneOffEventMember, OneOffEventMember.event_id == OneOffEvent.id)
            .where(OneOffEventMember.transaction_id == tx_id)
        )
        if event_name is not None and transaction.currency.upper() == METRIC_CURRENCY:
            effects.append(
                TransactionTypeEffect(kind="one_off", origin="stored", label=event_name)
            )

    other = projected.alias("counterpart")
    refunds = await db_session.execute(
        select(other.c.id, other.c.merchant, allocations.c.matched_amount)
        .select_from(allocations)
        .join(
            other,
            or_(
                (allocations.c.original_transaction_id == tx_id)
                & (other.c.id == allocations.c.refund_transaction_id),
                (allocations.c.refund_transaction_id == tx_id)
                & (other.c.id == allocations.c.original_transaction_id),
            ),
        )
        .order_by(other.c.id)
    )
    effects.extend(
        TransactionTypeEffect(
            kind="refund",
            origin="stored",
            label=merchant,
            amount=matched_amount,
            related_transaction_id=other_id,
        )
        for other_id, merchant, matched_amount in refunds
    )

    purposes = _transfer_purpose_select(metrics).subquery("type_preview_purposes")
    purpose = (
        (
            await db_session.execute(
                select(purposes.c.purpose, purposes.c.purpose_source).where(
                    purposes.c.transaction_id == tx_id
                )
            )
        )
        .mappings()
        .one_or_none()
    )
    if purpose is not None and purpose["purpose_source"] != "none":
        effects.append(
            TransactionTypeEffect(
                kind="transfer_purpose",
                origin="stored"
                if purpose["purpose_source"] == "transaction"
                else "rule",
                label=purpose["purpose"],
            )
        )
    return True, effects


async def _loan_effect(
    db_session: AsyncSession, transaction_id: int
) -> TransactionTypeEffect:
    label = await db_session.scalar(
        select(
            func.coalesce(
                LoanAccount.display_name_user,
                LoanAccount.lender + " " + LoanAccount.product_name,
            )
        )
        .join(
            LoanTransactionLink, LoanTransactionLink.loan_account_id == LoanAccount.id
        )
        .where(LoanTransactionLink.transaction_id == transaction_id)
    )
    return TransactionTypeEffect(kind="loan", origin="stored", label=label or "")


async def _installment_effect(
    db_session: AsyncSession, transaction_id: int
) -> TransactionTypeEffect:
    label, number = (
        await db_session.execute(
            select(
                InstallmentPlan.display_name,
                InstallmentTransactionLink.installment_number,
            )
            .join(
                InstallmentTransactionLink,
                InstallmentTransactionLink.installment_plan_id == InstallmentPlan.id,
            )
            .where(InstallmentTransactionLink.transaction_id == transaction_id)
        )
    ).one()
    return TransactionTypeEffect(
        kind="installment", origin="stored", label=label, installment_number=number
    )
