"""A human waived registration for this specific past installment payment."""

from sqlalchemy import ForeignKey, select
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class InstallmentCompletionReview(TimestampMixin, Base):
    __tablename__ = "installment_completion_reviews"

    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"), primary_key=True
    )


def completed_installment_ids():
    return select(InstallmentCompletionReview.transaction_id)
