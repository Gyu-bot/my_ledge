"""A human decided this transaction does not belong to this installment plan."""

from collections import defaultdict

from sqlalchemy import ForeignKey, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class InstallmentPlanExclusion(TimestampMixin, Base):
    __tablename__ = "installment_plan_exclusions"

    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"), primary_key=True
    )
    installment_plan_id: Mapped[int] = mapped_column(
        ForeignKey("installment_plans.id", ondelete="CASCADE"), primary_key=True
    )


async def excluded_plan_ids_by_transaction(
    db_session: AsyncSession,
) -> dict[int, set[int]]:
    excluded: dict[int, set[int]] = defaultdict(set)
    for transaction_id, plan_id in await db_session.execute(
        select(
            InstallmentPlanExclusion.transaction_id,
            InstallmentPlanExclusion.installment_plan_id,
        )
    ):
        excluded[transaction_id].add(plan_id)
    return excluded
