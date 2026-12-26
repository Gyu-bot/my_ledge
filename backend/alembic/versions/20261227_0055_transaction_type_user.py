"""T101: let a user correct a transaction type without touching the source.

Adds nullable ``transactions.type_user``. The three views that read the source
type now read ``coalesce(type_user, type)``; every other view reads one of them.
``vw_transactions_effective`` also gains ``type_original`` and ``type_user`` as
its last columns. No existing row gets a user type, so no total changes.
"""

import sqlalchemy as sa
from alembic import op

revision = "20261227_0055"
down_revision = "20261227_0054"
branch_labels = None
depends_on = None

# Frozen copies, independent of the runtime layer. The BEFORE copies are 0041's
# (no later migration touched these views).
BEFORE = {
    "vw_metric_refund_allocations": """
SELECT settlement_matches.id AS settlement_match_id, settlement_matches.settlement_transaction_id AS refund_transaction_id, settlement_matches.original_transaction_id AS original_transaction_id, settlement_matches.matched_amount AS matched_amount, settlement_matches.status AS status 
FROM settlement_matches JOIN transactions AS original_tx ON original_tx.id = settlement_matches.original_transaction_id JOIN transactions AS refund_tx ON refund_tx.id = settlement_matches.settlement_transaction_id 
WHERE settlement_matches.status IN ('auto_confirmed', 'user_confirmed') AND settlement_matches.matched_amount > 0 AND original_tx.is_deleted = false AND original_tx.merged_into_id IS NULL AND original_tx.superseded_by_transaction_id IS NULL AND (original_tx.source_lifecycle_status IS NULL OR original_tx.source_lifecycle_status != 'superseded') AND refund_tx.is_deleted = false AND refund_tx.merged_into_id IS NULL AND refund_tx.superseded_by_transaction_id IS NULL AND (refund_tx.source_lifecycle_status IS NULL OR refund_tx.source_lifecycle_status != 'superseded') AND original_tx.type = '지출' AND original_tx.amount < 0 AND refund_tx.type = '지출' AND refund_tx.amount > 0 AND upper(original_tx.currency) = 'KRW' AND upper(refund_tx.currency) = 'KRW'
""",
    "vw_metric_transactions": """
SELECT transactions.id AS id, transactions.date AS date, transactions.time AS time, to_char(transactions.date, 'YYYY-MM') AS period, transactions.type AS type, transactions.amount AS amount, transactions.currency AS currency, coalesce(transactions.category_major_user, transactions.category_major) AS effective_category_major, coalesce(transactions.category_minor_user, transactions.category_minor) AS effective_category_minor, transactions.merchant AS merchant, transactions.description AS description, transactions.payment_method AS payment_method, loan_transaction_links.loan_account_id AS loan_account_id, installment_transaction_links.installment_plan_id AS installment_plan_id, installment_transaction_links.installment_number AS installment_number, coalesce(received_refunds.total, 0) AS settlement_refund_total, coalesce(allocated_refunds.total, 0) AS settlement_allocated_total, CASE WHEN (transactions.type = '지출' AND transactions.amount < 0) THEN transactions.amount + coalesce(received_refunds.total, 0) WHEN (transactions.type = '지출' AND transactions.amount > 0) THEN transactions.amount - coalesce(allocated_refunds.total, 0) ELSE transactions.amount END AS purchase_net_amount 
FROM transactions LEFT OUTER JOIN loan_transaction_links ON loan_transaction_links.transaction_id = transactions.id LEFT OUTER JOIN installment_transaction_links ON installment_transaction_links.transaction_id = transactions.id LEFT OUTER JOIN (SELECT vw_metric_refund_allocations.original_transaction_id AS transaction_id, sum(vw_metric_refund_allocations.matched_amount) AS total 
FROM vw_metric_refund_allocations GROUP BY vw_metric_refund_allocations.original_transaction_id) AS received_refunds ON transactions.id = received_refunds.transaction_id LEFT OUTER JOIN (SELECT vw_metric_refund_allocations.refund_transaction_id AS transaction_id, sum(vw_metric_refund_allocations.matched_amount) AS total 
FROM vw_metric_refund_allocations GROUP BY vw_metric_refund_allocations.refund_transaction_id) AS allocated_refunds ON transactions.id = allocated_refunds.transaction_id 
WHERE transactions.is_deleted = false AND transactions.merged_into_id IS NULL AND transactions.superseded_by_transaction_id IS NULL AND (transactions.source_lifecycle_status IS NULL OR transactions.source_lifecycle_status != 'superseded')
""",
    "vw_transactions_effective": """
WITH latest_loans AS (
    SELECT
        l.lender,
        l.product_name,
        l.start_date AS loan_start_date,
        l.maturity_date AS loan_maturity_date
    FROM loans l
    JOIN (
        SELECT lender, product_name, MAX(snapshot_date) AS latest_snapshot_date
        FROM loans
        GROUP BY lender, product_name
    ) latest
      ON latest.lender = l.lender
     AND latest.product_name = l.product_name
     AND latest.latest_snapshot_date = l.snapshot_date
)
SELECT
    t.id,
    t.date,
    t.time,
    t.type,
    t.category_major,
    t.category_minor,
    t.category_major_user,
    t.category_minor_user,
    COALESCE(t.category_major_user, t.category_major) AS effective_category_major,
    COALESCE(t.category_minor_user, t.category_minor) AS effective_category_minor,
    t.description,
    t.merchant,
    t.amount,
    t.currency,
    t.payment_method,
    t.memo,
    ltl.loan_account_id,
    la.lender AS loan_lender,
    la.product_name AS loan_product_name,
    COALESCE(la.display_name_user, la.lender || ' ' || la.product_name) AS loan_display_name,
    la.loan_kind AS loan_kind,
    ll.loan_start_date AS loan_start_date,
    ll.loan_maturity_date AS loan_maturity_date,
    ltl.repayment_type AS loan_repayment_type,
    ltl.memo AS loan_link_memo,
    t.is_deleted,
    t.merged_into_id,
    t.source,
    t.created_at,
    t.updated_at
FROM transactions t
LEFT JOIN loan_transaction_links ltl ON ltl.transaction_id = t.id
LEFT JOIN loan_accounts la ON la.id = ltl.loan_account_id
LEFT JOIN latest_loans ll
  ON ll.lender = la.lender
 AND ll.product_name = la.product_name
WHERE t.is_deleted = FALSE
  AND t.merged_into_id IS NULL
""",
}

AFTER = {
    "vw_metric_refund_allocations": """
SELECT settlement_matches.id AS settlement_match_id, settlement_matches.settlement_transaction_id AS refund_transaction_id, settlement_matches.original_transaction_id AS original_transaction_id, settlement_matches.matched_amount AS matched_amount, settlement_matches.status AS status 
FROM settlement_matches JOIN transactions AS original_tx ON original_tx.id = settlement_matches.original_transaction_id JOIN transactions AS refund_tx ON refund_tx.id = settlement_matches.settlement_transaction_id 
WHERE settlement_matches.status IN ('auto_confirmed', 'user_confirmed') AND settlement_matches.matched_amount > 0 AND original_tx.is_deleted = false AND original_tx.merged_into_id IS NULL AND original_tx.superseded_by_transaction_id IS NULL AND (original_tx.source_lifecycle_status IS NULL OR original_tx.source_lifecycle_status != 'superseded') AND refund_tx.is_deleted = false AND refund_tx.merged_into_id IS NULL AND refund_tx.superseded_by_transaction_id IS NULL AND (refund_tx.source_lifecycle_status IS NULL OR refund_tx.source_lifecycle_status != 'superseded') AND coalesce(original_tx.type_user, original_tx.type) = '지출' AND original_tx.amount < 0 AND coalesce(refund_tx.type_user, refund_tx.type) = '지출' AND refund_tx.amount > 0 AND upper(original_tx.currency) = 'KRW' AND upper(refund_tx.currency) = 'KRW'
""",
    "vw_metric_transactions": """
SELECT transactions.id AS id, transactions.date AS date, transactions.time AS time, to_char(transactions.date, 'YYYY-MM') AS period, coalesce(transactions.type_user, transactions.type) AS type, transactions.amount AS amount, transactions.currency AS currency, coalesce(transactions.category_major_user, transactions.category_major) AS effective_category_major, coalesce(transactions.category_minor_user, transactions.category_minor) AS effective_category_minor, transactions.merchant AS merchant, transactions.description AS description, transactions.payment_method AS payment_method, loan_transaction_links.loan_account_id AS loan_account_id, installment_transaction_links.installment_plan_id AS installment_plan_id, installment_transaction_links.installment_number AS installment_number, coalesce(received_refunds.total, 0) AS settlement_refund_total, coalesce(allocated_refunds.total, 0) AS settlement_allocated_total, CASE WHEN (coalesce(transactions.type_user, transactions.type) = '지출' AND transactions.amount < 0) THEN transactions.amount + coalesce(received_refunds.total, 0) WHEN (coalesce(transactions.type_user, transactions.type) = '지출' AND transactions.amount > 0) THEN transactions.amount - coalesce(allocated_refunds.total, 0) ELSE transactions.amount END AS purchase_net_amount 
FROM transactions LEFT OUTER JOIN loan_transaction_links ON loan_transaction_links.transaction_id = transactions.id LEFT OUTER JOIN installment_transaction_links ON installment_transaction_links.transaction_id = transactions.id LEFT OUTER JOIN (SELECT vw_metric_refund_allocations.original_transaction_id AS transaction_id, sum(vw_metric_refund_allocations.matched_amount) AS total 
FROM vw_metric_refund_allocations GROUP BY vw_metric_refund_allocations.original_transaction_id) AS received_refunds ON transactions.id = received_refunds.transaction_id LEFT OUTER JOIN (SELECT vw_metric_refund_allocations.refund_transaction_id AS transaction_id, sum(vw_metric_refund_allocations.matched_amount) AS total 
FROM vw_metric_refund_allocations GROUP BY vw_metric_refund_allocations.refund_transaction_id) AS allocated_refunds ON transactions.id = allocated_refunds.transaction_id 
WHERE transactions.is_deleted = false AND transactions.merged_into_id IS NULL AND transactions.superseded_by_transaction_id IS NULL AND (transactions.source_lifecycle_status IS NULL OR transactions.source_lifecycle_status != 'superseded')
""",
    "vw_transactions_effective": """
WITH latest_loans AS (
    SELECT
        l.lender,
        l.product_name,
        l.start_date AS loan_start_date,
        l.maturity_date AS loan_maturity_date
    FROM loans l
    JOIN (
        SELECT lender, product_name, MAX(snapshot_date) AS latest_snapshot_date
        FROM loans
        GROUP BY lender, product_name
    ) latest
      ON latest.lender = l.lender
     AND latest.product_name = l.product_name
     AND latest.latest_snapshot_date = l.snapshot_date
)
SELECT
    t.id,
    t.date,
    t.time,
    COALESCE(t.type_user, t.type) AS type,
    t.category_major,
    t.category_minor,
    t.category_major_user,
    t.category_minor_user,
    COALESCE(t.category_major_user, t.category_major) AS effective_category_major,
    COALESCE(t.category_minor_user, t.category_minor) AS effective_category_minor,
    t.description,
    t.merchant,
    t.amount,
    t.currency,
    t.payment_method,
    t.memo,
    ltl.loan_account_id,
    la.lender AS loan_lender,
    la.product_name AS loan_product_name,
    COALESCE(la.display_name_user, la.lender || ' ' || la.product_name) AS loan_display_name,
    la.loan_kind AS loan_kind,
    ll.loan_start_date AS loan_start_date,
    ll.loan_maturity_date AS loan_maturity_date,
    ltl.repayment_type AS loan_repayment_type,
    ltl.memo AS loan_link_memo,
    t.is_deleted,
    t.merged_into_id,
    t.source,
    t.created_at,
    t.updated_at,
    t.type AS type_original,
    t.type_user
FROM transactions t
LEFT JOIN loan_transaction_links ltl ON ltl.transaction_id = t.id
LEFT JOIN loan_accounts la ON la.id = ltl.loan_account_id
LEFT JOIN latest_loans ll
  ON ll.lender = la.lender
 AND ll.product_name = la.product_name
WHERE t.is_deleted = FALSE
  AND t.merged_into_id IS NULL
""",
}

# PostgreSQL cannot drop a view's columns in place, so the downgrade recreates
# vw_transactions_effective together with the views that read it.
EFFECTIVE_DEPENDENTS = {
    "vw_loan_repayment_monthly": """
SELECT
    l.period AS period,
    l.loan_account_id,
    t.loan_display_name,
    t.loan_lender,
    t.loan_product_name,
    t.loan_kind,
    t.loan_maturity_date,
    t.loan_repayment_type,
    COALESCE(SUM(-l.amount), 0)::integer AS repayment_total,
    COUNT(DISTINCT l.transaction_id)::integer AS transaction_count
FROM vw_metric_flow_lines l
LEFT JOIN vw_transactions_effective t ON t.id = l.attributed_transaction_id
WHERE l.type = '지출'
  AND l.loan_account_id IS NOT NULL
GROUP BY l.period, l.loan_account_id, t.loan_display_name, t.loan_lender, t.loan_product_name, t.loan_kind, t.loan_maturity_date, t.loan_repayment_type
""",
    "vw_unclassified_work_queue": """
SELECT t.id AS transaction_id, t.date, t.type, t.merchant, t.effective_category_major, t.effective_category_minor, t.amount, ABS(t.amount)::integer AS amount_abs,
 (n.adjustability = 'undecided') AS needs_adjustability,
 COALESCE((t.effective_category_major = '금융' OR COALESCE(t.effective_category_minor, '') ILIKE '%대출%' OR COALESCE(t.effective_category_minor, '') ILIKE '%상환%' OR t.description ILIKE '%대출%' OR t.description ILIKE '%상환%' OR t.merchant ILIKE '%대출%' OR t.merchant ILIKE '%상환%'), FALSE) AS needs_loan_link_review,
 counts.merchant_expense_count
FROM vw_transactions_effective t JOIN vw_transaction_nature n ON n.transaction_id=t.id
JOIN (SELECT t.merchant, COUNT(*)::integer AS merchant_expense_count FROM vw_transactions_effective t JOIN vw_transaction_nature n ON n.transaction_id=t.id WHERE t.type='지출' AND t.loan_account_id IS NULL AND n.installment_plan_id IS NULL GROUP BY t.merchant) counts ON counts.merchant=t.merchant
WHERE t.type='지출' AND t.loan_account_id IS NULL AND n.installment_plan_id IS NULL AND (n.adjustability='undecided' OR COALESCE((t.effective_category_major = '금융' OR COALESCE(t.effective_category_minor, '') ILIKE '%대출%' OR COALESCE(t.effective_category_minor, '') ILIKE '%상환%' OR t.description ILIKE '%대출%' OR t.description ILIKE '%상환%' OR t.merchant ILIKE '%대출%' OR t.merchant ILIKE '%상환%'), FALSE))
""",
}


def upgrade() -> None:
    op.add_column("transactions", sa.Column("type_user", sa.String(10), nullable=True))
    for name, sql in AFTER.items():
        op.execute(f"CREATE OR REPLACE VIEW {name} AS {sql}")


def downgrade() -> None:
    # 0054 cannot store a corrected type. Never drop one silently.
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM transactions WHERE type_user IS NOT NULL) THEN
                RAISE EXCEPTION 'Restore corrected transaction types before downgrading to 0054';
            END IF;
        END $$;
        """
    )
    for name in reversed(EFFECTIVE_DEPENDENTS):
        op.execute(f"DROP VIEW {name}")
    op.execute("DROP VIEW vw_transactions_effective")
    for name, sql in (BEFORE | EFFECTIVE_DEPENDENTS).items():
        op.execute(f"CREATE OR REPLACE VIEW {name} AS {sql}")
    op.drop_column("transactions", "type_user")
