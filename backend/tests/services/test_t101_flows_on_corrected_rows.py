"""T101: existing write and candidate flows, rerun on corrected transactions.

Every row these tests insert gets a wrong source type and the right type from a
person. A flow that still reads the source type accepts, rejects or suggests the
wrong rows here. Rows without a correction keep their coverage in the original
modules.
"""

import sys
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import event

from app.models.transaction import Transaction

for folder in ("api", "services"):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / folder))

from test_auto_classification_api import (  # noqa: E402, F401
    test_loan_merchant_rule_crud_and_apply_endpoint,
)
from test_nature_axes_api import (  # noqa: E402, F401
    test_transaction_adjustability_set_and_clear,
)
from test_one_off_events import (  # noqa: E402, F401
    test_member_validation_and_dynamic_status,
    test_refund_attribution_and_direct_membership,
)
from test_recurring_membership_api import (  # noqa: E402, F401
    test_bulk_rejects_all_ineligible_rows_without_writes,
    test_members_match_view_overlap_priority_and_global_exclusion,
    test_single_membership_modes_preserve_other_overrides_and_refresh_reads,
)
from test_recurring_renamed_candidate_api import (  # noqa: E402, F401
    test_candidate_boundaries,
    test_continuation_uses_all_effective_expenses,
)
from test_settlement_match_service import (  # noqa: E402, F401
    test_delete_manual_settlement_match_restores_auto_confirmed_match_after_reject_marker_removed,
)
from test_t065_history_and_discovery import (  # noqa: E402, F401
    test_discovery_rounding_boundaries_dismiss_reupload_restore_and_atomic_create,
    test_history_candidates_have_prefill_and_bulk_confirmation_is_atomic,
)
from test_t073_bulk_transaction_edit import (  # noqa: E402, F401
    test_bulk_adjustability_allocation_and_link_eligibility,
    test_bulk_rejects_every_ineligible_id_and_writes_nothing,
    test_bulk_transfer_set_clear_and_rule_fallback,
)
from test_transfer_purpose_api import (  # noqa: E402, F401
    test_precedence_transaction_over_merchant_over_category,
    test_unmarked_transfers_are_undecided_and_nothing_is_inferred,
)

WRONG_SOURCE = {"지출": "이체", "이체": "지출", "수입": "이체"}


@pytest.fixture(autouse=True)
def corrected_rows() -> Iterator[None]:
    corrected = 0

    def correct(_mapper, _connection, transaction: Transaction) -> None:
        nonlocal corrected
        if transaction.type_user is None:
            transaction.type_user = transaction.type
            transaction.type = WRONG_SOURCE[transaction.type]
            corrected += 1

    event.listen(Transaction, "before_insert", correct)
    try:
        yield
    finally:
        event.remove(Transaction, "before_insert", correct)
    assert corrected
