"""Comparison contract (T057) on SQLite views. PostgreSQL: test_comparison_postgresql."""

from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

import comparison_scenarios as scenarios
from app.services.comparison_service import median_won, resolve_comparison_window
from app.services.settings_service import baseline_start_period


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        ([], None),
        ([5], 5),
        ([3, 1, 2], 2),
        ([1, 2], 2),  # 1.5 rounds half up
        ([10, 20, 30, 40], 25),
        ([-3, -2], -3),  # −2.5 rounds half away from zero
        ([0, 0, 7, 9], 4),  # 3.5 -> 4
    ],
)
def test_median_won(values: list[int], expected: int | None) -> None:
    assert median_won(values) == expected


def test_baseline_start_period_counts_only_months_after_the_date() -> None:
    assert baseline_start_period(None) is None
    assert baseline_start_period(date(2026, 5, 1)) == "2026-05"
    assert baseline_start_period(date(2026, 5, 2)) == "2026-06"
    assert baseline_start_period(date(2026, 12, 31)) == "2027-01"


async def test_window_without_data_has_no_baseline(db_session: AsyncSession) -> None:
    window = await resolve_comparison_window(db_session)
    assert window.target_period is None
    assert window.baseline_periods == ()


async def test_comparison_endpoints_require_api_key(async_client: AsyncClient) -> None:
    for path in ("monthly-flow", "contributions"):
        response = await async_client.get(f"/api/v1/metrics/comparison/{path}")
        assert response.status_code == 401


async def test_comparison_endpoints_on_empty_data(
    async_client: AsyncClient,
) -> None:
    flow = await scenarios.get(async_client, "/metrics/comparison/monthly-flow")
    assert flow["comparison"]["target_period"] is None
    assert flow["comparison"]["baseline_status"] == "none"
    assert flow["residual_rate"] is None
    contributions = await scenarios.get(
        async_client, "/metrics/comparison/contributions"
    )
    assert contributions["items"] == []
    assert contributions["target_total"] is None


@pytest.mark.parametrize("endpoint", ["monthly-flow", "contributions"])
async def test_metrics_comparison_applies_requested_baseline(
    endpoint: str, db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.add(
        db_session,
        [
            scenarios.tx(date(2026, month, 1), -amount)
            for month, amount in enumerate((10, 20, 30, 40, 50, 90, 120), start=1)
        ]
        + [scenarios.tx(date(2026, 8, 1), -1)],
    )
    path = f"/metrics/comparison/{endpoint}"
    median_method = "median_of_recent_closed_months"
    assert await scenarios.get(
        async_client, path, period="2026-07"
    ) == await scenarios.get(
        async_client, path, period="2026-07", baseline=median_method
    )
    for method, periods, amount, change in (
        (median_method, [f"2026-{month:02d}" for month in range(1, 7)], 35, 85),
        ("previous_month", ["2026-06"], 90, 30),
    ):
        payload = await scenarios.get(
            async_client, path, period="2026-07", baseline=method
        )
        assert payload["comparison"]["baseline_method"] == method
        assert payload["comparison"]["baseline_periods"] == periods
        if endpoint == "monthly-flow":
            comparison = scenarios.measure(payload, "total_outflow")
        else:
            comparison = payload["items"][0]
            assert payload["baseline_total"] == amount
            assert payload["change_total"] == change
        assert comparison["target_amount"] == 120
        assert comparison["baseline_amount"] == amount
        assert comparison["change_amount"] == change


@pytest.mark.parametrize("endpoint", ["monthly-flow", "contributions"])
@pytest.mark.parametrize(
    ("key", "error_type"),
    [("unexpected", "extra_forbidden"), ("baseline", "literal_error")],
)
async def test_metrics_comparison_rejects_invalid_queries(
    endpoint: str, key: str, error_type: str, async_client: AsyncClient
) -> None:
    response = await async_client.get(
        f"/api/v1/metrics/comparison/{endpoint}",
        params={key: "invalid"},
        headers=scenarios.HEADERS,
    )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert [(error["loc"], error["type"]) for error in detail] == [
        (["query", key], error_type)
    ]


@pytest.mark.parametrize("level", ["category", "merchant"])
async def test_previous_month_and_annual_contribution_windows_are_independent(
    level: str, db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.add(
        db_session,
        [
            scenarios.tx(date(year, month, 1), -10)
            for year in (2025, 2026)
            for month in range(1, 13)
        ]
        + [
            scenarios.tx(date(2025, 12, 2), -40, category="annual", merchant="renewal"),
            scenarios.tx(date(2026, 4, 2), -60, category="annual", merchant="renewal"),
            scenarios.tx(date(2026, 12, 2), -80, category="annual", merchant="renewal"),
            scenarios.tx(date(2027, 1, 1), -10),
        ],
    )
    path = "/metrics/comparison/contributions"
    params = {"period": "2026-12", "level": level}
    previous = await scenarios.get(
        async_client, path, baseline="previous_month", **params
    )
    monthly = next(row for row in previous["items"] if row["category"] == "annual")
    annual = next(
        row for row in previous["twelve_month_items"] if row["category"] == "annual"
    )
    merchant = "renewal" if level == "merchant" else None
    assert (monthly["merchant"], annual["merchant"]) == (merchant, merchant)
    assert (
        monthly["window"],
        monthly["target_amount"],
        monthly["baseline_amount"],
    ) == ("monthly", 80, 0)
    assert (annual["window"], annual["target_amount"], annual["baseline_amount"]) == (
        "twelve_month",
        140,
        40,
    )
    assert (
        sum(row["change_amount"] for row in previous["items"])
        == previous["change_total"]
    )

    median = await scenarios.get(async_client, path, **params)
    assert all(row["category"] != "annual" for row in median["items"])
    assert (
        next(row for row in median["twelve_month_items"] if row["category"] == "annual")
        == annual
    )


async def test_even_median_with_fewer_than_six_closed_months(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_even_median_fewer_than_six(db_session, async_client)


async def test_partial_first_month_is_not_a_baseline_month(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_partial_first_month_excluded(db_session, async_client)


async def test_in_progress_month_uses_same_elapsed_days(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_in_progress_month(db_session, async_client)


async def test_no_data_month_is_not_a_zero_month(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_no_data_vs_zero(db_session, async_client)


async def test_baseline_start_date_changes_every_comparison(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_baseline_start_date(db_session, async_client)


async def test_contributions_ordered_by_won_with_adjustability_split(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_contribution_ordering(db_session, async_client)


async def test_annual_expense_uses_twelve_month_window(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_annual_expense(db_session, async_client)


async def test_annual_expense_without_prior_year_has_no_baseline(
    db_session: AsyncSession, async_client: AsyncClient
) -> None:
    await scenarios.scenario_annual_expense_short_history(db_session, async_client)
