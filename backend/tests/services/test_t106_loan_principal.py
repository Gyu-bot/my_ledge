"""T106 대출 원금 상환 transfer purpose on synthetic data only.

Interval (D0, D1] of ``build_net_worth_scenario`` already holds a loan-linked
원리금 (committed_loan), investment/savings/internal-move transfers and a loan
balance decrease read from the snapshots. These tests add voluntary principal
transfers on top and check that only the transfer breakdown changes.
"""

from datetime import date

import pytest

from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment
from app.models.transaction import Transaction
from net_worth_scenarios import D0, D1, D2, build_net_worth_scenario, tx

PURPOSES = "/api/v1/transfer-purposes"
RECONCILIATION = "/metrics/net-worth/reconciliation"
FLOW_FIELDS = (
    "income_total",
    "committed_loan_total",
    "committed_recurring_total",
    "committed_total",
    "total_outflow",
    "living_spend",
    "residual",
    "transfer_net",
    "transfer_activity_total",
)
PURPOSE_NETS = (
    "transfer_investment_net",
    "transfer_savings_net",
    "transfer_internal_move_net",
    "transfer_card_payment_net",
    "transfer_loan_principal_net",
    "transfer_undecided_net",
)


@pytest.fixture
def get(async_client, api_headers):
    async def request(path, **params):
        response = await async_client.get(
            "/api/v1" + path, params=params, headers=api_headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    return request


@pytest.fixture
def put_purpose(async_client, api_headers):
    async def request(transaction_id: int, purpose: str) -> None:
        response = await async_client.put(
            f"{PURPOSES}/transactions/{transaction_id}",
            json={"purpose": purpose},
            headers=api_headers,
        )
        assert response.status_code == 200, response.text
        assert response.json()["purpose"] == purpose

    return request


async def _month(get, period: str) -> dict:
    [month] = (
        await get("/metrics/monthly-flow", start_period=period, end_period=period)
    )["items"]
    return month


async def _reconcile(get, start: date = D0, end: date = D1) -> dict:
    return await get(
        RECONCILIATION, start_date=start.isoformat(), end_date=end.isoformat()
    )


def _assert_partition(month: dict) -> None:
    assert month["transfer_net"] == sum(month[name] for name in PURPOSE_NETS)
    rows = {row["row"]: row for row in month["transfer_rows"]}
    assert sum(row["signed_amount"] for row in rows.values()) == month["transfer_net"]
    principal = rows["transfer_loan_principal"]
    assert principal["label"] == "대출 원금 상환"
    assert principal["signed_amount"] == month["transfer_loan_principal_net"]
    assert principal["display_amount"] == month["transfer_loan_principal_amount"]
    assert all(
        row["display_amount"] is None
        for key, row in rows.items()
        if key != "transfer_loan_principal"
    )
    assert month["transfer_loan_principal_amount"] == max(
        month["transfer_loan_principal_sent_total"],
        month["transfer_loan_principal_received_total"],
    )
    assert month["transfer_loan_principal_net"] == (
        month["transfer_loan_principal_received_total"]
        - month["transfer_loan_principal_sent_total"]
    )


async def _add(db_session, *rows: Transaction) -> list[int]:
    db_session.add_all(rows)
    await db_session.commit()
    return [row.id for row in rows]


def _leg(day: date, amount: int, merchant: str) -> Transaction:
    return tx(day, amount, tx_type="이체", merchant=merchant, category="cat-transfer")


async def test_both_legs_show_once_and_change_nothing_else(
    get, put_purpose, async_client, api_headers, db_session
):
    scenario = await build_net_worth_scenario(db_session)
    # 마이너스통장 interest is an obligation (loan-linked 지출, 약정 지급).
    [interest] = await _add(
        db_session, tx(date(2026, 2, 20), -12_000, merchant="lender-a")
    )
    db_session.add(
        LoanTransactionLink(
            transaction_id=interest, loan_account_id=scenario.loan_account_id
        )
    )
    await db_session.commit()
    out_leg, in_leg = await _add(
        db_session,
        _leg(date(2026, 2, 15), -250_000, "overdraft-out"),
        _leg(date(2026, 2, 15), 250_000, "overdraft-in"),
    )
    # Baseline: the same two legs under an existing purpose.
    for leg in (out_leg, in_leg):
        await put_purpose(leg, "internal_move")
    month_before = await _month(get, "2026-02")
    recon_before = await _reconcile(get)

    await put_purpose(out_leg, "loan_principal")
    bulk = await async_client.put(
        f"{PURPOSES}/transactions/bulk",
        json={"purpose": "loan_principal", "transaction_ids": [in_leg]},
        headers=api_headers,
    )
    assert bulk.status_code == 200 and bulk.json()["changed_count"] == 1

    month = await _month(get, "2026-02")
    for field in FLOW_FIELDS:
        assert month[field] == month_before[field], field
    # The obligation stays where it was: 원리금 600,000 + interest 12,000.
    assert month["committed_loan_total"] == 612_000
    assert month["living_spend"] == month["total_outflow"] - 612_000
    # Signed net cancels; the display amount shows the repayment once.
    assert month["transfer_loan_principal_net"] == 0
    assert month["transfer_loan_principal_sent_total"] == 250_000
    assert month["transfer_loan_principal_received_total"] == 250_000
    assert month["transfer_loan_principal_amount"] == 250_000
    assert (
        month["transfer_internal_move_net"]
        == month_before["transfer_internal_move_net"]
    )
    _assert_partition(month)

    recon = await _reconcile(get)
    assert recon["flow"] == recon_before["flow"]
    assert recon["items"] == recon_before["items"]
    assert recon["items"]["loan_balance_decrease"] == 500_000
    transfers = recon["transfers"]
    assert transfers["loan_principal_net"] == 0
    assert transfers["loan_principal_amount"] == 250_000
    assert transfers["transfer_net"] == recon_before["transfers"]["transfer_net"]
    assert transfers["transfer_net"] == sum(
        transfers[name + "_net"]
        for name in (
            "investment",
            "savings",
            "internal_move",
            "card_payment",
            "loan_principal",
            "undecided",
        )
    )
    assert "loan_principal" in transfers["netting_rule"]


async def test_one_leg_only(get, put_purpose, async_client, api_headers, db_session):
    await build_net_worth_scenario(db_session)
    sent_only, received_only = await _add(
        db_session,
        _leg(date(2026, 2, 16), -150_000, "overdraft-out"),
        _leg(date(2026, 3, 16), 80_000, "overdraft-in"),
    )
    feb_before = await _month(get, "2026-02")
    mar_before = await _month(get, "2026-03")
    await put_purpose(sent_only, "loan_principal")
    rule = await async_client.post(
        f"{PURPOSES}/rules",
        json={
            "match_scope": "merchant",
            "merchant": "overdraft-in",
            "purpose": "loan_principal",
        },
        headers=api_headers,
    )
    assert rule.status_code == 201, rule.text
    assert rule.json()["matched_transfer_count"] == 1

    feb = await _month(get, "2026-02")
    assert feb["transfer_loan_principal_net"] == -150_000
    assert feb["transfer_loan_principal_amount"] == 150_000
    assert feb["transfer_loan_principal_received_total"] == 0
    mar = await _month(get, "2026-03")
    assert mar["transfer_loan_principal_net"] == 80_000
    assert mar["transfer_loan_principal_amount"] == 80_000
    assert mar["transfer_loan_principal_sent_total"] == 0
    for before, after in ((feb_before, feb), (mar_before, mar)):
        for field in FLOW_FIELDS:
            assert after[field] == before[field], field
        assert after["transfer_undecided_net"] == (
            before["transfer_undecided_net"] - after["transfer_loan_principal_net"]
        )
        _assert_partition(after)

    # Over a range the display amount is recomputed from the two sums; it is
    # not the sum of the monthly display amounts (legs are never paired).
    recon = await _reconcile(get, D0, D2)
    transfers = recon["transfers"]
    assert transfers["loan_principal_sent_total"] == 150_000
    assert transfers["loan_principal_received_total"] == 80_000
    assert transfers["loan_principal_amount"] == 150_000
    assert transfers["loan_principal_net"] == -70_000


async def test_repeated_same_amount_is_never_inferred(
    get, put_purpose, async_client, api_headers, db_session
):
    await build_net_worth_scenario(db_session)
    feb_leg, mar_leg, look_alike = await _add(
        db_session,
        _leg(date(2026, 2, 18), -100_000, "overdraft-out"),
        _leg(date(2026, 3, 18), -100_000, "overdraft-out"),
        # Same amount and day, different counterparty: must stay undecided.
        _leg(date(2026, 3, 18), -100_000, "other-bank"),
    )
    # Nothing is assigned until a human marks it.
    for period in ("2026-02", "2026-03"):
        month = await _month(get, period)
        assert month["transfer_loan_principal_amount"] == 0
    await put_purpose(feb_leg, "loan_principal")
    mar = await _month(get, "2026-03")
    assert mar["transfer_loan_principal_amount"] == 0  # no spread to the repeat
    listed = await get("/transfer-purposes/transactions", purpose="undecided")
    undecided_ids = {item["transaction_id"] for item in listed["items"]}
    assert {mar_leg, look_alike} <= undecided_ids

    rule = await async_client.post(
        f"{PURPOSES}/rules",
        json={
            "match_scope": "merchant",
            "merchant": "overdraft-out",
            "purpose": "loan_principal",
        },
        headers=api_headers,
    )
    assert rule.status_code == 201
    feb = await _month(get, "2026-02")
    mar = await _month(get, "2026-03")
    assert feb["transfer_loan_principal_amount"] == 100_000
    assert mar["transfer_loan_principal_amount"] == 100_000
    single = await get(f"/transfer-purposes/transactions/{look_alike}")
    assert single["purpose"] == "undecided"
    # The transaction-level mark keeps its source; the rule only adds the repeat.
    marked = await get(f"/transfer-purposes/transactions/{feb_leg}")
    assert marked["purpose_source"] == "transaction"
    _assert_partition(feb)
    _assert_partition(mar)


async def test_existing_purposes_and_recurring_obligations_regress(
    get, put_purpose, db_session
):
    await build_net_worth_scenario(db_session)
    commitment = RecurringCommitment(
        match_scope="merchant",
        merchant="overdraft-interest",
        category_major="cat-spend",
        label="interest",
        origin="user",
    )
    db_session.add(commitment)
    card_leg, principal_leg, _interest = await _add(
        db_session,
        _leg(date(2026, 2, 21), -90_000, "card-co"),
        _leg(date(2026, 2, 22), -40_000, "overdraft-out"),
        tx(date(2026, 2, 23), -7_000, merchant="overdraft-interest"),
    )
    await put_purpose(card_leg, "card_payment")
    before = await _month(get, "2026-02")
    await put_purpose(principal_leg, "loan_principal")
    month = await _month(get, "2026-02")
    for name in (
        "transfer_investment_net",
        "transfer_savings_net",
        "transfer_investment_savings_net",
        "transfer_internal_move_net",
        "transfer_card_payment_net",
        *FLOW_FIELDS,
    ):
        assert month[name] == before[name], name
    assert month["transfer_card_payment_net"] == -90_000
    assert month["transfer_investment_net"] == -1_000_000
    assert month["transfer_savings_net"] == -300_000
    # A recurring interest bundle stays an obligation (약정 지급).
    assert month["committed_recurring_total"] == 7_000
    assert month["transfer_loan_principal_amount"] == 40_000
    _assert_partition(month)

    stored = await get(f"/transfer-purposes/transactions/{principal_leg}")
    assert stored["transaction_purpose"] == "loan_principal"


async def test_unknown_purpose_is_rejected(async_client, api_headers, db_session):
    [leg] = await _add(db_session, _leg(D1, -10, "x"))
    response = await async_client.put(
        f"{PURPOSES}/transactions/{leg}",
        json={"purpose": "loan_principal_repayment"},
        headers=api_headers,
    )
    assert response.status_code == 422


@pytest.fixture
def rules_api(async_client, api_headers):
    async def request(method: str, status: int, rule_id: int | None = None, **json):
        response = await async_client.request(
            method,
            f"{PURPOSES}/rules" + (f"/{rule_id}" if rule_id else ""),
            json=json,
            headers=api_headers,
        )
        assert response.status_code == status, response.text
        return response.json()

    return request


async def test_sent_only_rule_leaves_reborrowing_out(get, rules_api, db_session):
    """One 마이너스통장 counterparty, repaid and borrowed again in one month."""
    await build_net_worth_scenario(db_session)
    repay, reborrow = await _add(
        db_session,
        _leg(date(2026, 2, 16), -100_000, "overdraft"),
        _leg(date(2026, 2, 17), 200_000, "overdraft"),
    )
    before = await _month(get, "2026-02")
    key = {"match_scope": "merchant", "merchant": "overdraft"}

    both = await rules_api("POST", 201, **key, purpose="loan_principal")
    assert both["direction"] == "any"  # omitted means both, as before
    assert both["matched_transfer_count"] == 2
    month = await _month(get, "2026-02")
    assert month["transfer_loan_principal_amount"] == 200_000  # re-borrowing inflates

    sent = await rules_api("PATCH", 200, both["id"], direction="sent")
    assert (sent["direction"], sent["purpose"]) == ("sent", "loan_principal")
    assert sent["matched_transfer_count"] == 1
    month = await _month(get, "2026-02")
    assert month["transfer_loan_principal_sent_total"] == 100_000
    assert month["transfer_loan_principal_received_total"] == 0
    assert month["transfer_loan_principal_amount"] == 100_000
    for field in FLOW_FIELDS:
        assert month[field] == before[field], field
    _assert_partition(month)
    marked = await get(f"/transfer-purposes/transactions/{repay}")
    assert (marked["purpose_source"], marked["rule_id"]) == (
        "rule_merchant",
        sent["id"],
    )
    left = await get(f"/transfer-purposes/transactions/{reborrow}")
    assert (left["purpose"], left["rule_id"]) == ("undecided", None)


async def test_direction_precedence_and_uniqueness(get, rules_api, db_session):
    await build_net_worth_scenario(db_session)
    sent_leg, received_leg = await _add(
        db_session,
        _leg(date(2026, 2, 16), -100_000, "overdraft"),
        _leg(date(2026, 2, 17), 200_000, "overdraft"),
    )

    async def purposes() -> tuple[str, str]:
        legs = [
            await get(f"/transfer-purposes/transactions/{leg}")
            for leg in (sent_leg, received_leg)
        ]
        return legs[0]["purpose"], legs[1]["purpose"]

    category = {"match_scope": "category", "category_major": "cat-transfer"}
    merchant = {"match_scope": "merchant", "merchant": "overdraft"}
    await rules_api("POST", 201, **category, purpose="savings")
    await rules_api("POST", 201, **category, purpose="investment", direction="received")
    # One direction applies before "any", even though it was created later.
    assert await purposes() == ("savings", "investment")
    general = await rules_api("POST", 201, **merchant, purpose="internal_move")
    # A merchant rule for both directions still beats a one-direction category rule.
    assert await purposes() == ("internal_move", "internal_move")
    sent = await rules_api(
        "POST", 201, **merchant, purpose="loan_principal", direction="sent"
    )
    assert await purposes() == ("loan_principal", "internal_move")

    # The key includes the direction.
    await rules_api("POST", 409, **merchant, purpose="savings", direction="sent")
    await rules_api("PATCH", 409, sent["id"], direction="any")
    await rules_api("PATCH", 422, sent["id"], direction=None)
    await rules_api("PATCH", 422, sent["id"], direction="outgoing")
    await rules_api("POST", 422, **merchant, purpose="savings", direction="both")
    await rules_api("PATCH", 200, general["id"], direction="received")
    assert await purposes() == ("loan_principal", "internal_move")
    listed = (await get("/transfer-purposes/rules"))["items"]
    assert {
        item["id"]: (item["direction"], item["matched_transfer_count"])
        for item in listed
        if item["merchant"] == "overdraft"
    } == {general["id"]: ("received", 1), sent["id"]: ("sent", 1)}
