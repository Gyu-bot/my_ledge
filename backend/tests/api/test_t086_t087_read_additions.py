"""Commitment sections and cells, daily flow, and list summaries (T086·T087)."""

import sys
from datetime import date, time
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services"))

from app.models.nature_axes import RecurringCommitment  # noqa: E402
from app.models.transaction import Transaction  # noqa: E402
from read_surface_ledger import (  # noqa: E402
    GAP_PERIOD,
    LAST_CLOSED_PERIOD,
    LOAN_GAP_PERIOD,
    build_read_surface_ledger,
)

COMMITMENTS = "/api/v1/read/commitments"
DAILY = "/api/v1/read/daily-flow"
MONTHLY = "/api/v1/read/monthly-flow"
TRANSACTIONS = "/api/v1/transactions"


@pytest.fixture
async def ledger(db_session: AsyncSession):
    built = await build_read_surface_ledger(db_session)
    db_session.add_all(
        [
            RecurringCommitment(
                label="membership-with-end",
                match_scope="merchant",
                merchant="service-ending",
                category_major="category-02",
                cycle="monthly",
                start_date=date(2026, 1, 1),
                end_date=date(2026, 12, 31),
                origin="user",
            ),
            RecurringCommitment(
                label="ten-visits",
                match_scope="merchant",
                merchant="service-visits",
                category_major="category-02",
                cycle="n_times",
                total_count=10,
                origin="user",
            ),
            RecurringCommitment(
                label="stopped-long-ago",
                match_scope="merchant",
                merchant="service-stopped",
                category_major="category-02",
                cycle="monthly",
                end_date=date(2025, 6, 30),
                origin="user",
            ),
        ]
    )
    await db_session.commit()
    return built


@pytest.fixture
def get(async_client: AsyncClient, api_headers: dict[str, str]):
    async def call(path: str, **params):
        response = await async_client.get(path, headers=api_headers, params=params)
        assert response.status_code == 200, response.text
        return response.json()

    return call


async def test_every_commitment_is_in_one_section_and_totals_match(get, ledger):
    data = (await get(COMMITMENTS))["data"]
    sections = {row["section"]: row for row in data["section_totals"]}
    assert set(sections) == {"loan", "fixed_term", "open_ended"}
    for name, row in sections.items():
        members = [item for item in data["items"] if item["section"] == name]
        active = [item for item in members if item["lifecycle"] == "active"]
        assert row["monthly_burden"] == sum(
            item["monthly_burden"] or 0 for item in active
        )
        assert row["included_count"] + row["no_amount_count"] == len(active)
        assert (
            row["included_count"]
            + row["no_amount_count"]
            + row["unknown_count"]
            + row["ended_count"]
        ) == len(members)
    assert (
        sum(row["monthly_burden"] for row in sections.values())
        == (data["totals"]["monthly_burden_recorded"])
    )
    by_name = {item["name"]: item["section"] for item in data["items"]}
    assert by_name["membership-with-end"] == "fixed_term"
    assert by_name["ten-visits"] == "fixed_term"
    assert by_name["installment-a"] == "fixed_term"
    assert by_name["subscription-a"] == "open_ended"
    # Filters change the items, never the section totals.
    filtered = (await get(COMMITMENTS, status="ended"))["data"]
    assert filtered["section_totals"] == data["section_totals"]


async def test_history_is_opt_in_and_reports_cells(get, ledger):
    plain = (await get(COMMITMENTS))["data"]["items"]
    assert all(item["history"] is None for item in plain)
    body = await get(COMMITMENTS, include_history="true")
    items = {item["name"]: item for item in body["data"]["items"]}
    loan = next(item for item in items.values() if item["kind"] == "loan")
    schedule = loan["history"]["schedule"]
    states = {slot["period"]: slot["state"] for slot in schedule["slots"]}
    # 2023-02 .. 2030-01, first instalment assumed the month after the start.
    assert schedule["total_count"] == 84
    assert states["2024-12"] == "before_records"
    assert states[LOAN_GAP_PERIOD] == "not_linked"
    assert states[GAP_PERIOD] == "undetermined"
    assert states[LAST_CLOSED_PERIOD] == "linked"
    assert schedule["counts_by_state"]["linked"] == len(loan["history"]["months"])
    installment = items["installment-a"]["history"]["schedule"]
    assert installment["total_count"] == 6
    assert installment["remaining_count"] == items["installment-a"]["remaining_count"]
    subscription = items["subscription-a"]["history"]
    assert subscription["schedule"] is None
    assert GAP_PERIOD not in {row["period"] for row in subscription["months"]}
    visits = items["ten-visits"]["history"]["schedule"]
    assert visits["basis"] == "recorded_count" and visits["remaining_count"] == 10
    assert items["stopped-long-ago"]["history"]["schedule"]["unavailable_reason"] == (
        "start_not_recorded"
    )
    # Cell states are explained in the response itself.
    assert body["labels"]["schedule_slot.before_records"]


async def test_history_months_match_the_monthly_observation(get, ledger):
    observed = (await get(COMMITMENTS, period=LAST_CLOSED_PERIOD))["data"]["items"]
    history = (await get(COMMITMENTS, include_history="true"))["data"]["items"]
    months = {
        item["commitment_key"]: {
            row["period"]: row["amount"] for row in item["history"]["months"]
        }
        for item in history
    }
    for item in observed:
        assert item["observation"]["observed_amount"] == months[
            item["commitment_key"]
        ].get(LAST_CLOSED_PERIOD, 0)


@pytest.mark.parametrize("period", [LAST_CLOSED_PERIOD, "2025-03", "2026-08"])
async def test_daily_flow_adds_up_to_the_monthly_flow(get, ledger, period: str):
    data = (await get(DAILY, period=period))["data"]
    month = (await get(MONTHLY, start_period=period, end_period=period))["data"][
        "items"
    ][0]
    assert sum(row["income"] for row in data["items"]) == month["income_total"]
    assert sum(row["outflow"] for row in data["items"]) == month["total_outflow"]
    assert data["items"][-1]["cumulative_net"] == (
        month["income_total"] - month["total_outflow"]
    )
    dates = [row["date"] for row in data["items"]]
    assert dates == sorted(set(dates))


async def test_daily_flow_defaults_to_the_month_in_progress(get, ledger):
    data = (await get(DAILY))["data"]
    assert data["period"] == "2026-08"
    assert data["period_month_status"] == "in_progress"
    assert data["recorded_through"] == "2026-08-14"
    projection = (await get("/api/v1/read/month-projection"))["data"]
    observed = data["items"][-1]["cumulative_net"]
    assert observed == projection["observed_net_cashflow"]
    closed = (await get(DAILY, period=LAST_CLOSED_PERIOD))["data"]
    assert closed["recorded_through"] == "2026-07-31"
    future = (await get(DAILY, period="2027-01"))["data"]
    assert future["items"] == [] and future["recorded_through"] is None


async def test_daily_flow_rejects_a_malformed_period(
    async_client: AsyncClient, api_headers: dict[str, str]
):
    response = await async_client.get(
        DAILY, headers=api_headers, params={"period": "2026-13"}
    )
    assert response.status_code == 422


# --------------------------------------------------------------------------
# /transactions?include_summary=true
# --------------------------------------------------------------------------


async def _all_pages(get, **params) -> list[dict]:
    rows: list[dict] = []
    page = 1
    while True:
        body = await get(TRANSACTIONS, page=page, per_page=200, **params)
        rows += body["items"]
        if len(rows) >= body["total"]:
            return rows
        page += 1


def _net(rows: list[dict], tx_type: str = "지출") -> int:
    sign = -1 if tx_type == "지출" else 1
    return sum(
        sign * row["amount"]
        for row in rows
        if row["type"] == tx_type
        and (row["currency"] or "KRW") == "KRW"
        and not row["is_deleted"]
        and row["merged_into_id"] is None
    )


async def test_list_summary_covers_every_page(get, ledger):
    plain = await get(TRANSACTIONS, per_page=20)
    assert plain["summary"] is None
    rows = await _all_pages(get)
    first = await get(TRANSACTIONS, per_page=20, include_summary="true")
    second = await get(TRANSACTIONS, per_page=20, page=2, include_summary="true")
    totals = first["summary"]["totals"]
    assert totals == second["summary"]["totals"]
    assert first["summary"]["amount_basis"] == "transactions"
    assert totals["expense_net"] == _net(rows)
    assert totals["income"] == _net(rows, "수입")
    assert totals["transfer_out"] - totals["transfer_in"] == -_net(rows, "이체")
    # One USD row is listed but cannot be added to a won total.
    assert totals["excluded_transaction_count"] == 1
    assert totals["transaction_count"] == first["total"] - 1
    # A day that straddles two pages has the same whole-day total on both.
    for body in (first, second):
        for day in body["summary"]["day_totals"]:
            members = [row for row in rows if row["date"] == day["date"]]
            assert day["expense_net"] == _net(members)
            assert day["income"] == _net(members, "수입")
        assert {day["date"] for day in body["summary"]["day_totals"]} == {
            row["date"] for row in body["items"]
        }


async def test_category_counts_ignore_only_the_category_filter(get, ledger):
    params = {"tx_type": "지출", "start_date": "2026-07-01", "end_date": "2026-07-31"}
    everything = await _all_pages(get, **params)
    body = await get(
        TRANSACTIONS, include_summary="true", category_major="category-07", **params
    )
    counts = {
        row["category_major"]: row["transaction_count"]
        for row in body["summary"]["category_counts"]
    }
    assert sum(counts.values()) == len(everything)
    assert counts["category-07"] == body["total"]
    assert body["summary"]["totals"]["expense_net"] == _net(
        [row for row in everything if row["effective_category_major"] == "category-07"]
    )


async def test_deleted_rows_are_listed_but_not_added(get, ledger):
    hidden = await get(TRANSACTIONS, include_summary="true", merchant="merchant-002")
    shown = await get(
        TRANSACTIONS,
        include_summary="true",
        merchant="merchant-002",
        include_deleted="true",
    )
    assert shown["total"] > hidden["total"]
    assert (
        shown["summary"]["totals"]["expense_net"]
        == hidden["summary"]["totals"]["expense_net"]
    )
    assert (
        shown["summary"]["totals"]["excluded_transaction_count"]
        == shown["total"] - hidden["total"]
    )


async def test_flow_line_filters_sum_the_matching_lines(get, ledger):
    month = (
        await get(
            MONTHLY, start_period=LAST_CLOSED_PERIOD, end_period=LAST_CLOSED_PERIOD
        )
    )["data"]["items"][0]
    params = {"start_date": "2026-07-01", "end_date": "2026-07-31", "tx_type": "지출"}
    body = await get(
        TRANSACTIONS, include_summary="true", spend_scope="total", per_page=20, **params
    )
    assert body["summary"]["amount_basis"] == "matching_flow_lines"
    assert body["summary"]["totals"]["expense_net"] == month["total_outflow"]
    assert (
        sum(row["transaction_count"] for row in body["summary"]["category_counts"])
        == body["total"]
    )
    loans = await get(
        TRANSACTIONS, include_summary="true", commitment_kind="loan", **params
    )
    assert loans["summary"]["totals"]["expense_net"] == 450_000


async def test_uncategorized_filter_keeps_other_category_counts(
    get, db_session: AsyncSession
):
    def tx(category: str, amount: int) -> Transaction:
        return Transaction(
            date=date(2026, 7, 3),
            time=time(9, 0),
            type="지출",
            category_major=category,
            description="synthetic",
            merchant="synthetic",
            amount=amount,
            currency="KRW",
        )

    db_session.add_all([tx("미분류", -1_000), tx("sample", -2_000), tx("sample", -500)])
    await db_session.commit()
    body = await get(
        TRANSACTIONS,
        include_summary="true",
        uncategorized_major="true",
        tx_type="지출",
    )
    assert body["total"] == 1
    assert body["summary"]["totals"]["expense_net"] == 1_000
    counts = {
        row["category_major"]: row["transaction_count"]
        for row in body["summary"]["category_counts"]
    }
    assert counts == {"미분류": 1, "sample": 2}


async def test_empty_result_has_zero_totals(get, ledger):
    body = await get(TRANSACTIONS, include_summary="true", merchant="no-such-merchant")
    assert body["total"] == 0
    assert body["summary"]["totals"]["transaction_count"] == 0
    assert body["summary"]["day_totals"] == []
