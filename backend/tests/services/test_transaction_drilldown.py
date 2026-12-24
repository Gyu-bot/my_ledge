"""T073 transaction list contracts on SQLite and migrated PostgreSQL."""

from datetime import date, time

import pytest

from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import TransactionNatureOverride
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.settlement_group import SettlementMatch
from app.models.transaction import Transaction
from test_metric_views_postgresql import migrated_url, pg_client, pg_session  # noqa: F401


@pytest.fixture(params=["sqlite", "postgresql"])
def ledger(request):
    if request.param == "sqlite":
        return request.getfixturevalue("db_session"), request.getfixturevalue(
            "async_client"
        )
    return request.getfixturevalue("pg_session"), request.getfixturevalue("pg_client")


def expense(amount, day, **overrides):
    return Transaction(
        **{
            "date": date.fromisoformat(day),
            "time": time(12),
            "type": "지출",
            "category_major": "원본",
            "description": "합성 거래",
            "merchant": "가맹점",
            "amount": amount,
            **overrides,
        }
    )


async def list_ids(client, **params):
    response = await client.get("/api/v1/transactions", params=params)
    assert response.status_code == 200, response.text
    result = response.json()
    return [item["id"] for item in result["items"]], result["total"]


async def test_transaction_sort_directions_and_stable_pagination(ledger):
    session, client = ledger
    a = expense(-100, "2026-01-03")
    b = expense(-2_147_483_648, "2026-01-01")
    c = expense(100, "2026-01-03", time=time(13))
    d = expense(-100, "2026-01-03", time=time(13))
    e = expense(-5, "2026-01-04")
    session.add_all([a, b, c, d, e])
    await session.commit()

    for sort, expected in {
        "date_desc": [e.id, d.id, c.id, a.id, b.id],
        "date_asc": [b.id, a.id, c.id, d.id, e.id],
        "abs_amount_desc": [b.id, d.id, c.id, a.id, e.id],
        "abs_amount_asc": [e.id, d.id, c.id, a.id, b.id],
    }.items():
        assert await list_ids(client, sort=sort) == (expected, 5)
        assert await list_ids(client, sort=sort, page=1, per_page=2) == (
            expected[:2],
            5,
        )
        assert await list_ids(client, sort=sort, page=2, per_page=2) == (
            expected[2:4],
            5,
        )

    assert await list_ids(client) == ([e.id, d.id, c.id, a.id, b.id], 5)
    for key in (
        "sort",
        "commitment_kind",
        "adjustability_source",
        "spend_scope",
        "one_off",
    ):
        response = await client.get("/api/v1/transactions", params={key: "bogus"})
        assert response.status_code == 422, (key, response.text)


async def test_exact_merchant_and_effective_category_edge_cases(ledger):
    session, client = ledger
    null_minor = expense(-12, "2026-02-05", category_major="", merchant="ABC")
    empty_minor = expense(
        -13, "2026-02-06", category_major="미분류", category_minor="", merchant="ABC"
    )
    override_minor = expense(
        -14,
        "2026-02-07",
        category_minor="원본 소분류",
        category_minor_user="사용자 소분류",
        merchant="ABC",
    )
    other = expense(-15, "2026-02-08", merchant="ABC마트")
    foreign = expense(-16, "2026-02-09", merchant="ABC", currency="USD")
    session.add_all([null_minor, empty_minor, override_minor, other, foreign])
    await session.commit()

    assert await list_ids(client, merchant="ABC") == (
        [foreign.id, override_minor.id, empty_minor.id, null_minor.id],
        4,
    )
    assert await list_ids(client, merchant="AB") == ([], 0)
    assert await list_ids(client, merchant="ABC", category_minor="") == (
        [foreign.id, empty_minor.id, null_minor.id],
        3,
    )
    assert await list_ids(
        client, merchant="ABC", category_minor="", spend_scope="total"
    ) == (
        [empty_minor.id, null_minor.id],
        2,
    )
    assert await list_ids(client, category_minor="사용자 소분류") == (
        [override_minor.id],
        1,
    )
    assert await list_ids(client, category_minor="원본 소분류") == ([], 0)
    for flow_params in ({}, {"one_off": "include", "type": "지출"}):
        assert await list_ids(client, category_major="", **flow_params) == (
            [null_minor.id],
            1,
        )
        assert await list_ids(client, category_major="미분류", **flow_params) == (
            [empty_minor.id],
            1,
        )


async def test_split_refund_drilldown_matches_each_cube_cell(ledger, api_headers):
    session, client = ledger
    purchase = expense(
        -200,
        "2026-01-10",
        category_major_user="구매 대분류",
        category_minor="구매 소분류 原",
        category_minor_user="",
        merchant="구매 가맹점",
        payment_method="구매 카드",
    )
    loan_payment = expense(
        -300,
        "2026-01-15",
        category_major="대출",
        category_minor="원금",
        merchant="은행",
        payment_method="상환 계좌",
    )
    refund = expense(
        130,
        "2026-02-03",
        category_major="환불",
        merchant="환불 가맹점",
        payment_method="환불 카드",
    )
    account = LoanAccount(lender="은행", product_name="합성 대출")
    event = OneOffEvent(name="합성 구매 일회성")
    session.add_all([purchase, loan_payment, refund, account, event])
    await session.flush()
    session.add_all(
        [
            TransactionNatureOverride(
                transaction_id=purchase.id, adjustability="adjustable", source="user"
            ),
            OneOffEventMember(transaction_id=purchase.id, event_id=event.id),
            LoanTransactionLink(
                transaction_id=loan_payment.id,
                loan_account_id=account.id,
                repayment_type="principal",
            ),
            SettlementMatch(
                original_transaction_id=purchase.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=40,
            ),
            SettlementMatch(
                original_transaction_id=loan_payment.id,
                settlement_transaction_id=refund.id,
                status="user_confirmed",
                matched_amount=30,
            ),
        ]
    )
    await session.commit()

    dimensions = {
        "effective_category_major": "category_major",
        "effective_category_minor": "category_minor",
        "merchant": "merchant",
        "payment_form": "payment_form",
        "commitment_kind": "commitment_kind",
        "adjustability": "adjustability",
        "adjustability_source": "adjustability_source",
        "flow_row": "flow_row",
    }
    february = {"start_date": "2026-02-01", "end_date": "2026-02-28", "type": "지출"}
    for one_off, spend_scope, expected_categories in (
        ("include", "total", {"구매 대분류": -40, "대출": -30, "환불": -60}),
        ("include", "living", {"구매 대분류": -40, "환불": -60}),
        ("exclude", "total", {"대출": -30, "환불": -60}),
        ("exclude", "living", {"환불": -60}),
        ("only", "total", {"구매 대분류": -40}),
        ("only", "living", {"구매 대분류": -40}),
    ):
        basis = {"one_off": one_off, "spend_scope": spend_scope}
        cube_response = await client.get(
            "/api/v1/metrics/spend-cube",
            params={
                "start_period": "2026-02",
                "end_period": "2026-02",
                "group_by": ",".join(dimensions),
                **basis,
            },
            headers=api_headers,
        )
        assert cube_response.status_code == 200, cube_response.text
        rows = cube_response.json()["rows"]
        assert {
            r["effective_category_major"]: r["amount"] for r in rows
        } == expected_categories
        for cell in rows:
            params = {
                param: cell[dim] if cell[dim] is not None else ""
                for dim, param in dimensions.items()
            }
            assert await list_ids(client, **params, **basis, **february) == (
                [refund.id],
                cell["transaction_count"],
            )
        # The refund matches multiple groups but still only one posting row.
        assert await list_ids(client, **basis, **february) == ([refund.id], 1)

    # A split refund counts under each category but once for its type.
    summary = (
        await client.get(
            "/api/v1/transactions",
            params=february | {"one_off": "include", "include_summary": "true"},
            headers=api_headers,
        )
    ).json()["summary"]
    assert sum(r["transaction_count"] for r in summary["type_category_counts"]) == 3
    assert summary["type_counts"] == [{"type": "지출", "transaction_count": 1}]

    # A filter from the first allocation combined with a filter from the
    # second allocation or the refund's raw row must never match.
    for wrong_line in (
        {"category_minor": "원금"},
        {"adjustability_source": "fixed_loan"},
        {"adjustability": "protected"},
        {"commitment_kind": "loan"},
        {"flow_row": "undecided"},
        {"payment_method": "환불 카드"},
        {"payment_form": "committed"},
        {"one_off": "exclude"},
    ):
        assert await list_ids(
            client,
            spend_scope="total",
            merchant="구매 가맹점",
            **wrong_line,
            **february,
        ) == ([], 0)

    # Any single flow selector is enough to switch all field predicates to
    # the attributed line, even without explicit one-off or spend scope.
    for flow_selector in (
        {"flow_row": "ad_hoc_adjustable"},
        {"payment_form": "ad_hoc"},
        {"commitment_kind": ""},
        {"adjustability": "adjustable"},
        {"adjustability_source": "transaction"},
    ):
        assert await list_ids(
            client,
            **february,
            **flow_selector,
            category_major="구매 대분류",
            category_minor="",
            merchant="구매 가맹점",
        ) == ([refund.id], 1)
    assert await list_ids(
        client, **february, spend_scope="living", category_major="대출"
    ) == ([], 0)

    for one_off in ("only", True):
        assert await list_ids(
            client,
            **february,
            payment_method="구매 카드",
            one_off=one_off,
            one_off_event_id=event.id,
            category_major="구매 대분류",
        ) == ([refund.id], 1)
    assert await list_ids(
        client, **february, one_off=False, commitment_kind="loan"
    ) == ([refund.id], 1)
    assert await list_ids(
        client,
        start_date="2026-01-01",
        end_date="2026-01-31",
        category_major="구매 대분류",
        one_off_event_id=event.id,
    ) == ([purchase.id], 1)
    assert await list_ids(
        client, type="수입", one_off_event_id=event.id, category_major="구매 대분류"
    ) == ([], 0)
