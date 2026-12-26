"""T106: let a transfer purpose rule cover one direction only.

Adds ``transfer_purpose_rules.direction`` (``any``, ``sent``, ``received``).
Every existing rule becomes ``any``, which matches exactly what it matched
before. ``vw_transfer_purpose`` keeps its columns; only rule matching changes.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261227_0054"
down_revision = "20261226_0053"
branch_labels = None
depends_on = None

# Frozen copies, independent of the runtime metric layer. BEFORE is 0041's copy
# (no later migration touched this view).
BEFORE = """
SELECT transfer_base.transaction_id, transfer_base.date, transfer_base.period, transfer_base.amount, transfer_base.currency, transfer_base.merchant, transfer_base.description, transfer_base.effective_category_major, transfer_base.effective_category_minor, transfer_base.transaction_purpose, coalesce(transfer_base.merchant_rule_id, transfer_base.category_rule_id) AS rule_id, applied_rule.purpose AS rule_purpose, coalesce(transfer_base.transaction_purpose, applied_rule.purpose, 'undecided') AS purpose, CASE WHEN (transfer_base.transaction_purpose IS NOT NULL) THEN 'transaction' WHEN (transfer_base.merchant_rule_id IS NOT NULL) THEN 'rule_merchant' WHEN (transfer_base.category_rule_id IS NOT NULL) THEN 'rule_category' ELSE 'none' END AS purpose_source 
FROM (SELECT vw_metric_transactions.id AS transaction_id, vw_metric_transactions.date AS date, vw_metric_transactions.period AS period, vw_metric_transactions.amount AS amount, vw_metric_transactions.currency AS currency, vw_metric_transactions.merchant AS merchant, vw_metric_transactions.description AS description, vw_metric_transactions.effective_category_major AS effective_category_major, vw_metric_transactions.effective_category_minor AS effective_category_minor, transfer_purpose_overrides.purpose AS transaction_purpose, (SELECT merchant_rule.id 
FROM transfer_purpose_rules AS merchant_rule 
WHERE merchant_rule.match_scope = 'merchant' AND merchant_rule.merchant = vw_metric_transactions.merchant ORDER BY merchant_rule.id 
 LIMIT 1) AS merchant_rule_id, (SELECT category_rule.id 
FROM transfer_purpose_rules AS category_rule 
WHERE category_rule.match_scope = 'category' AND category_rule.category_major = vw_metric_transactions.effective_category_major AND (category_rule.category_minor IS NOT DISTINCT FROM vw_metric_transactions.effective_category_minor OR category_rule.category_minor IS NULL) ORDER BY CASE WHEN (category_rule.category_minor IS NULL) THEN 1 ELSE 0 END, category_rule.id 
 LIMIT 1) AS category_rule_id 
FROM vw_metric_transactions LEFT OUTER JOIN transfer_purpose_overrides ON transfer_purpose_overrides.transaction_id = vw_metric_transactions.id 
WHERE vw_metric_transactions.type = '이체') AS transfer_base LEFT OUTER JOIN transfer_purpose_rules AS applied_rule ON applied_rule.id = coalesce(transfer_base.merchant_rule_id, transfer_base.category_rule_id)
"""

AFTER = """
SELECT transfer_base.transaction_id, transfer_base.date, transfer_base.period, transfer_base.amount, transfer_base.currency, transfer_base.merchant, transfer_base.description, transfer_base.effective_category_major, transfer_base.effective_category_minor, transfer_base.transaction_purpose, coalesce(transfer_base.merchant_rule_id, transfer_base.category_rule_id) AS rule_id, applied_rule.purpose AS rule_purpose, coalesce(transfer_base.transaction_purpose, applied_rule.purpose, 'undecided') AS purpose, CASE WHEN (transfer_base.transaction_purpose IS NOT NULL) THEN 'transaction' WHEN (transfer_base.merchant_rule_id IS NOT NULL) THEN 'rule_merchant' WHEN (transfer_base.category_rule_id IS NOT NULL) THEN 'rule_category' ELSE 'none' END AS purpose_source 
FROM (SELECT vw_metric_transactions.id AS transaction_id, vw_metric_transactions.date AS date, vw_metric_transactions.period AS period, vw_metric_transactions.amount AS amount, vw_metric_transactions.currency AS currency, vw_metric_transactions.merchant AS merchant, vw_metric_transactions.description AS description, vw_metric_transactions.effective_category_major AS effective_category_major, vw_metric_transactions.effective_category_minor AS effective_category_minor, transfer_purpose_overrides.purpose AS transaction_purpose, (SELECT merchant_rule.id 
FROM transfer_purpose_rules AS merchant_rule 
WHERE merchant_rule.match_scope = 'merchant' AND merchant_rule.merchant = vw_metric_transactions.merchant AND (merchant_rule.direction = 'any' OR merchant_rule.direction = 'sent' AND vw_metric_transactions.amount < 0 OR merchant_rule.direction = 'received' AND vw_metric_transactions.amount > 0) ORDER BY CASE WHEN (merchant_rule.direction = 'any') THEN 1 ELSE 0 END, merchant_rule.id 
 LIMIT 1) AS merchant_rule_id, (SELECT category_rule.id 
FROM transfer_purpose_rules AS category_rule 
WHERE category_rule.match_scope = 'category' AND category_rule.category_major = vw_metric_transactions.effective_category_major AND (category_rule.category_minor IS NOT DISTINCT FROM vw_metric_transactions.effective_category_minor OR category_rule.category_minor IS NULL) AND (category_rule.direction = 'any' OR category_rule.direction = 'sent' AND vw_metric_transactions.amount < 0 OR category_rule.direction = 'received' AND vw_metric_transactions.amount > 0) ORDER BY CASE WHEN (category_rule.category_minor IS NULL) THEN 1 ELSE 0 END, CASE WHEN (category_rule.direction = 'any') THEN 1 ELSE 0 END, category_rule.id 
 LIMIT 1) AS category_rule_id 
FROM vw_metric_transactions LEFT OUTER JOIN transfer_purpose_overrides ON transfer_purpose_overrides.transaction_id = vw_metric_transactions.id 
WHERE vw_metric_transactions.type = '이체') AS transfer_base LEFT OUTER JOIN transfer_purpose_rules AS applied_rule ON applied_rule.id = coalesce(transfer_base.merchant_rule_id, transfer_base.category_rule_id)
"""


def upgrade() -> None:
    op.add_column(
        "transfer_purpose_rules",
        sa.Column("direction", sa.String(10), nullable=False, server_default="any"),
    )
    op.execute("CREATE OR REPLACE VIEW vw_transfer_purpose AS " + AFTER)


def downgrade() -> None:
    # 0053 would apply a one-direction rule to both directions. Never widen it.
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM transfer_purpose_rules WHERE direction <> 'any') THEN
                RAISE EXCEPTION 'Change one-direction transfer rules before downgrading to 0053';
            END IF;
        END $$;
        """
    )
    op.execute("CREATE OR REPLACE VIEW vw_transfer_purpose AS " + BEFORE)
    op.drop_column("transfer_purpose_rules", "direction")
