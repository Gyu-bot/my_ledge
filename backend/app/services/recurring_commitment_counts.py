"""Payment counts shared by the recurring commitment list and forecast."""

from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.nature_axes import RecurringCommitment
from app.services.metric_views import EXPENSE, FLOW_LINES_VIEW


def recurring_payment_count():
    lines = FLOW_LINES_VIEW
    # Refunds affect observed spend, but do not fulfill a payment occurrence.
    return func.count(lines.c.transaction_id.distinct()).filter(
        lines.c.commitment_kind == "recurring", lines.c.amount < 0
    )


def remaining_recurring_count(
    commitment: RecurringCommitment, payment_count: int
) -> int | None:
    if commitment.cycle == "n_times" and commitment.total_count is not None:
        return max(commitment.total_count - payment_count, 0)
    return None


async def recurring_exhaustion_dates(
    db_session: AsyncSession,
    commitments: dict[int, RecurringCommitment],
    start: date,
    expense_lines: list[dict[str, Any]],
) -> dict[int, date]:
    finite = {
        item.id: item
        for item in commitments.values()
        if item.cycle == "n_times" and item.total_count is not None
    }
    if not finite:
        return {}
    lines = FLOW_LINES_VIEW
    # Continue lifetime counts from before the loaded window. Its lines are
    # already in posting order, including refunds which never count as payments.
    counts = await db_session.execute(
        select(lines.c.recurring_commitment_id, recurring_payment_count())
        .where(
            lines.c.type == EXPENSE,
            lines.c.recurring_commitment_id.in_(finite),
            lines.c.date < start,
        )
        .group_by(lines.c.recurring_commitment_id)
    )
    paid = dict(counts.all())
    exhausted = {
        key: start
        for key, count in paid.items()
        if remaining_recurring_count(finite[key], count) == 0
    }
    seen: set[tuple[int, int]] = set()
    for row in expense_lines:
        key = row["recurring_commitment_id"]
        if key not in finite or key in exhausted:
            continue
        payment = (key, row["transaction_id"])
        if (
            row["commitment_kind"] == "recurring"
            and row["amount"] < 0
            and payment not in seen
        ):
            seen.add(payment)
            paid[key] = paid.get(key, 0) + 1
        if remaining_recurring_count(finite[key], paid.get(key, 0)) == 0:
            exhausted[key] = row["date"]
    return exhausted
