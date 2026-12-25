"""T098: reversible human exclusions of a transaction from one installment plan."""

import sqlalchemy as sa
from alembic import op

revision = "20261225_0052"
down_revision = "20261224_0051"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "installment_plan_exclusions",
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("transactions.id", ondelete="CASCADE"),
            primary_key=True,
            autoincrement=False,
        ),
        sa.Column(
            "installment_plan_id",
            sa.Integer(),
            sa.ForeignKey("installment_plans.id", ondelete="CASCADE"),
            primary_key=True,
            autoincrement=False,
        ),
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


def downgrade() -> None:
    op.drop_table("installment_plan_exclusions")
