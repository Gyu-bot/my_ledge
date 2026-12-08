"""Canonical flow-line scope on SQLite and on production migrations (T073)."""

from datetime import UTC, date, datetime

import pytest

from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.settlement_group import SettlementMatch
from comparison_scenarios import HEADERS, add, get, tx
from metric_synthetic_ledger import build_synthetic_ledger
from test_metric_views_postgresql import migrated_url, pg_client, pg_session  # noqa: F401

CUBES = ["/metrics/spend-cube", "/read/spend-cube"]
CONTRIBUTIONS = [
    "/metrics/comparison/contributions",
    "/read/comparison/contributions",
]


@pytest.fixture(params=["sqlite", "postgresql"])
def ledger(request):
    if request.param == "sqlite":
        return request.getfixturevalue("db_session"), request.getfixturevalue(
            "async_client"
        )
    return request.getfixturevalue("pg_session"), request.getfixturevalue("pg_client")


async def mark(client, ids):
    response = await client.post(
        "/api/v1/one-off-events",
        headers=HEADERS,
        json={"name": "synthetic", "transaction_ids": ids},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def test_both_cubes_reconcile_to_flow_and_keep_all_metadata_in_scope(ledger):
    session, client = ledger
    seed = await build_synthetic_ledger(session)
    loan_refund = tx(date(2026, 2, 13), 10_000, category="raw-refund-category")
    await add(session, [loan_refund])
    session.add(
        SettlementMatch(
            original_transaction_id=seed.ids["loan_payment"],
            settlement_transaction_id=loan_refund.id,
            status="user_confirmed",
            matched_amount=10_000,
            matched_at=datetime(2026, 2, 13, tzinfo=UTC),
        )
    )
    await session.commit()
    await mark(
        client,
        [
            seed.ids[key]
            for key in ("unclassified", "boundary_purchase", "partial_purchase")
        ],
    )
    month_params = dict(start_period="2026-02", end_period="2026-02")
    (month,) = (await get(client, "/metrics/monthly-flow", **month_params))["items"]
    assert month["committed_loan_total"] == -10_000
    assert month["one_off_total"] == 10_000

    for path in CUBES:
        grouped_amounts = {}
        for scope in ("total", "living"):
            for mode in ("include", "exclude", "only"):
                response = await get(
                    client,
                    path,
                    **month_params,
                    spend_scope=scope,
                    one_off=mode,
                    group_by="merchant",
                )
                data = response.get("data", response)
                assert (data["spend_scope"], data["one_off"]) == (scope, mode)
                assert data["total_group_count"] == len(data["rows"])
                grouped_amounts[scope, mode] = sum(
                    row["amount"] for row in data["rows"]
                )
                assert grouped_amounts[scope, mode] == data["total_amount"]
                for row in data["rows"]:
                    assert row["amount"] == row["charge_total"] - row["refund_total"]
                    assert row["transaction_count"] > 0

        for scope in ("total", "living"):
            assert (
                grouped_amounts[scope, "include"]
                == grouped_amounts[scope, "exclude"] + grouped_amounts[scope, "only"]
            )
        for modes, field in (
            (("total", "include"), "total_outflow"),
            (("total", "exclude"), "ongoing_outflow"),
            (("living", "include"), "living_spend"),
            (("living", "exclude"), "ongoing_living_spend"),
        ):
            assert grouped_amounts[modes] == month[field]

        # Only the attributed purchase and the allocated portion of the 80k
        # refund are one-off. The 40k remainder is ongoing + undecided.
        for (
            mode,
            amount,
            gross,
            count,
            group_count,
            undecided,
            undecided_gross,
            share,
        ) in (
            ("include", 20_000, 180_000, 2, 2, -40_000, 40_000, -2.0),
            ("exclude", -40_000, 40_000, 1, 1, -40_000, 40_000, None),
            ("only", 60_000, 140_000, 2, 1, 0, 0, 0.0),
        ):
            response = await get(
                client,
                path,
                **month_params,
                merchant="shop-p",
                effective_category_minor="",
                group_by="adjustability",
                spend_scope="living",
                one_off=mode,
                limit=1,
            )
            data = response.get("data", response)
            basis = response.get("classification", response.get("contract"))
            assert data["total_amount"] == amount
            assert data["total_group_count"] == group_count
            assert basis["adjustability_undecided_total"] == undecided
            assert basis["adjustability_undecided_share"] == share
            (row,) = data["rows"]
            assert row["transaction_count"] == count
            assert row["charge_total"] == (0 if mode == "exclude" else 100_000)
            assert row["refund_total"] == 40_000
            if "classification" in response:
                assert basis["expense_gross_total"] == gross
                assert basis["adjustability_undecided_gross_total"] == undecided_gross
                assert basis["adjustability_undecided_transaction_count"] == (
                    mode != "only"
                )
                assert data["truncated"] == (group_count > 1)

        # January has two one-off categories, one of them undecided. A limit
        # cannot change the scope-level net, group count or classification.
        trunc = await get(
            client,
            path,
            start_period="2026-01",
            end_period="2026-01",
            one_off="only",
            spend_scope="living",
            limit=1,
        )
        data = trunc.get("data", trunc)
        assert data["total_amount"] == 150_000
        assert data["total_group_count"] == 2
        assert len(data["rows"]) == 1
        basis = trunc.get("classification", trunc.get("contract"))
        assert basis["adjustability_undecided_total"] == 30_000
        assert basis["adjustability_undecided_share"] == 0.2

    index = await get(client, "/read/index")
    params = {row["key"]: set(row["parameters"]) for row in index["entries"]}
    for key in ("spend_cube", "comparison_contributions"):
        assert {"one_off", "spend_scope"} <= params[key]
    for path in (*CUBES, *CONTRIBUTIONS):
        for field in ("one_off", "spend_scope"):
            invalid = await client.get(
                f"/api/v1{path}", headers=HEADERS, params={field: "invalid"}
            )
            assert invalid.status_code == 422


async def test_contributions_match_monthly_cells_and_scope_twelve_month_window(ledger):
    session, client = ledger
    # Complete 24-month observation windows with both loan and non-loan
    # components in the same category in both windows.
    rows = [
        tx(date(year, month, 1), 1, tx_type="수입")
        for year in (2024, 2025)
        for month in range(1, 13)
    ]
    rows.append(tx(date(2026, 1, 31), 1, tx_type="수입"))
    loan_payments = []
    trip_payments = []
    for year, amount in ((2024, 100), (2025, 200)):
        payment = tx(date(year, 12, 4), -amount, category="mixed")
        trip = tx(
            date(year, 12, 5),
            -amount - 20,
            category="mixed",
            spend_necessity="discretionary",
        )
        loan_payments.append(payment)
        trip_payments.append(trip)
        rows.extend(
            [
                payment,
                trip,
                tx(
                    date(year, 12, 6),
                    -amount - 30,
                    category="mixed",
                    spend_necessity="essential",
                ),
            ]
        )
    await add(session, rows)
    account = LoanAccount(lender="synthetic", product_name="loan")
    session.add(account)
    await session.flush()
    session.add_all(
        LoanTransactionLink(transaction_id=row.id, loan_account_id=account.id)
        for row in loan_payments
    )
    await session.commit()
    event_id = await mark(client, [row.id for row in trip_payments])

    matching_adjustability = {
        "all": None,
        "protected": "protected",
        "adjustable": "adjustable",
    }
    expected_annual = {
        ("total", "include", "all"): (650, 350),
        ("living", "include", "all"): (450, 250),
        ("living", "exclude", "all"): (230, 130),
        ("living", "only", "all"): (220, 120),
        ("living", "include", "protected"): (230, 130),
        ("total", "include", "adjustable"): (220, 120),
    }
    for (scope, mode, adjustability), (target, prior) in expected_annual.items():
        cube = await get(
            client,
            "/metrics/spend-cube",
            start_period="2025-12",
            end_period="2025-12",
            spend_scope=scope,
            one_off=mode,
            adjustability=matching_adjustability[adjustability],
        )
        assert sum(row["amount"] for row in cube["rows"]) == target
        for path in CONTRIBUTIONS:
            response = await get(
                client,
                path,
                period="2025-12",
                baseline="previous_month",
                spend_scope=scope,
                one_off=mode,
                adjustability=adjustability,
            )
            data = response.get("data", response)
            assert data["spend_scope"] == scope
            assert data["target_total"] == target
            assert data["baseline_total"] == 0
            assert data["change_total"] == target
            (monthly,) = data["items"]
            assert monthly["target_amount"] == cube["rows"][0]["amount"]
            (annual,) = data["twelve_month_items"]
            assert (annual["target_amount"], annual["baseline_amount"]) == (
                target,
                prior,
            )
            assert annual["target_period_amount"] == monthly["target_amount"]
            reference_total = 0 if adjustability == "protected" else 220
            assert data["one_off"] == {
                "mode": mode,
                "target_total": reference_total,
                "target_events": (
                    [{"event_id": event_id, "name": "synthetic", "amount": 220}]
                    if reference_total
                    else []
                ),
                "baseline_values": [{"period": "2025-11", "amount": 0}],
            }
            if "classification" in response:
                assert response["classification"]["total_outflow"] == target
                assert data["items_summary"]["returned_target_amount_sum"] == target
                assert (
                    data["twelve_month_items_summary"]["returned_target_amount_sum"]
                    == target
                )

    # The December baseline uses only ongoing living spend while the
    # reference still reports the separate one-off amount.
    for path in CONTRIBUTIONS:
        response = await get(
            client,
            path,
            period="2026-01",
            spend_scope="living",
            baseline="previous_month",
        )
        data = response.get("data", response)
        assert (data["target_total"], data["baseline_total"], data["change_total"]) == (
            0,
            230,
            -230,
        )
        assert data["one_off"]["mode"] == "exclude"
        assert data["one_off"]["baseline_values"] == [
            {"period": "2025-12", "amount": 220}
        ]


async def test_blank_and_literal_unclassified_categories_do_not_collide(ledger):
    session, client = ledger
    await add(
        session,
        [
            tx(date(2026, 1, 31), 1, tx_type="수입"),
            tx(date(2026, 1, 10), -100, category=""),
            tx(date(2026, 1, 11), -200, category="미분류"),
            tx(date(2026, 2, 1), 1, tx_type="수입"),
        ],
    )
    for path in CUBES:
        cube = await get(client, path, start_period="2026-01", end_period="2026-01")
        rows = cube.get("data", cube)["rows"]
        assert {row["effective_category_major"]: row["amount"] for row in rows} == {
            "": 100,
            "미분류": 200,
        }
    for path in CONTRIBUTIONS:
        all_items = await get(
            client, path, period="2026-01", baseline="previous_month", one_off="include"
        )
        data = all_items.get("data", all_items)
        assert {item["category"]: item["target_amount"] for item in data["items"]} == {
            "": 100,
            "미분류": 200,
        }
        blank_only = await get(
            client,
            path,
            period="2026-01",
            baseline="previous_month",
            one_off="include",
            category="",
        )
        blank_data = blank_only.get("data", blank_only)
        assert blank_data["target_total"] == 100
        assert [
            (item["category"], item["target_amount"]) for item in blank_data["items"]
        ] == [("", 100)]

        literal_only = await get(
            client,
            path,
            period="2026-01",
            baseline="previous_month",
            one_off="include",
            category="미분류",
        )
        literal_data = literal_only.get("data", literal_only)
        assert literal_data["target_total"] == 200
        assert [
            (item["category"], item["target_amount"]) for item in literal_data["items"]
        ] == [("미분류", 200)]


async def test_read_spend_cube_undecided_reason_periods_follow_filter(ledger):
    session, client = ledger
    jan_one_off = tx(date(2026, 1, 10), -500, category="여행")
    feb_ongoing = tx(date(2026, 2, 10), -700, category="식비")
    await add(
        session, [jan_one_off, feb_ongoing, tx(date(2026, 2, 28), 1, tx_type="수입")]
    )
    await mark(client, [jan_one_off.id])

    only = await get(
        client,
        "/read/spend-cube",
        start_period="2026-01",
        end_period="2026-02",
        one_off="only",
    )
    assert only["status"] == "classification_incomplete"
    undecided_reasons = [
        r for r in only["status_reasons"] if r["code"] == "adjustability_undecided"
    ]
    assert len(undecided_reasons) == 1
    assert undecided_reasons[0]["periods"] == ["2026-01"]

    excluded = await get(
        client,
        "/read/spend-cube",
        start_period="2026-01",
        end_period="2026-02",
        one_off="exclude",
    )
    excluded_reasons = [
        r for r in excluded["status_reasons"] if r["code"] == "adjustability_undecided"
    ]
    assert len(excluded_reasons) == 1
    assert excluded_reasons[0]["periods"] == ["2026-02"]


async def test_recurring_cube_uses_attributed_membership_id(ledger):
    session, client = ledger
    purchase = tx(date(2026, 1, 5), -12_000, category="purchase")
    other = tx(date(2026, 1, 8), -8_000, category="purchase")
    refund = tx(date(2026, 2, 10), 3_000, category="raw-refund")
    await add(session, [purchase, other, refund])
    commitment = RecurringCommitment(
        label="explicit membership",
        match_scope="category",
        category_major="different",
        start_date=date(2026, 2, 1),
        adjustability="adjustable",
        origin="user",
    )
    session.add(commitment)
    await session.flush()
    commitment_id = commitment.id
    session.add_all(
        [
            TransactionNatureOverride(
                transaction_id=purchase.id, commitment_id=commitment_id, source="user"
            ),
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=3_000,
                matched_at=datetime(2026, 2, 10, tzinfo=UTC),
            ),
        ]
    )
    await session.commit()

    for path in CUBES:
        response = await get(
            client,
            path,
            start_period="2025-03",
            end_period="2026-02",
            one_off="exclude",
            spend_scope="living",
            commitment_kind="recurring",
            group_by="recurring_commitment_id",
        )
        data = response.get("data", response)
        (row,) = data["rows"]
        assert row["recurring_commitment_id"] == commitment_id
        assert (row["charge_total"], row["refund_total"], row["amount"]) == (
            12_000,
            3_000,
            9_000,
        )
        assert data["total_amount"] == 9_000
