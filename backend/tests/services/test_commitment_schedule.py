"""Period cells of recorded commitments (T086)."""

from datetime import date

import pytest

from app.services.commitment_schedule import (
    RecordWindow,
    installment_schedule,
    loan_schedule,
    month_index,
    month_period,
    recurring_schedule,
    section_of,
)
from app.services.installment_service import _add_months as add_months


def _range(first: str, last: str) -> list[str]:
    return [month_period(i) for i in range(month_index(first), month_index(last) + 1)]


def _records(
    *,
    first: date = date(2025, 1, 1),
    as_of: date = date(2026, 8, 14),
    last_closed: str | None = "2026-07",
    missing: tuple[str, ...] = (),
) -> RecordWindow:
    periods = _range(first.strftime("%Y-%m"), as_of.strftime("%Y-%m"))
    return RecordWindow(
        first_date=first,
        as_of=as_of,
        last_closed_period=last_closed,
        periods_with_transactions=frozenset(set(periods) - set(missing)),
    )


def _states(schedule) -> dict[str, str]:
    return {slot.period: slot.state for slot in schedule.slots}


@pytest.mark.parametrize("months", [36, 240, 360])
def test_loan_cells_cover_the_whole_term(months: int):
    start = date(2024, 5, 20)
    schedule = loan_schedule(
        start=start,
        maturity=add_months(start, months),
        loan_kind="mortgage",
        observed_amounts=dict.fromkeys(_range("2025-01", "2026-08"), 100),
        records=_records(),
    )
    assert schedule.basis == "loan_term"
    assert schedule.total_count == len(schedule.slots) == months
    assert schedule.first_period == "2024-06"  # no record of the first instalment
    assert "첫 상환 기록이 없어" in schedule.basis_label
    states = _states(schedule)
    assert states["2024-12"] == "before_records"
    assert states["2025-01"] == states["2026-08"] == "linked"
    assert states["2026-09"] == "remaining"
    # 2024-06 .. 2026-08 have passed (the as-of month already has a repayment).
    assert schedule.elapsed_count == 27
    assert schedule.remaining_count == months - 27
    assert sum(schedule.counts_by_state.values()) == months
    assert schedule.counts_by_state["before_records"] == 7


def test_loan_first_cell_follows_the_first_recorded_repayment():
    kwargs = {
        "start": date(2025, 3, 3),
        "maturity": date(2028, 3, 3),
        "loan_kind": "credit",
        "records": _records(),
    }
    same_month = loan_schedule(observed_amounts={"2025-03": 100}, **kwargs)
    next_month = loan_schedule(observed_amounts={"2025-04": 100}, **kwargs)
    refund_only = loan_schedule(
        observed_amounts={"2025-03": 0, "2025-04": 100}, **kwargs
    )
    assert (same_month.first_period, same_month.total_count) == ("2025-03", 37)
    assert (next_month.first_period, next_month.total_count) == ("2025-04", 36)
    assert refund_only.first_period == "2025-04"


def test_month_without_link_is_only_called_not_linked_when_records_show_it():
    schedule = loan_schedule(
        start=date(2024, 10, 1),
        maturity=date(2027, 1, 1),
        loan_kind=None,
        observed_amounts={},
        records=_records(first=date(2025, 1, 9), missing=("2025-09",)),
    )
    states = _states(schedule)
    assert states["2024-12"] == "before_records"
    assert states["2025-01"] == "undetermined"  # records start on the 9th
    assert states["2025-02"] == "not_linked"
    assert states["2025-09"] == "undetermined"  # a gap in the import
    assert states["2026-07"] == "not_linked"
    assert states["2026-08"] == "undetermined"  # still in progress
    assert states["2026-09"] == "remaining"
    # The month in progress still counts as left until a repayment is linked.
    assert schedule.remaining_count == 1 + schedule.counts_by_state["remaining"]


@pytest.mark.parametrize(
    ("start", "maturity", "kind", "reason"),
    [
        (date(2024, 1, 1), date(2025, 1, 1), "overdraft", "revolving_loan"),
        (None, date(2025, 1, 1), "credit", "loan_dates_not_recorded"),
        (date(2024, 1, 1), None, "credit", "loan_dates_not_recorded"),
        (date(2024, 1, 1), date(2023, 1, 1), "credit", "loan_dates_not_usable"),
        (date(2000, 1, 1), date(2090, 1, 1), "credit", "loan_dates_not_usable"),
    ],
)
def test_loans_without_a_usable_term_have_a_reason_and_no_cells(
    start, maturity, kind, reason
):
    schedule = loan_schedule(
        start=start,
        maturity=maturity,
        loan_kind=kind,
        observed_amounts={},
        records=_records(),
    )
    assert schedule.basis == "none"
    assert schedule.unavailable_reason == reason
    assert schedule.basis_label
    assert schedule.slots == [] and schedule.total_count is None


def test_installment_cells_follow_the_plan_and_the_linked_numbers():
    first = date(2024, 9, 25)
    schedule = installment_schedule(
        due_dates=[add_months(first, number) for number in range(120)],
        linked_numbers={5, 6, 8, 25},
        records=_records(),
    )
    by_number = {slot.number: slot for slot in schedule.slots}
    assert schedule.total_count == 120
    assert by_number[4].state == "before_records"
    assert by_number[5].state == "linked"
    assert by_number[7].state == "not_linked"
    # Due 2026-08-25, after the 2026-08-14 data date.
    assert by_number[24].state == "remaining"
    assert by_number[25].state == "linked"  # paid ahead of its month
    assert schedule.remaining_count == 97
    assert schedule.elapsed_count == 23


def test_count_only_commitments_never_get_a_missing_cell():
    schedule = recurring_schedule(
        cycle="n_times",
        start=None,
        end=None,
        total_count=10,
        payment_count=4,
        observed_periods=set(),
        records=_records(),
    )
    assert schedule is not None
    assert schedule.basis == "recorded_count"
    assert [slot.state for slot in schedule.slots] == ["linked"] * 4 + ["remaining"] * 6
    assert {slot.period for slot in schedule.slots} == {None}
    assert schedule.remaining_count == 6


def test_dated_recurring_commitments():
    def build(**overrides):
        values = {
            "cycle": "monthly",
            "start": date(2026, 1, 1),
            "end": date(2026, 12, 31),
            "total_count": None,
            "payment_count": 0,
            "observed_periods": {"2026-01", "2026-03"},
            "records": _records(),
        }
        return recurring_schedule(**{**values, **overrides})

    monthly = build()
    assert monthly.total_count == 12
    assert _states(monthly)["2026-02"] == "not_linked"
    assert monthly.remaining_count == 5  # 2026-08 (in progress) .. 2026-12
    yearly = build(cycle="yearly", start=date(2024, 3, 1), end=date(2027, 3, 1))
    assert [slot.period for slot in yearly.slots] == [
        "2024-03",
        "2025-03",
        "2026-03",
        "2027-03",
    ]
    assert build(end=None) is None
    assert build(start=None).unavailable_reason == "start_not_recorded"
    assert build(cycle=None).unavailable_reason == "cycle_not_recorded"
    assert (
        build(cycle="n_times", total_count=None).unavailable_reason
        == "count_not_recorded"
    )


@pytest.mark.parametrize(
    ("kind", "cycle", "end", "expected"),
    [
        ("loan", None, None, "loan"),
        ("loan", None, date(2030, 1, 1), "loan"),
        ("installment", None, date(2030, 1, 1), "fixed_term"),
        ("installment", None, None, "fixed_term"),
        ("recurring", "monthly", None, "open_ended"),
        ("recurring", None, None, "open_ended"),
        ("recurring", "monthly", date(2030, 1, 1), "fixed_term"),
        ("recurring", "n_times", None, "fixed_term"),
    ],
)
def test_section(kind, cycle, end, expected):
    assert section_of(kind, cycle, end) == expected


def test_empty_ledger_leaves_everything_remaining():
    empty = RecordWindow(None, None, None, frozenset())
    schedule = installment_schedule(
        due_dates=[date(2026, 1, 1)], linked_numbers=set(), records=empty
    )
    assert schedule.remaining_count == 1
