from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class RecurringCandidateReview(TimestampMixin, Base):
    __tablename__ = "recurring_candidate_reviews"

    candidate_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    commitment_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey(
            "recurring_commitments.id",
            ondelete="CASCADE",
            name="fk_recurring_candidate_reviews_commitment_id",
        ),
        nullable=False,
        index=True,
    )
    review_status: Mapped[str] = mapped_column(String(20), nullable=False)
