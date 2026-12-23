"""Period cells and sections of recorded commitments (T086).

Pure date arithmetic over what is recorded: how many monthly cells (loan
months, installment occurrences, or counted payments) a commitment spans and
what the ledger shows for each. It never says a payment was missed: a past
cell without a linked transaction is ``not_linked``, and a month before the
imported records is ``before_records``.
"""

from collections import Counter
from collections.abc import Collection
from dataclasses import dataclass
from datetime import date

from app.schemas.metrics import MetricAsOf
from app.schemas.read_surface import (
    SCHEDULE_BASIS_LABELS,
    SCHEDULE_UNAVAILABLE_LABELS,
    CommitmentSchedule,
    CommitmentScheduleSlot,
    CommitmentSection,
)
from app.services.loan_mapping_service import first_installment_periods

# A cell is one month; 50 years covers every real loan and bounds the payload.
MAX_SLOTS = 600


def month_index(period: str) -> int:
    return int(period[:4]) * 12 + int(period[5:7]) - 1


def month_period(index: int) -> str:
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _period(value: date) -> str:
    return value.strftime("%Y-%m")


@dataclass(frozen=True)
class RecordWindow:
    """Months the imported ledger can speak about."""

    first_date: date | None
    as_of: date | None
    last_closed_period: str | None
    periods_with_transactions: frozenset[str]

    @classmethod
    def build(cls, as_of: MetricAsOf, periods: Collection[str]) -> "RecordWindow":
        return cls(
            first_date=as_of.first_transaction_date,
            as_of=as_of.transaction_as_of,
            last_closed_period=as_of.last_closed_period,
            periods_with_transactions=frozenset(periods),
        )

    def unlinked_state(self, period: str) -> str:
        """State of a month that has no linked transaction."""
        if self.as_of is None or self.first_date is None:
            return "undetermined"
        if period > _period(self.as_of):
            return "remaining"
        if period < _period(self.first_date):
            return "before_records"
        if self.last_closed_period is None or period > self.last_closed_period:
            return "undetermined"  # the month is still being recorded
        if period not in self.periods_with_transactions:
            return "undetermined"  # no rows at all: a gap, not evidence
        if period == _period(self.first_date) and self.first_date.day != 1:
            return "undetermined"  # records start partway through the month
        return "not_linked"


def _schedule(
    basis: str,
    slots: list[tuple[int, str | None, str]],
    *,
    remaining: int,
    basis_detail: str | None = None,
) -> CommitmentSchedule:
    counts = Counter(state for _, _, state in slots)
    return CommitmentSchedule(
        basis=basis,  # type: ignore[arg-type]
        basis_label=SCHEDULE_BASIS_LABELS[basis]
        + (f" {basis_detail}" if basis_detail else ""),
        first_period=slots[0][1],
        last_period=slots[-1][1],
        total_count=len(slots),
        elapsed_count=len(slots) - remaining,
        remaining_count=remaining,
        counts_by_state={
            state: counts.get(state, 0)
            for state in (
                "linked",
                "before_records",
                "not_linked",
                "undetermined",
                "remaining",
            )
        },
        slots=[
            CommitmentScheduleSlot(number=number, period=period, state=state)  # type: ignore[arg-type]
            for number, period, state in slots
        ],
    )


def unavailable(reason: str) -> CommitmentSchedule:
    return CommitmentSchedule(
        basis="none",
        basis_label=SCHEDULE_UNAVAILABLE_LABELS[reason],
        unavailable_reason=reason,  # type: ignore[arg-type]
    )


def _monthly_slots(
    first: str, last: str, observed: Collection[str], records: RecordWindow
) -> list[tuple[int, str | None, str]]:
    start, end = month_index(first), month_index(last)
    return [
        (
            number,
            period,
            "linked" if period in observed else records.unlinked_state(period),
        )
        for number, period in enumerate(
            (month_period(index) for index in range(start, end + 1)), start=1
        )
    ]


def _months_remaining(
    slots: list[tuple[int, str | None, str]], records: RecordWindow
) -> int:
    """Months after the as-of month, plus that month while nothing is linked."""
    if records.as_of is None:
        return len(slots)
    current = _period(records.as_of)
    closed = records.last_closed_period or ""
    return sum(
        1
        for _, period, state in slots
        if period is not None
        and (
            period > current
            or (period == current and current > closed and state != "linked")
        )
    )


def loan_schedule(
    *,
    start: date | None,
    maturity: date | None,
    loan_kind: str | None,
    observed_amounts: dict[str, int],
    records: RecordWindow,
) -> CommitmentSchedule:
    if loan_kind == "overdraft":
        return unavailable("revolving_loan")
    if start is None or maturity is None:
        return unavailable("loan_dates_not_recorded")
    # T085: the first instalment falls in the start month or the month after;
    # the first one with a positive repayment is it. Without an observation
    # (older than the records, or not linked) the month after is assumed.
    candidates = sorted(first_installment_periods(start))
    paid = [period for period in candidates if observed_amounts.get(period, 0) > 0]
    first = paid[0] if paid else candidates[-1]
    last = _period(maturity)
    if last < first or month_index(last) - month_index(first) >= MAX_SLOTS:
        return unavailable("loan_dates_not_usable")
    slots = _monthly_slots(first, last, set(observed_amounts), records)
    return _schedule(
        "loan_term",
        slots,
        remaining=_months_remaining(slots, records),
        basis_detail=(
            None if paid else "첫 상환 기록이 없어 시작한 다음 달을 첫 칸으로 둔다."
        ),
    )


def installment_schedule(
    *,
    due_dates: list[date],
    linked_numbers: Collection[int],
    records: RecordWindow,
) -> CommitmentSchedule:
    if not due_dates or len(due_dates) > MAX_SLOTS:
        return unavailable("count_not_recorded")
    slots: list[tuple[int, str | None, str]] = []
    remaining = 0
    for number, due in enumerate(due_dates, start=1):
        after = records.as_of is None or due > records.as_of
        remaining += after
        if number in linked_numbers:
            state = "linked"
        elif after:
            state = "remaining"
        else:
            state = records.unlinked_state(_period(due))
        slots.append((number, _period(due), state))
    return _schedule("installment_plan", slots, remaining=remaining)


def recurring_schedule(
    *,
    cycle: str | None,
    start: date | None,
    end: date | None,
    total_count: int | None,
    payment_count: int,
    observed_periods: Collection[str],
    records: RecordWindow,
) -> CommitmentSchedule | None:
    """``None`` for a commitment without a recorded end (open ended)."""
    if cycle == "n_times":
        if not total_count or total_count > MAX_SLOTS:
            return unavailable("count_not_recorded")
        recorded = min(payment_count, total_count)
        # The interval between payments is not recorded, so an unlinked cell
        # is only "not recorded yet", never a missing month.
        return _schedule(
            "recorded_count",
            [
                (number, None, "linked" if number <= recorded else "remaining")
                for number in range(1, total_count + 1)
            ],
            remaining=total_count - recorded,
        )
    if end is None:
        return None
    if start is None:
        return unavailable("start_not_recorded")
    if cycle is None:
        return unavailable("cycle_not_recorded")
    first, last = _period(start), _period(end)
    if last < first or month_index(last) - month_index(first) >= MAX_SLOTS:
        return unavailable("count_not_recorded")
    slots = _monthly_slots(first, last, observed_periods, records)
    if cycle == "yearly":
        slots = [
            (number, period, state)
            for number, (_, period, state) in enumerate(slots[::12], start=1)
        ]
    return _schedule(
        "recurring_dates", slots, remaining=_months_remaining(slots, records)
    )


def section_is_fixed(cycle: str | None, end: date | None) -> bool:
    return cycle == "n_times" or end is not None


def section_of(kind: str, cycle: str | None, end: date | None) -> CommitmentSection:
    if kind == "loan":
        return "loan"
    if kind == "installment" or section_is_fixed(cycle, end):
        return "fixed_term"
    return "open_ended"
