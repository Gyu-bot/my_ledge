"""T077: reversible registration waivers for individual historical payments."""

import sqlalchemy as sa
from alembic import op

revision = "20261212_0049"
down_revision = "20261208_0048"
branch_labels = None
depends_on = None

# Frozen 0047 view, including its original classification and precedence.
BEFORE = (
    "SELECT nature_staged.transaction_id, nature_staged.type, nature_staged.date, nature_staged.period, nature_staged.effective_category_major, nature_staged.effective_category_minor, nature_staged.merchant, nature_staged.loan_account_id, nature_staged.installment_plan_id, nature_staged.recurring_commitment_id, nature_staged.commitment_match, CASE WHEN (nature_staged.type != '지출') THEN NULL WHEN (nature_staged.loan_account_id IS NOT NULL) THEN 'loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'installment' WHEN (nature_staged.recurring_commitment_id IS NOT NULL) THEN 'recurring' ELSE NULL END AS commitment_kind, CASE WHEN (nature_staged.type != '지출') THEN 'not_applicable' WHEN (CASE WHEN (nature_staged.type != '지출') THEN NULL WHEN (nature_staged.loan_account_id IS NOT NULL) THEN 'loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'installment' WHEN (nature_staged.recurring_commitment_id IS NOT NULL) THEN 'recurring' ELSE NULL END IS NOT NULL) THEN 'committed' ELSE 'ad_hoc' END AS payment_form, nature_staged.transaction_adjustability, CASE WHEN (nature_staged.recurring_commitment_id IS NULL) THEN NULL ELSE member_commitment.adjustability END AS commitment_adjustability, nature_staged.category_default_adjustability, CASE WHEN (nature_staged.type != '지출') THEN 'not_applicable' WHEN (nature_staged.loan_account_id IS NOT NULL) THEN 'protected' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'protected' ELSE coalesce(nature_staged.transaction_adjustability, CASE WHEN (nature_staged.recurring_commitment_id IS NULL) THEN NULL ELSE member_commitment.adjustability END, inherited_category_commitment.adjustability, nature_staged.category_default_adjustability, 'undecided') END AS adjustability, CASE WHEN (nature_staged.type != '지출') THEN 'not_applicable' WHEN (nature_staged.loan_account_id IS NOT NULL) THEN 'fixed_loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'fixed_installment' WHEN (nature_staged.transaction_adjustability IS NOT NULL) THEN 'transaction' WHEN (CASE WHEN (nature_staged.recurring_commitment_id IS NULL) THEN NULL ELSE member_commitment.adjustability END IS NOT NULL) THEN 'commitment' WHEN (inherited_category_commitment.adjustability IS NOT NULL) THEN 'category_commitment' WHEN (nature_staged.category_default_adjustability IS NOT NULL) THEN 'category_default' ELSE 'none' END AS adjustability_source, nature_staged.excluded_from_commitments, CASE WHEN (nature_staged.type = '지출' AND nature_staged.installment_plan_id IS NULL AND nature_staged.installment_link_flag = true) THEN true ELSE false END AS installment_link_unconfirmed, nature_staged.necessity_conflict \n"
    "FROM (SELECT nature_base.transaction_id AS transaction_id, nature_base.type AS type, nature_base.date AS date, nature_base.period AS period, nature_base.effective_category_major AS effective_category_major, nature_base.effective_category_minor AS effective_category_minor, nature_base.merchant AS merchant, nature_base.loan_account_id AS loan_account_id, nature_base.installment_plan_id AS installment_plan_id, nature_base.transaction_adjustability AS transaction_adjustability, nature_base.explicit_commitment_id AS explicit_commitment_id, nature_base.excluded_from_commitments AS excluded_from_commitments, nature_base.installment_link_flag AS installment_link_flag, nature_base.necessity_conflict AS necessity_conflict, nature_base.rule_commitment_id AS rule_commitment_id, nature_base.category_default_adjustability AS category_default_adjustability, CASE WHEN (nature_base.type != '지출' OR nature_base.loan_account_id IS NOT NULL OR nature_base.installment_plan_id IS NOT NULL OR nature_base.excluded_from_commitments = true) THEN NULL ELSE coalesce(nature_base.explicit_commitment_id, nature_base.rule_commitment_id) END AS recurring_commitment_id, CASE WHEN (nature_base.type != '지출' OR nature_base.loan_account_id IS NOT NULL OR nature_base.installment_plan_id IS NOT NULL OR nature_base.excluded_from_commitments = true) THEN NULL WHEN (nature_base.explicit_commitment_id IS NOT NULL) THEN 'explicit' WHEN (nature_base.rule_commitment_id IS NOT NULL) THEN 'rule' ELSE NULL END AS commitment_match \n"
    "FROM (SELECT vw_metric_transactions.id AS transaction_id, vw_metric_transactions.type AS type, vw_metric_transactions.date AS date, vw_metric_transactions.period AS period, vw_metric_transactions.effective_category_major AS effective_category_major, vw_metric_transactions.effective_category_minor AS effective_category_minor, vw_metric_transactions.merchant AS merchant, vw_metric_transactions.loan_account_id AS loan_account_id, vw_metric_transactions.installment_plan_id AS installment_plan_id, transaction_nature_overrides.adjustability AS transaction_adjustability, transaction_nature_overrides.commitment_id AS explicit_commitment_id, coalesce(transaction_nature_overrides.excluded_from_commitments, false) AS excluded_from_commitments, coalesce(transaction_nature_overrides.installment_link_unconfirmed, false) AS installment_link_flag, coalesce(transaction_nature_overrides.necessity_conflict, false) AS necessity_conflict, (SELECT rule_commitment.id \n"
    "FROM recurring_commitments AS rule_commitment \n"
    "WHERE rule_commitment.category_major = vw_metric_transactions.effective_category_major AND rule_commitment.category_minor IS NOT DISTINCT FROM vw_metric_transactions.effective_category_minor AND (rule_commitment.match_scope = 'category' OR rule_commitment.match_scope = 'merchant' AND (rule_commitment.merchant_match = 'exact' AND rule_commitment.merchant = vw_metric_transactions.merchant OR rule_commitment.merchant_match = 'prefix' AND substr(replace(replace(replace(replace(lower(trim(vw_metric_transactions.merchant)), ' ', ''), '\t', ''), '\n"
    "', ''), '\r"
    "', ''), 1, length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), '\n"
    "', ''), '\r"
    "', ''))) = replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), '\n"
    "', ''), '\r"
    "', ''))) AND (rule_commitment.start_date IS NULL OR rule_commitment.start_date <= vw_metric_transactions.date) AND (rule_commitment.end_date IS NULL OR rule_commitment.end_date >= vw_metric_transactions.date) ORDER BY CASE WHEN (rule_commitment.match_scope = 'merchant' AND rule_commitment.merchant_match = 'exact') THEN 0 WHEN (rule_commitment.match_scope = 'merchant') THEN 1 ELSE 2 END, CASE WHEN (rule_commitment.merchant_match = 'prefix') THEN -length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), '\n"
    "', ''), '\r"
    "', '')) ELSE 0 END, rule_commitment.id \n"
    " LIMIT 1) AS rule_commitment_id, (SELECT category_default.adjustability \n"
    "FROM category_adjustability_defaults AS category_default \n"
    "WHERE category_default.category_major = vw_metric_transactions.effective_category_major AND (category_default.category_minor IS NOT DISTINCT FROM vw_metric_transactions.effective_category_minor OR category_default.category_minor IS NULL) ORDER BY CASE WHEN (category_default.category_minor IS NULL) THEN 1 ELSE 0 END \n"
    " LIMIT 1) AS category_default_adjustability \n"
    "FROM vw_metric_transactions LEFT OUTER JOIN transaction_nature_overrides ON transaction_nature_overrides.transaction_id = vw_metric_transactions.id) AS nature_base) AS nature_staged LEFT OUTER JOIN recurring_commitments AS member_commitment ON member_commitment.id = nature_staged.recurring_commitment_id LEFT OUTER JOIN recurring_commitments AS inherited_category_commitment ON member_commitment.match_scope = 'merchant' AND member_commitment.adjustability IS NULL AND inherited_category_commitment.id = (SELECT category_commitment_candidate.id \n"
    "FROM recurring_commitments AS category_commitment_candidate \n"
    "WHERE category_commitment_candidate.match_scope = 'category' AND category_commitment_candidate.adjustability IS NOT NULL AND category_commitment_candidate.category_major = nature_staged.effective_category_major AND category_commitment_candidate.category_minor IS NOT DISTINCT FROM nature_staged.effective_category_minor AND (category_commitment_candidate.start_date IS NULL OR category_commitment_candidate.start_date <= nature_staged.date) AND (category_commitment_candidate.end_date IS NULL OR category_commitment_candidate.end_date >= nature_staged.date) ORDER BY category_commitment_candidate.id \n"
    " LIMIT 1)"
)
AFTER = BEFORE.replace(
    "nature_staged.installment_link_flag = true",
    "nature_staged.installment_link_flag = true AND (nature_staged.transaction_id NOT IN "
    "(SELECT installment_completion_reviews.transaction_id FROM installment_completion_reviews))",
)


def upgrade() -> None:
    op.create_table(
        "installment_completion_reviews",
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("transactions.id", ondelete="CASCADE"),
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
    op.execute("CREATE OR REPLACE VIEW vw_transaction_nature AS " + AFTER)


def downgrade() -> None:
    op.execute("CREATE OR REPLACE VIEW vw_transaction_nature AS " + BEFORE)
    op.drop_table("installment_completion_reviews")
