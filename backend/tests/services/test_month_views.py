"""Synthetic API checks for the T090–T096 month views."""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import event

from app.models.loan import Loan
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.services.read_review_items_service import _purchase_group
from app.schemas.comparison import ContributionItem
from app.schemas.read_surface import ReviewListedBecause
from app.services.comparison_service import _sort_items
from net_worth_scenarios import asset_rows, tx, build_net_worth_scenario, D0, D1
from read_surface_ledger import build_read_surface_ledger

CONTRIBUTIONS = "/read/comparison/contributions"
MONTHS = "/metrics/net-worth/months"
RECONCILIATION = "/metrics/net-worth/reconciliation"


@pytest.fixture
def get(async_client, api_headers):
    async def request(path, **params):
        response = await async_client.get(
            "/api/v1" + path, params=params, headers=api_headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    return request


@pytest.mark.parametrize("level", ["category", "merchant"])
async def test_full_previous_month(get, db_session, level):
    db_session.add_all(
        [
            tx(date(2026, 1, 1), -300),
            tx(date(2026, 2, 1), -100),
            tx(D1, -200, merchant="shop-b"),
            tx(D1, 20, merchant="shop-c"),
            tx(date(2026, 3, 4), -400),
            tx(date(2026, 3, 4), -50, category="elsewhere"),
        ]
    )
    await db_session.commit()
    params = dict(
        period="2026-03", level=level, baseline="previous_month", category="cat-spend"
    )
    default = await get(CONTRIBUTIONS, **params)
    assert default == await get(
        CONTRIBUTIONS, partial_month="same_elapsed_days", **params
    )
    assert default["data"]["baseline_total"] == 100
    full = await get(CONTRIBUTIONS, partial_month="full_previous_month", **params)
    data = full["data"]
    assert data["baseline_total"] == 280
    assert data["target_total"] == 400
    assert sum(i["change_amount"] for i in data["items"]) == data["change_total"] == 120
    assert data["non_additive_gap"] == 0
    basis = data["comparison"]
    assert basis["partial_month_handling"] == "baseline_full_month"
    assert basis["elapsed_day"] is None
    assert (
        "2026-03-04" in basis["partial_month_note"]
        and "전체" in basis["partial_month_note"]
    )
    assert (
        not basis["ratio_metrics_available"]
        and not basis["previous_full_month_delta_available"]
    )
    assert "같은 경과일" not in str(full["basis"])
    params["period"] = "2026-02"
    closed = await get(CONTRIBUTIONS, partial_month="full_previous_month", **params)
    assert closed == await get(CONTRIBUTIONS, **params)
    assert closed["data"]["comparison"]["partial_month_handling"] == "closed_month_full"
    assert closed["data"]["non_additive_gap"] == 0
    db_session.add(tx(date(2026, 3, 30), -10))
    await db_session.commit()
    params["period"] = "2026-03"
    assert (await get(CONTRIBUTIONS, **params))["data"]["baseline_total"] == 280


async def test_blank_merchant_is_not_the_merchant_named_unclassified(get, db_session):
    db_session.add_all(
        [
            tx(date(2026, 1, 1), -10),
            tx(date(2026, 2, 1), -1000, merchant=""),
            tx(date(2026, 3, 1), -2000, merchant=""),
            tx(date(2026, 3, 2), -3000, merchant="미분류"),
        ]
    )
    await db_session.commit()
    data = (
        await get(
            CONTRIBUTIONS,
            period="2026-03",
            level="merchant",
            baseline="previous_month",
            category="cat-spend",
        )
    )["data"]
    assert {
        (i["merchant_key"], i["merchant"], i["baseline_amount"], i["target_amount"])
        for i in data["items"]
    } == {("", "미분류", 1000, 2000), ("미분류", "미분류", 0, 3000)}
    assert data["non_additive_gap"] == 0


def test_same_display_name_items_have_a_fixed_order():
    items = [
        ContributionItem(
            category="cat",
            merchant="미분류",
            merchant_key=key,
            cadence="monthly",
            window="monthly",
            target_amount=1000,
            target_period_amount=1000,
            baseline_amount=1000 - change if change is not None else None,
            change_amount=change,
            active_months_in_window=1,
        )
        for key, change in (("", -1000), ("미분류", 1000), ("", None), ("미분류", None))
    ]
    expected = [("", -1000), ("미분류", 1000), ("", None), ("미분류", None)]
    for rows in (items, items[::-1]):
        assert [(i.merchant_key, i.change_amount) for i in _sort_items(rows)] == (
            expected
        )


async def test_invalid_month_mode(async_client, api_headers):
    for mode in ("full_previous_month", "invalid"):
        response = await async_client.get(
            "/api/v1" + CONTRIBUTIONS,
            params={"partial_month": mode},
            headers=api_headers,
        )
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == ["query", "partial_month"]


@pytest.mark.parametrize(
    ("codes", "expected"),
    [
        (
            ["large_oneoff", "new_merchant", "possible_cancellation"],
            "possible_cancellation",
        ),
        (["large_oneoff", "new_merchant", "merchant_spike"], "one_time_large"),
        (["large_oneoff", "merchant_spike"], "large_amount"),
        (["merchant_spike", "new_merchant"], "merchant_increase"),
        (["new_merchant", "discretionary_spike"], "new_merchant"),
        (["discretionary_spike"], "category_change"),
    ],
)
def test_reason_priority(codes, expected):
    assert (
        _purchase_group(
            [
                ReviewListedBecause(
                    source="purchase_review_candidate",
                    source_label="구매",
                    code=code,
                    code_label=code,
                )
                for code in codes
            ]
        )
        == expected
    )


async def test_groups_before_limit(get, db_session):
    await build_read_surface_ledger(db_session)
    full = await get("/read/review-items", period="2026-07", limit=500)
    limited = await get("/read/review-items", period="2026-07", limit=1)
    data = limited["data"]
    assert data["truncated"] and len(data["items"]) == 1
    assert full["data"]["groups"] == data["groups"]
    assert sum(g["item_count"] for g in data["groups"]) == data["total"]
    labels = {k: v for k, v in full["labels"].items() if k.startswith("review_group.")}
    assert len(labels) == 6
    for group in data["groups"]:
        members = [
            i for i in full["data"]["items"] if i["review_group"] == group["code"]
        ]
        assert group["description"] and len(members) == group["item_count"] > 0
        assert all(
            i["review_group_label"]
            == group["label"]
            == labels["review_group." + group["code"]]
            for i in members
        )
        purchases = [i for i in members if i["subject"] == "transaction"]
        assert group["transaction_count"] == len(purchases)
        assert group["pending_count"] == sum(
            i["review_status"] == "pending" for i in purchases
        )
        assert group["transaction_amount_total"] == (
            sum(i["amount"] for i in purchases) if purchases else None
        )


async def test_months_use_last_points_and_span_gaps(get, db_session, async_client):
    assert (await async_client.get("/api/v1" + MONTHS)).status_code == 401
    empty = await get(MONTHS)
    assert empty["last_closed_period"] is None and empty["months"] == []
    db_session.add_all([tx(date(2025, 10, 1), -1), tx(date(2026, 3, 5), -1)])
    for day, cash in [
        (date(2025, 10, 23), 10),
        (date(2025, 11, 10), 20),
        (date(2025, 11, 23), 30),
        (date(2026, 2, 21), 15),
        (date(2026, 3, 1), 99),
    ]:
        db_session.add_all(asset_rows(day, cash=cash, savings=0, investments=0, loan=0))
    await db_session.commit()
    queries = []

    def record(_conn, _cursor, statement, *args):
        queries.append(statement)

    engine = db_session.bind.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        body = await get(MONTHS)
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert len(queries) == 2 and not any("vw_metric_flow_lines" in q for q in queries)
    assert body["last_closed_period"] == "2026-02"
    assert body["far_from_month_end_days"] == 7 and body["month_rule"]
    latest, first = body["months"]
    assert latest["period"] == "2026-02"
    assert latest["covers_periods"] == ["2025-12", "2026-01", "2026-02"]
    assert first["covers_periods"] == ["2025-11"]
    assert first["start_days_before_month_end"] == 8 and first["far_from_month_end"]
    assert (
        latest["start_days_before_month_end"]
        == latest["end_days_before_month_end"]
        == 7
    )
    assert not latest["far_from_month_end"]
    assert latest["net_worth_start"] == 30 and latest["net_worth_end"] == 15
    assert first["net_worth_change"] + latest["net_worth_change"] == 5
    for item in body["months"]:
        detail = await get(
            RECONCILIATION,
            start_date=item["start_snapshot_date"],
            end_date=item["end_snapshot_date"],
        )
        assert detail["items"]["net_worth_change"] == item["net_worth_change"]


async def test_card_settlement_is_separate(get, db_session, async_client, api_headers):
    await build_net_worth_scenario(db_session)
    rows = [
        tx(D1, value, tx_type="이체", merchant=f"settlement-{i}")
        for i, value in enumerate([-50, 10, -20, -30, -5])
    ]
    db_session.add_all(rows)
    await db_session.commit()
    params = dict(start_date=D0.isoformat(), end_date=D1.isoformat())
    before = await get(RECONCILIATION, **params)
    path = "/api/v1/transfer-purposes"
    card = dict(purpose="card_payment")
    single = await async_client.put(
        f"{path}/transactions/{rows[0].id}", json=card, headers=api_headers
    )
    assert single.status_code == 200 and single.json()["purpose"] == "card_payment"
    bulk = await async_client.put(
        f"{path}/transactions/bulk",
        json=dict(**card, transaction_ids=[r.id for r in rows[1:3]]),
        headers=api_headers,
    )
    assert bulk.status_code == 200 and bulk.json()["changed_count"] == 2
    rule = await async_client.post(
        f"{path}/rules",
        json=dict(**card, match_scope="merchant", merchant=rows[3].merchant),
        headers=api_headers,
    )
    assert rule.status_code == 201
    transfers = await get("/transfer-purposes/transactions", **card)
    assert len(transfers["items"]) == 4
    after = await get(RECONCILIATION, **params)
    assert before["flow"] == after["flow"]
    for name, value in before["items"].items():
        if name != "investment_valuation_change_provisional_reason":
            assert after["items"][name] == value
    assert (
        before["transfers"]["undecided_activity_total"]
        - after["transfers"]["undecided_activity_total"]
        == 110
    )
    split = after["transfers"]
    assert split["card_payment_net"] == -90 and split["undecided_net"] == -5
    assert split["transfer_net"] == sum(
        split[k + "_net"]
        for k in ("investment", "savings", "internal_move", "card_payment", "undecided")
    )
    [month] = (
        await get("/read/monthly-flow", start_period="2026-02", end_period="2026-02")
    )["data"]["items"]
    assert month["transfer_card_payment_net"] == -90
    assert (
        month["transfer_net"]
        == split["transfer_net"]
        == sum(row["signed_amount"] for row in month["transfer_rows"])
    )
    for field in ("income_total", "total_outflow", "residual"):
        assert month[field] == before["flow"][field]


@pytest.mark.parametrize("ongoing", [100, 0, -10, None])
async def test_emergency_ongoing(get, db_session, ongoing):
    db_session.add_all(asset_rows(D1, cash=750, savings=0, investments=0, loan=0))
    if ongoing is not None:
        purchase = tx(D1, -1000)
        group = OneOffEvent(name="synthetic")
        db_session.add_all([tx(date(2026, 2, 1), -ongoing), purchase, group])
        await db_session.flush()
        db_session.add(OneOffEventMember(event_id=group.id, transaction_id=purchase.id))
    await db_session.commit()
    data = await get("/metrics/net-worth/emergency-fund")
    assert data["monthly_ongoing_outflow"] == ongoing
    assert data["ongoing_fund_months"] == (7.5 if ongoing == 100 else None)
    assert (
        data["ongoing_formula"]
        == "ongoing_fund_months = cash_like_total ÷ monthly_ongoing_outflow"
    )


@pytest.mark.parametrize("rate", [None, 0, 4.25])
async def test_loan_rate_follows_balance_snapshot(get, db_session, rate):
    for day, value in [(D0, 3), (D1, rate)]:
        db_session.add(
            Loan(
                snapshot_date=day,
                lender="fiction",
                product_name="credit",
                balance=Decimal(day.day),
                interest_rate=value,
            )
        )
    await db_session.commit()
    [item] = (await get("/read/commitments"))["data"]["items"]
    assert (
        item["loan_balance_as_of"] == D1.isoformat() and item["loan_balance"] == D1.day
    )
    assert item["loan_interest_rate"] == rate


@pytest.mark.parametrize("filters", [{}, {"one_off": "include"}])
async def test_counts_drop_only_type_and_category(get, db_session, filters):
    for kind in ("지출", "수입", "이체"):
        row = tx(D1, -10, tx_type=kind, category="raw")
        row.category_major_user = "shared"
        db_session.add(row)
    db_session.add_all(
        [tx(D1, -10, category="distinct"), tx(D0, -1), tx(D1, -1, merchant="other")]
    )
    await db_session.commit()
    params = dict(
        include_summary="true", start_date=D1.isoformat(), merchant="shop-a", **filters
    )
    body = await get("/transactions", **params, type="지출", category_major="shared")
    assert body["total"] == 1
    assert len(body["summary"]["category_counts"]) == 2
    counts = body["summary"]["type_category_counts"]
    assert len(counts) == 4
    for row in counts:
        selected = await get(
            "/transactions",
            **params,
            type=row["type"],
            category_major=row["category_major"],
        )
        assert selected["total"] == row["transaction_count"] == 1
        assert selected["summary"]["type_category_counts"] == counts


async def test_previous_month_cut_is_shared_with_one_off_but_not_annual(
    get, db_session
):
    db_session.add_all(
        tx(date(year, month, 1), -10) for year in (2025, 2026) for month in range(1, 13)
    )
    event_row = tx(date(2026, 11, 28), -30)
    group = OneOffEvent(name="synthetic")
    db_session.add_all(
        [
            event_row,
            group,
            tx(date(2025, 12, 2), -40, category="annual"),
            tx(date(2025, 12, 29), -60, category="annual"),
            tx(date(2026, 12, 4), -80, category="annual"),
        ]
    )
    await db_session.flush()
    db_session.add(OneOffEventMember(event_id=group.id, transaction_id=event_row.id))
    await db_session.commit()
    params = dict(period="2026-12", baseline="previous_month", one_off="include")
    ordinary = (await get(CONTRIBUTIONS, **params))["data"]
    full = (await get(CONTRIBUTIONS, partial_month="full_previous_month", **params))[
        "data"
    ]
    assert ordinary["one_off"]["baseline_values"][0]["amount"] == 0
    assert full["one_off"]["baseline_values"][0]["amount"] == 30
    assert full["baseline_total"] - ordinary["baseline_total"] == 30
    assert full["twelve_month_items"] == ordinary["twelve_month_items"]
    [annual] = full["twelve_month_items"]
    assert annual["baseline_amount"] == 40 and annual["target_amount"] == 80


async def test_missing_previous_month_is_not_zero(get, db_session):
    db_session.add_all([tx(date(2026, 1, 1), -20), tx(date(2026, 3, 3), -30)])
    await db_session.commit()
    data = (
        await get(
            CONTRIBUTIONS,
            period="2026-03",
            baseline="previous_month",
            partial_month="full_previous_month",
        )
    )["data"]
    assert (
        data["baseline_total"]
        is data["change_total"]
        is data["non_additive_gap"]
        is None
    )
    assert data["comparison"]["baseline_unavailable_reason"] == "no_data"
    assert data["comparison"]["partial_month_handling"] == "baseline_full_month"


async def test_card_settlement_clears_hygiene_issue(
    get, db_session, async_client, api_headers
):
    row = tx(D1, -100, tx_type="이체")
    db_session.add(row)
    await db_session.commit()

    async def undecided():
        items = (await get("/read/hygiene-summary"))["data"]["items"]
        issue = next(i for i in items if i["key"] == "transfer_purpose_undecided")
        return issue["count"], issue["amount"]

    assert await undecided() == (1, 100)
    response = await async_client.post(
        "/api/v1/transfer-purposes/rules",
        json=dict(
            match_scope="category",
            category_major=row.category_major,
            purpose="card_payment",
        ),
        headers=api_headers,
    )
    assert response.status_code == 201
    assert await undecided() == (0, 0)
