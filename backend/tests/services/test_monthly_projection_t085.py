"""T085: month-end projection gaps found on a real month (synthetic values).

- A loan whose monthly payment is unknown no longer stops the whole
  projection once this month's repayment is seen.
- An equal principal-and-interest loan gets its payment from its terms, and
  the short first instalment is neither the estimate nor a remainder.
- Tiny deposits never become salary candidates.
- Left-out pieces carry a rough size and direction.
- The month-end value is also given without one-off spending.
"""

from datetime import date
from decimal import Decimal

import pytest

from app.models import Loan, LoanAccount, LoanTransactionLink
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.schemas.loan_mapping import LoanAccountCandidateResponse
from app.services.loan_mapping_service import (
    _load_linked_repayment_observations,
    annuity_monthly_payment,
    loan_repayment_estimate_values,
)
from tests.services.test_monthly_projection_service import (
    REFERENCE,
    classify,
    project,
    seed_history,
    tx,
)

LENDER = "Example Term Bank"
PRODUCT = "Example Term Loan"


def _annuity_float(principal: float, rate_pct: float, months: int) -> float:
    r = rate_pct / 1200
    return principal * r / (1 - (1 + r) ** -months)


async def _loan(
    db,
    *,
    repayments,
    monthly=None,
    source=None,
    kind="equal_principal_interest",
    start=None,
    maturity=None,
):
    account = LoanAccount(lender=LENDER, product_name=PRODUCT, loan_kind=kind)
    rows = [
        tx(on, amount, merchant=LENDER, category="금융", type="지출")
        for on, amount in repayments
    ]
    db.add_all(
        [
            account,
            *rows,
            Loan(
                snapshot_date=REFERENCE,
                lender=LENDER,
                product_name=PRODUCT,
                principal=Decimal(1_200_000),
                balance=Decimal(1_000_000),
                interest_rate=Decimal("6.00"),
                monthly_payment=monthly,
                monthly_payment_source=source,
                start_date=start,
                maturity_date=maturity,
            ),
        ]
    )
    await db.flush()
    for row in rows:
        db.add(LoanTransactionLink(transaction_id=row.id, loan_account_id=account.id))
    await db.commit()
    return account


def _loan_component(result):
    return next(item for item in result.expense_components if item.kind == "loan")


async def test_unknown_monthly_loan_repaid_this_month_keeps_the_projection(
    db_session,
):
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[(date(2031, 6, 10), -1_000), (date(2031, 7, 10), -1_000)],
    )
    result = await project(db_session, reference_date=REFERENCE)
    loan = _loan_component(result)
    source = loan.sources[0]
    assert source.expected_remaining == 0
    assert source.expected_monthly_amount is None
    assert any("상환이 관측되어" in item for item in source.warnings)
    assert loan.expected_remaining == 0
    assert "월상환액을 확인할 수 없는 대출이 있음" not in result.missing_reasons
    assert result.projected_month_end_net is not None
    assert result.projected_month_end_net == result.net_after_known_remaining_expense


async def test_unknown_monthly_loan_not_yet_repaid_is_sized_in_left_out(db_session):
    await seed_history(db_session)
    account = await _loan(db_session, repayments=[(date(2031, 6, 10), -1_000)])
    result = await project(db_session, reference_date=REFERENCE)
    assert result.projected_month_end_net is None
    assert result.completeness is not None
    [item] = [x for x in result.completeness.left_out if x.component == "loan"]
    assert item.key == str(account.id)
    assert item.approx_amount == 1_000
    assert "2031-06" in (item.approx_amount_basis or "")
    assert item.net_effect == "lowers_net"
    assert item.net_effect_label


async def test_terms_payment_and_first_instalment_leave_no_phantom_remainder(
    db_session,
):
    """Formula monthly 1,000 vs. a short first instalment of 800 → remaining 0."""
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[(date(2031, 7, 10), -800)],
        monthly=Decimal(1_000),
        source="calculated_from_loan_terms",
        start=date(2031, 6, 25),
        maturity=date(2036, 6, 25),
    )
    result = await project(db_session, reference_date=REFERENCE)
    source = _loan_component(result).sources[0]
    assert source.expected_monthly_amount == 1_000
    assert source.expected_remaining == 0
    assert "원리금균등 약정 조건으로 계산" in source.basis
    assert source.end_date == date(2036, 6, 25)
    assert result.projected_month_end_net is not None


async def test_manual_monthly_first_instalment_is_not_a_remainder(db_session):
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[(date(2031, 7, 10), -800)],
        monthly=Decimal(1_000),
        source="manual",
        start=date(2031, 6, 25),
        maturity=date(2036, 6, 25),
    )
    result = await project(db_session, reference_date=REFERENCE)
    assert _loan_component(result).sources[0].expected_remaining == 0


async def test_regular_month_shortfall_still_counts_as_remaining(db_session):
    """Outside the first instalment an observed-estimate shortfall stays."""
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[
            (date(2031, 5, 10), -1_000),
            (date(2031, 6, 10), -1_000),
            (date(2031, 7, 10), -400),
        ],
        monthly=Decimal(1_000),
        source="estimated_from_linked_transactions",
        start=date(2029, 1, 5),
        maturity=date(2034, 1, 5),
    )
    result = await project(db_session, reference_date=REFERENCE)
    assert _loan_component(result).sources[0].expected_remaining == 600


async def test_tiny_salary_category_deposit_is_not_a_salary_candidate(db_session):
    await seed_history(db_session)
    db_session.add(tx(date(2031, 5, 8), 1, merchant="Example Verification"))
    await db_session.commit()
    result = await project(db_session, reference_date=REFERENCE)
    assert [source.merchant for source in result.income_sources] == ["Example Payer"]
    assert "확인이 필요한 급여 출처가 있음; 출처별 상태와 제외 사유 참고" not in (
        result.missing_reasons
    )


async def test_uncertain_income_left_out_carries_size_and_direction(db_session):
    await seed_history(db_session, salary=False)
    for month in (2, 4, 6):
        db_session.add(tx(date(2031, month, 28), 100_000))
    await db_session.commit()
    result = await project(db_session, reference_date=REFERENCE)
    assert result.completeness is not None
    [item] = result.completeness.left_out
    assert item.component == "income_source"
    assert item.approx_amount == 100_000
    assert item.net_effect == "raises_net"


async def test_month_end_without_one_off_spending(db_session):
    await seed_history(db_session)
    event = OneOffEvent(name="Example One-off")
    purchase = tx(
        date(2031, 7, 18),
        -50_000,
        merchant="Example Store",
        category="쇼핑",
        cost_kind="variable",
    )
    db_session.add_all([event, purchase])
    await db_session.flush()
    db_session.add(OneOffEventMember(transaction_id=purchase.id, event_id=event.id))
    await db_session.commit()
    result = await project(db_session, reference_date=REFERENCE)
    assert result.observed_one_off_net_expense == 50_000
    assert result.projected_month_end_net is not None
    assert (
        result.projected_month_end_net_excluding_one_off
        == result.projected_month_end_net + 50_000
    )
    assert (
        result.net_after_known_remaining_expense_excluding_one_off
        == result.net_after_known_remaining_expense + 50_000
    )


def test_annuity_matches_the_closed_form():
    value = annuity_monthly_payment(
        Decimal(12_000_000), Decimal("6.00"), date(2030, 1, 10), date(2035, 1, 10)
    )
    assert value is not None
    assert float(value) == pytest.approx(_annuity_float(12_000_000, 6, 60), abs=0.01)
    # A due date a few days before the start-day anniversary is still 60 months.
    near = annuity_monthly_payment(
        Decimal(12_000_000), Decimal("6.00"), date(2030, 1, 25), date(2035, 1, 15)
    )
    assert near == value
    assert annuity_monthly_payment(None, 6, date(2030, 1, 1), date(2035, 1, 1)) is None
    assert annuity_monthly_payment(1_000, 0, date(2030, 1, 1), date(2031, 1, 1)) == (
        Decimal("83.33")
    )


def _observations(pairs, first=None):
    return {
        "monthly_totals": [Decimal(amount) for _, amount in pairs],
        "monthly_types": [{"mixed"} for _ in pairs],
        "observation_months": [period for period, _ in pairs],
        "first_installment_period": first,
    }


TERMS = {
    "principal": Decimal(12_000_000),
    "interest_rate": Decimal("6.00"),
    "start_date": date(2030, 1, 25),
    "maturity_date": date(2035, 1, 15),
    "balance": Decimal(10_000_000),
    "snapshot_date": date(2030, 6, 30),
}
EMPTY = {
    "monthly_payment": None,
    "repayment_method": None,
    "monthly_payment_source": None,
    "repayment_method_source": None,
}


def test_estimate_uses_terms_when_observations_are_short():
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations([]),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment_source"] == "calculated_from_loan_terms"
    assert float(values["monthly_payment"]) == pytest.approx(
        _annuity_float(12_000_000, 6, 60), abs=0.01
    )


def test_first_instalment_is_left_out_of_the_observed_estimate():
    # First instalment (start month + 1) is short; with it the median of two
    # observations would be pulled down. Without it one observation is not
    # enough, so the terms value stays.
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations([("2030-02", 180_000), ("2030-03", 232_000)], first="2030-02"),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment_source"] == "calculated_from_loan_terms"
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations(
            [("2030-02", 180_000), ("2030-03", 232_000), ("2030-04", 232_100)],
            first="2030-02",
        ),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment_source"] == "estimated_from_linked_transactions"
    assert values["monthly_payment"] == Decimal("232050.00")


def test_terms_never_override_a_person_or_other_loan_kinds():
    manual = loan_repayment_estimate_values(
        {**EMPTY, **TERMS, "monthly_payment": None, "monthly_payment_source": "manual"},
        _observations([]),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert manual["monthly_payment"] is None
    assert manual["monthly_payment_source"] == "manual"
    other = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations([]),
        min_observations=2,
        loan_kind="other",
    )
    assert other["monthly_payment"] is None
    # A stored terms value is cleared when the terms no longer allow it.
    cleared = loan_repayment_estimate_values(
        {
            **EMPTY,
            "monthly_payment": Decimal(1),
            "monthly_payment_source": "calculated_from_loan_terms",
        },
        _observations([]),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert cleared["monthly_payment"] is None
    assert cleared["monthly_payment_source"] is None


def test_loan_accounts_serve_the_same_date_names_as_loan_summary():
    item = LoanAccountCandidateResponse(
        loan_account_id=1,
        lender=LENDER,
        product_name=PRODUCT,
        display_name=PRODUCT,
        loan_start_date=date(2030, 1, 25),
        loan_maturity_date=date(2035, 1, 15),
        latest_snapshot_date=None,
        latest_balance=None,
        latest_interest_rate=None,
    ).model_dump(mode="json")
    assert item["maturity_date"] == "2035-01-15"
    assert item["start_date"] == "2030-01-25"


def test_a_moved_window_keeps_the_second_payment():
    """The first instalment fell before the window: nothing in it is dropped."""
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations([("2030-02", 232_000), ("2030-03", 232_100)], first="2030-01"),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment_source"] == "estimated_from_linked_transactions"
    assert values["monthly_payment"] == Decimal("232050.00")


def test_first_instalment_does_not_change_the_repayment_method():
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        _observations([("2030-02", 180_000)], first="2030-02"),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["repayment_method"] == "principal_interest"


@pytest.mark.parametrize(
    "change",
    [
        {"balance": Decimal(0)},
        {"balance": None},
        {"maturity_date": date(2030, 6, 30)},
    ],
)
def test_paid_off_or_matured_loans_get_no_terms_value(change):
    values = loan_repayment_estimate_values(
        {
            **EMPTY,
            **TERMS,
            **change,
            "monthly_payment": Decimal(1),
            "monthly_payment_source": "calculated_from_loan_terms",
        },
        _observations([]),
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment"] is None
    assert values["monthly_payment_source"] is None


async def _observed(db, *, lookback):
    await classify(db)
    return await _load_linked_repayment_observations(
        db,
        lender=LENDER,
        product_name=PRODUCT,
        reference_date=REFERENCE,
        lookback_months=lookback,
        start_date=date(2031, 4, 25),
    )


async def test_first_instalment_is_found_over_the_whole_history(db_session):
    """Start-month first payment; a May–June window keeps May (second payment)."""
    await _loan(
        db_session,
        repayments=[
            (date(2031, 4, 28), -800),
            (date(2031, 5, 10), -1_000),
            (date(2031, 6, 10), -1_000),
        ],
    )
    observed = await _observed(db_session, lookback=3)
    assert observed["observation_months"] == ["2031-05", "2031-06"]
    assert observed["first_installment_period"] == "2031-04"
    values = loan_repayment_estimate_values(
        {**EMPTY, **TERMS},
        observed,
        min_observations=2,
        loan_kind="equal_principal_interest",
    )
    assert values["monthly_payment"] == Decimal("1000.00")
    assert values["monthly_payment_source"] == "estimated_from_linked_transactions"


async def test_a_cancelled_repayment_is_not_the_first_instalment(db_session):
    await _loan(
        db_session,
        repayments=[
            (date(2031, 4, 28), -800),
            (date(2031, 4, 29), 800),
            (date(2031, 5, 10), -900),
            (date(2031, 6, 10), -1_000),
        ],
    )
    observed = await _observed(db_session, lookback=4)
    assert observed["first_installment_period"] == "2031-05"


async def test_projection_first_instalment_skips_a_cancelled_month(db_session):
    """June repayment cancelled in full; July is still the first instalment."""
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[
            (date(2031, 6, 26), -800),
            (date(2031, 6, 27), 800),
            (date(2031, 7, 10), -300),
        ],
        monthly=Decimal(1_000),
        source="manual",
        start=date(2031, 6, 25),
        maturity=date(2036, 6, 25),
    )
    result = await project(db_session, reference_date=REFERENCE)
    assert _loan_component(result).sources[0].expected_remaining == 0


async def test_withheld_loan_component_stays_in_left_out(db_session):
    """Every loan has a value, but an unlinked loan payment may duplicate one."""
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[(date(2031, 7, 10), -1_000)],
        monthly=Decimal(1_000),
        source="manual",
        start=date(2029, 1, 5),
        maturity=date(2034, 1, 5),
    )
    db_session.add(
        tx(date(2031, 7, 12), -500, merchant="Example Other Lender", category="대출")
    )
    await db_session.commit()
    result = await project(db_session, reference_date=REFERENCE)
    loan = _loan_component(result)
    assert loan.expected_remaining is None
    assert result.completeness is not None
    rows = [x for x in result.completeness.left_out if x.component == "loan"]
    assert [(x.key, x.reason_code, x.approx_amount) for x in rows] == [
        ("loan", "component_not_estimated", None)
    ]
    assert "중복 여부" in rows[0].reason


@pytest.mark.parametrize(("paid", "remaining"), [(950, 0), (900, 0), (500, 500)])
async def test_terms_payment_forgives_only_a_small_difference(
    db_session, paid, remaining
):
    """Regular month, terms-calculated 1,000: within 10% is paid, more is left."""
    await seed_history(db_session)
    await _loan(
        db_session,
        repayments=[(date(2031, 6, 10), -1_000), (date(2031, 7, 10), -paid)],
        monthly=Decimal(1_000),
        source="calculated_from_loan_terms",
        start=date(2029, 1, 5),
        maturity=date(2034, 1, 5),
    )
    result = await project(db_session, reference_date=REFERENCE)
    source = _loan_component(result).sources[0]
    assert source.expected_remaining == remaining
    assert result.projected_month_end_net is not None
