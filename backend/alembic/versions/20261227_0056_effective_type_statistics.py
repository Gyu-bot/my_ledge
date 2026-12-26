"""T101: give the planner statistics on the effective transaction type.

PostgreSQL keeps no statistics on ``coalesce(type_user, type)`` by itself. It then
guesses that 0.5% of the rows match a type, picks nested loops over the whole
ledger, and the renamed-commitment query runs for minutes. No value changes.
"""

from alembic import op

revision = "20261227_0056"
down_revision = "20261227_0055"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE STATISTICS st_transactions_effective_type "
        "ON (coalesce(type_user, type)) FROM transactions"
    )
    # The object is empty until the next ANALYZE; do not wait for autovacuum.
    op.execute("ANALYZE transactions")


def downgrade() -> None:
    op.execute("DROP STATISTICS st_transactions_effective_type")
