"""T082: literal substring merchant rules, after prefixes and before categories."""

from alembic import op

revision = "20261212_0050"
down_revision = "20261212_0049"
branch_labels = None
depends_on = None

# Frozen 0049 and 0050 share the same view outside the merchant predicate and
# ordering. Keep historical definitions independent of application imports.
_HEAD = (
    "SELECT nature_staged.transaction_id, nature_staged.type, nature_staged.date, "
    "nature_staged.period, nature_staged.effective_category_major, "
    "nature_staged.effective_category_minor, nature_staged.merchant, "
    "nature_staged.loan_account_id, nature_staged.installment_plan_id, "
    "nature_staged.recurring_commitment_id, nature_staged.commitment_match, CASE WHEN "
    "(nature_staged.type != '지출') THEN NULL WHEN (nature_staged.loan_account_id IS NOT NULL) THEN "
    "'loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'installment' WHEN "
    "(nature_staged.recurring_commitment_id IS NOT NULL) THEN 'recurring' ELSE NULL END AS "
    "commitment_kind, CASE WHEN (nature_staged.type != '지출') THEN 'not_applicable' WHEN (CASE "
    "WHEN (nature_staged.type != '지출') THEN NULL WHEN (nature_staged.loan_account_id IS NOT NULL) "
    "THEN 'loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN 'installment' WHEN "
    "(nature_staged.recurring_commitment_id IS NOT NULL) THEN 'recurring' ELSE NULL END IS NOT "
    "NULL) THEN 'committed' ELSE 'ad_hoc' END AS payment_form, "
    "nature_staged.transaction_adjustability, CASE WHEN (nature_staged.recurring_commitment_id IS "
    "NULL) THEN NULL ELSE member_commitment.adjustability END AS commitment_adjustability, "
    "nature_staged.category_default_adjustability, CASE WHEN (nature_staged.type != '지출') THEN "
    "'not_applicable' WHEN (nature_staged.loan_account_id IS NOT NULL) THEN 'protected' WHEN "
    "(nature_staged.installment_plan_id IS NOT NULL) THEN 'protected' ELSE "
    "coalesce(nature_staged.transaction_adjustability, CASE WHEN "
    "(nature_staged.recurring_commitment_id IS NULL) THEN NULL ELSE "
    "member_commitment.adjustability END, inherited_category_commitment.adjustability, "
    "nature_staged.category_default_adjustability, 'undecided') END AS adjustability, CASE WHEN "
    "(nature_staged.type != '지출') THEN 'not_applicable' WHEN (nature_staged.loan_account_id IS "
    "NOT NULL) THEN 'fixed_loan' WHEN (nature_staged.installment_plan_id IS NOT NULL) THEN "
    "'fixed_installment' WHEN (nature_staged.transaction_adjustability IS NOT NULL) THEN "
    "'transaction' WHEN (CASE WHEN (nature_staged.recurring_commitment_id IS NULL) THEN NULL ELSE "
    "member_commitment.adjustability END IS NOT NULL) THEN 'commitment' WHEN "
    "(inherited_category_commitment.adjustability IS NOT NULL) THEN 'category_commitment' WHEN "
    "(nature_staged.category_default_adjustability IS NOT NULL) THEN 'category_default' ELSE "
    "'none' END AS adjustability_source, nature_staged.excluded_from_commitments, CASE WHEN "
    "(nature_staged.type = '지출' AND nature_staged.installment_plan_id IS NULL AND "
    "nature_staged.installment_link_flag = true AND (nature_staged.transaction_id NOT IN (SELECT "
    "installment_completion_reviews.transaction_id FROM installment_completion_reviews))) THEN "
    "true ELSE false END AS installment_link_unconfirmed, nature_staged.necessity_conflict \nFROM "
    "(SELECT nature_base.transaction_id AS transaction_id, nature_base.type AS type, "
    "nature_base.date AS date, nature_base.period AS period, nature_base.effective_category_major "
    "AS effective_category_major, nature_base.effective_category_minor AS "
    "effective_category_minor, nature_base.merchant AS merchant, nature_base.loan_account_id AS "
    "loan_account_id, nature_base.installment_plan_id AS installment_plan_id, "
    "nature_base.transaction_adjustability AS transaction_adjustability, "
    "nature_base.explicit_commitment_id AS explicit_commitment_id, "
    "nature_base.excluded_from_commitments AS excluded_from_commitments, "
    "nature_base.installment_link_flag AS installment_link_flag, nature_base.necessity_conflict "
    "AS necessity_conflict, nature_base.rule_commitment_id AS rule_commitment_id, "
    "nature_base.category_default_adjustability AS category_default_adjustability, CASE WHEN "
    "(nature_base.type != '지출' OR nature_base.loan_account_id IS NOT NULL OR "
    "nature_base.installment_plan_id IS NOT NULL OR nature_base.excluded_from_commitments = true) "
    "THEN NULL ELSE coalesce(nature_base.explicit_commitment_id, nature_base.rule_commitment_id) "
    "END AS recurring_commitment_id, CASE WHEN (nature_base.type != '지출' OR "
    "nature_base.loan_account_id IS NOT NULL OR nature_base.installment_plan_id IS NOT NULL OR "
    "nature_base.excluded_from_commitments = true) THEN NULL WHEN "
    "(nature_base.explicit_commitment_id IS NOT NULL) THEN 'explicit' WHEN "
    "(nature_base.rule_commitment_id IS NOT NULL) THEN 'rule' ELSE NULL END AS commitment_match "
    "\nFROM (SELECT vw_metric_transactions.id AS transaction_id, vw_metric_transactions.type AS "
    "type, vw_metric_transactions.date AS date, vw_metric_transactions.period AS period, "
    "vw_metric_transactions.effective_category_major AS effective_category_major, "
    "vw_metric_transactions.effective_category_minor AS effective_category_minor, "
    "vw_metric_transactions.merchant AS merchant, vw_metric_transactions.loan_account_id AS "
    "loan_account_id, vw_metric_transactions.installment_plan_id AS installment_plan_id, "
    "transaction_nature_overrides.adjustability AS transaction_adjustability, "
    "transaction_nature_overrides.commitment_id AS explicit_commitment_id, "
    "coalesce(transaction_nature_overrides.excluded_from_commitments, false) AS "
    "excluded_from_commitments, "
    "coalesce(transaction_nature_overrides.installment_link_unconfirmed, false) AS "
    "installment_link_flag, coalesce(transaction_nature_overrides.necessity_conflict, false) AS "
    "necessity_conflict, (SELECT rule_commitment.id \nFROM recurring_commitments AS "
    "rule_commitment \nWHERE rule_commitment.category_major = "
    "vw_metric_transactions.effective_category_major AND rule_commitment.category_minor IS NOT "
    "DISTINCT FROM vw_metric_transactions.effective_category_minor AND "
    "(rule_commitment.match_scope = 'category' OR rule_commitment.match_scope = 'merchant' "
)
_TAIL = (
    " LIMIT 1) AS rule_commitment_id, (SELECT category_default.adjustability \nFROM "
    "category_adjustability_defaults AS category_default \nWHERE category_default.category_major = "
    "vw_metric_transactions.effective_category_major AND (category_default.category_minor IS NOT "
    "DISTINCT FROM vw_metric_transactions.effective_category_minor OR "
    "category_default.category_minor IS NULL) ORDER BY CASE WHEN (category_default.category_minor "
    "IS NULL) THEN 1 ELSE 0 END \n LIMIT 1) AS category_default_adjustability \nFROM "
    "vw_metric_transactions LEFT OUTER JOIN transaction_nature_overrides ON "
    "transaction_nature_overrides.transaction_id = vw_metric_transactions.id) AS nature_base) AS "
    "nature_staged LEFT OUTER JOIN recurring_commitments AS member_commitment ON "
    "member_commitment.id = nature_staged.recurring_commitment_id LEFT OUTER JOIN "
    "recurring_commitments AS inherited_category_commitment ON member_commitment.match_scope = "
    "'merchant' AND member_commitment.adjustability IS NULL AND inherited_category_commitment.id "
    "= (SELECT category_commitment_candidate.id \nFROM recurring_commitments AS "
    "category_commitment_candidate \nWHERE category_commitment_candidate.match_scope = 'category' "
    "AND category_commitment_candidate.adjustability IS NOT NULL AND "
    "category_commitment_candidate.category_major = nature_staged.effective_category_major AND "
    "category_commitment_candidate.category_minor IS NOT DISTINCT FROM "
    "nature_staged.effective_category_minor AND (category_commitment_candidate.start_date IS NULL "
    "OR category_commitment_candidate.start_date <= nature_staged.date) AND "
    "(category_commitment_candidate.end_date IS NULL OR category_commitment_candidate.end_date >= "
    "nature_staged.date) ORDER BY category_commitment_candidate.id \n LIMIT 1)"
)
BEFORE = (
    _HEAD
    + (
        "AND (rule_commitment.merchant_match = 'exact' AND rule_commitment.merchant = "
        "vw_metric_transactions.merchant OR rule_commitment.merchant_match = 'prefix' AND "
        "substr(replace(replace(replace(replace(lower(trim(vw_metric_transactions.merchant)), ' ', "
        "''), '\t', ''), '\n', ''), '\r', ''), 1, "
        "length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', "
        "''), '\n', ''), '\r', ''))) = "
        "replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), "
        "'\n', ''), '\r', ''))) AND (rule_commitment.start_date IS NULL OR rule_commitment.start_date "
        "<= vw_metric_transactions.date) AND (rule_commitment.end_date IS NULL OR "
        "rule_commitment.end_date >= vw_metric_transactions.date) ORDER BY CASE WHEN "
        "(rule_commitment.match_scope = 'merchant' AND rule_commitment.merchant_match = 'exact') THEN "
        "0 WHEN (rule_commitment.match_scope = 'merchant') THEN 1 ELSE 2 END, CASE WHEN "
        "(rule_commitment.merchant_match = 'prefix') THEN "
        "-length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), "
        "'\t', ''), '\n', ''), '\r', '')) ELSE 0 END, rule_commitment.id \n"
    )
    + _TAIL
)
AFTER = (
    _HEAD
    + (
        "AND (rule_commitment.merchant_match = 'exact' AND rule_commitment.merchant = "
        "vw_metric_transactions.merchant OR rule_commitment.merchant_match = 'prefix' AND "
        "substr(replace(replace(replace(replace(lower(trim(vw_metric_transactions.merchant)), ' ', "
        "''), '\t', ''), '\n', ''), '\r', ''), 1, "
        "length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', "
        "''), '\n', ''), '\r', ''))) = "
        "replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), "
        "'\n', ''), '\r', '') OR rule_commitment.merchant_match = 'contains' AND "
        "replace(replace(replace(replace(replace(lower(trim(vw_metric_transactions.merchant)), ' ', "
        "''), '\t', ''), '\n', ''), '\r', ''), "
        "replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), '\t', ''), "
        "'\n', ''), '\r', ''), '') != "
        "replace(replace(replace(replace(lower(trim(vw_metric_transactions.merchant)), ' ', ''), '\t', "
        "''), '\n', ''), '\r', ''))) AND (rule_commitment.start_date IS NULL OR "
        "rule_commitment.start_date <= vw_metric_transactions.date) AND (rule_commitment.end_date IS "
        "NULL OR rule_commitment.end_date >= vw_metric_transactions.date) ORDER BY CASE WHEN "
        "(rule_commitment.match_scope = 'merchant' AND rule_commitment.merchant_match = 'exact') THEN "
        "0 WHEN (rule_commitment.merchant_match = 'prefix') THEN 1 WHEN "
        "(rule_commitment.merchant_match = 'contains') THEN 2 ELSE 3 END, CASE WHEN "
        "(rule_commitment.merchant_match IN ('prefix', 'contains')) THEN "
        "-length(replace(replace(replace(replace(lower(trim(rule_commitment.merchant)), ' ', ''), "
        "'\t', ''), '\n', ''), '\r', '')) ELSE 0 END, rule_commitment.id \n"
    )
    + _TAIL
)


def _replace_rule_constraint(allowed: str) -> None:
    op.drop_constraint(
        "ck_recurring_merchant_match", "recurring_commitments", type_="check"
    )
    op.create_check_constraint(
        "ck_recurring_merchant_match",
        "recurring_commitments",
        allowed,
    )


def upgrade() -> None:
    _replace_rule_constraint("merchant_match IN ('exact', 'prefix', 'contains')")
    op.execute("CREATE OR REPLACE VIEW vw_transaction_nature AS " + AFTER)


def downgrade() -> None:
    # User-defined substring rules have no lossless representation on 0049.
    # Refuse to silently narrow their scope or delete them.
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM recurring_commitments WHERE merchant_match = 'contains') THEN
                RAISE EXCEPTION 'Change contains rules before downgrading to 0049';
            END IF;
        END $$;
        """
    )
    _replace_rule_constraint("merchant_match IN ('exact', 'prefix')")
    op.execute("CREATE OR REPLACE VIEW vw_transaction_nature AS " + BEFORE)
