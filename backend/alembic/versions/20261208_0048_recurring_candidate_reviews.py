"""T069: persist human dismissals of recurring rename candidates.

Revision ID: 20261208_0048
Revises: 20261208_0047
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261208_0048"
down_revision: str | None = "20261208_0047"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "recurring_candidate_reviews",
        sa.Column("candidate_key", sa.String(64), primary_key=True),
        sa.Column(
            "commitment_id",
            sa.Integer(),
            sa.ForeignKey(
                "recurring_commitments.id",
                name="fk_recurring_candidate_reviews_commitment_id",
                ondelete="CASCADE",
            ),
            nullable=False,
        ),
        sa.Column("review_status", sa.String(20), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_recurring_candidate_reviews_commitment_id",
        "recurring_candidate_reviews",
        ["commitment_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_recurring_candidate_reviews_commitment_id",
        table_name="recurring_candidate_reviews",
    )
    op.drop_table("recurring_candidate_reviews")
