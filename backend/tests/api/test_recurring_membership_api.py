"""T069 PR1 membership writes and their canonical read effects (synthetic)."""

from datetime import date, time

import pytest
from sqlalchemy import select

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.transaction import Transaction
from app.services.metric_views import TRANSACTION_NATURE_VIEW

BASE = "/api/v1/nature"
BUNDLES = f"{BASE}/recurring-commitments"


def _tx(merchant, **values):
    fields = dict(
        date=date(2026, 2, 10),
        time=time(12),
        type="지출",
        category_major="synthetic-category",
        merchant=merchant,
        description=f"{merchant}-source",
        amount=-121,
        currency="KRW",
        payment_method="synthetic-card",
    )
    return Transaction(**(fields | values))


def _bundle(merchant=None, *, prefix=False, **values):
    fields = dict(
        match_scope="merchant" if merchant is not None else "category",
        merchant=merchant,
        merchant_match="prefix" if prefix else "exact",
        category_major="synthetic-category",
        origin="user",
    )
    return RecurringCommitment(**(fields | values))


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("GET", "/recurring-commitments/1/members", None),
        ("POST", "/recurring-commitments/1/members", {"transaction_ids": [1]}),
        ("POST", "/recurring-commitments/1/members/remove", {"transaction_ids": [1]}),
        ("POST", "/recurring-commitments/1/members/restore", {"transaction_ids": [1]}),
        ("PUT", "/transactions/1/commitment", {"mode": "rule"}),
    ],
)
async def test_membership_routes_require_key(async_client, method, path, payload):
    assert (
        await async_client.request(method, BASE + path, json=payload)
    ).status_code == 401


async def test_request_validation_and_missing_commitment(async_client, api_headers):
    for invalid in (
        {"transaction_ids": []},
        {"transaction_ids": [1, 1]},
        {"transaction_ids": [0]},
        {"transaction_ids": [1], "extra": True},
    ):
        result = await async_client.post(
            f"{BUNDLES}/1/members", headers=api_headers, json=invalid
        )
        assert result.status_code == 422
    for invalid in (
        {"mode": "explicit"},
        {"mode": "rule", "commitment_id": 1},
        {"mode": "excluded", "extra": True},
        {"mode": "maybe"},
    ):
        result = await async_client.put(
            f"{BASE}/transactions/1/commitment", headers=api_headers, json=invalid
        )
        assert result.status_code == 422
    assert (
        await async_client.get(f"{BUNDLES}/1/members", headers=api_headers)
    ).status_code == 404
    assert (
        await async_client.post(
            f"{BUNDLES}/1/members", headers=api_headers, json={"transaction_ids": [1]}
        )
    ).status_code == 404


async def test_members_match_view_overlap_priority_and_global_exclusion(
    async_client, api_headers, db_session
):
    category = _bundle()
    short = _bundle("sample", prefix=True)
    long = _bundle(
        "Sample X", prefix=True, start_date=date(2026, 2, 1), end_date=date(2026, 2, 28)
    )
    exact = _bundle("Sample X exact")
    exact_tx = _tx(
        "Sample X exact",
        category_major="synthetic-import",
        category_major_user="synthetic-category",
    )
    prefix_tx = _tx("sample x next", currency="krw")
    before = _tx("sample x next", date=date(2026, 1, 31))
    after = _tx(
        "synthetic-renamed", date=date(2026, 3, 1), category_major="synthetic-other"
    )
    one_off = _tx("sample x next", date=date(2026, 2, 15))
    deleted = _tx("sample x deleted", is_deleted=True)
    event = OneOffEvent(name="synthetic-event")
    db_session.add_all(
        [
            category,
            short,
            long,
            exact,
            exact_tx,
            prefix_tx,
            before,
            after,
            one_off,
            deleted,
            event,
        ]
    )
    await db_session.flush()
    db_session.add(OneOffEventMember(transaction_id=one_off.id, event_id=event.id))
    await db_session.commit()
    path = f"{BUNDLES}/{long.id}/members"

    async def write(action, *tx_ids):
        response = await async_client.post(
            path + action, headers=api_headers, json={"transaction_ids": tx_ids}
        )
        assert response.status_code == 204, response.text

    async def inspect_members():
        response = await async_client.get(path, headers=api_headers)
        assert response.status_code == 200, response.text
        return response.json()

    async def explain(tx_id):
        response = await async_client.get(
            f"{BASE}/transactions/{tx_id}", headers=api_headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    await write("", before.id, after.id)
    body = await inspect_members()
    members = {item["transaction_id"]: item for item in body["members"]}
    assert set(members) == {before.id, after.id, prefix_tx.id, one_off.id}
    assert members[before.id]["outside_period"] and members[after.id]["outside_period"]
    assert members[before.id]["commitment_match"] == "explicit"
    assert members[prefix_tx.id]["commitment_match"] == "rule"
    assert not members[prefix_tx.id]["outside_period"]
    assert not members[one_off.id]["membership_eligible"]  # keep view parity
    assert members[before.id]["description"] == before.description
    assert members[before.id]["amount"] == before.amount
    assert members[before.id]["payment_method"] == before.payment_method
    assert members[prefix_tx.id]["effective_category_major"] == "synthetic-category"
    nature = TRANSACTION_NATURE_VIEW
    rows = dict(
        (
            await db_session.execute(
                select(nature.c.transaction_id, nature.c.commitment_match).where(
                    nature.c.recurring_commitment_id == long.id
                )
            )
        ).all()
    )
    assert rows == {
        tx_id: member["commitment_match"] for tx_id, member in members.items()
    }
    listing = (await async_client.get(BUNDLES, headers=api_headers)).json()["items"]
    assert (
        next(item for item in listing if item["id"] == long.id)[
            "member_transaction_count"
        ]
        == body["member_transaction_count"]
        == len(rows)
    )
    assert body["overlap_count"] == 2
    assert {
        item["transaction_id"]: (item["rule_winner_id"], item["resolved_commitment_id"])
        for item in body["overlaps"]
    } == {prefix_tx.id: (long.id, long.id), exact_tx.id: (exact.id, exact.id)}
    explained = await explain(exact_tx.id)
    assert [match["id"] for match in explained["matching_rule_commitments"]] == [
        exact.id,
        long.id,
        short.id,
        category.id,
    ]
    explained = await explain(before.id)
    assert explained["membership_mode"] == "explicit" and explained["outside_period"]
    assert explained["explicit_commitment_id"] == long.id

    await write("/remove", prefix_tx.id, before.id, after.id)
    body = await inspect_members()
    assert body["excluded_count"] == 1
    assert [item["transaction_id"] for item in body["excluded"]] == [prefix_tx.id]
    assert (await explain(prefix_tx.id))["membership_mode"] == "excluded"
    assert (await explain(before.id))["commitment"]["id"] == short.id
    assert (await explain(after.id))["commitment"] is None
    prefix_overlap = next(
        item for item in body["overlaps"] if item["transaction_id"] == prefix_tx.id
    )
    assert prefix_overlap["rule_winner_id"] == long.id
    assert prefix_overlap["resolved_commitment_id"] is None
    # Restore from the losing category's excluded list; exact/prefix/category
    # precedence still selects the long prefix, not the route's bundle.
    restored = await async_client.post(
        f"{BUNDLES}/{category.id}/members/restore",
        headers=api_headers,
        json={"transaction_ids": [prefix_tx.id]},
    )
    assert restored.status_code == 204, restored.text
    assert (await explain(prefix_tx.id))["commitment"]["id"] == long.id
    assert (await inspect_members())["excluded_count"] == 0


async def test_contains_priority_literal_text_and_user_controls(
    async_client, api_headers, db_session
):
    category = _bundle()
    short = _bundle("pl", merchant_match="contains")
    long = _bundle("P lAn", merchant_match="contains", start_date=date(2026, 2, 1))
    tie = _bundle("PLAN", merchant_match="contains", start_date=date(2026, 2, 1))
    prefix = _bundle("AB", prefix=True)
    exact = _bundle("ab plan 01")
    wildcard = _bundle("%_", merchant_match="contains")
    rows = [
        _tx("ab plan 01"),
        _tx("ab plan 02"),
        _tx(
            "card P\t L\naN 03",
            category_major="other",
            category_major_user="synthetic-category",
        ),
        _tx("card Plan 04", date=date(2026, 1, 31)),
        _tx("card %_ 05"),
        _tx("card %% 06"),
        _tx("card Plan 07", category_minor="other"),
    ]
    db_session.add_all([category, short, long, tie, prefix, exact, wildcard, *rows])
    await db_session.commit()
    nature = TRANSACTION_NATURE_VIEW
    selected = await db_session.scalars(
        select(nature.c.recurring_commitment_id).order_by(nature.c.transaction_id)
    )
    assert selected.all() == [
        exact.id,
        prefix.id,
        long.id,
        short.id,
        wildcard.id,
        category.id,
        None,
    ]

    async def explain(tx):
        response = await async_client.get(
            f"{BASE}/transactions/{tx.id}", headers=api_headers
        )
        assert response.status_code == 200
        return response.json()

    matches = (await explain(rows[0]))["matching_rule_commitments"]
    assert [item["id"] for item in matches] == [
        exact.id,
        prefix.id,
        long.id,
        tie.id,
        short.id,
        category.id,
    ]
    assert matches[2]["merchant_match"] == "contains"

    for action, mode, expected in [
        ("", "explicit", long.id),
        ("/remove", "excluded", None),
        ("/restore", "rule", exact.id),
    ]:
        result = await async_client.post(
            f"{BUNDLES}/{long.id}/members{action}",
            headers=api_headers,
            json={"transaction_ids": [rows[0].id]},
        )
        assert result.status_code == 204, result.text
        detail = await explain(rows[0])
        assert detail["membership_mode"] == mode
        assert (detail["commitment"] or {}).get("id") == expected


async def test_contains_rule_create_edit_and_validation(
    async_client, api_headers, db_session
):
    db_session.add(_tx("abc 월구독 10"))
    await db_session.commit()
    payload = {
        "match_scope": "merchant",
        "merchant_match": "contains",
        "category_major": "synthetic-category",
    }
    for invalid in [
        {"merchant": " 가 "},
        {"merchant": "  "},
        {"match_scope": "category"},
    ]:
        assert (
            await async_client.post(
                BUNDLES, headers=api_headers, json=payload | invalid
            )
        ).status_code == 422
    response = await async_client.post(
        BUNDLES, headers=api_headers, json=payload | {"merchant": "월 구독"}
    )
    assert response.status_code == 201, response.text
    bundle = response.json()
    assert (
        bundle["merchant_match"] == "contains"
        and bundle["member_transaction_count"] == 1
    )
    path = f"{BUNDLES}/{bundle['id']}"
    assert (
        await async_client.patch(path, headers=api_headers, json={"merchant": "x"})
    ).status_code == 422
    edit = await async_client.patch(
        path, headers=api_headers, json={"merchant_match": "exact"}
    )
    assert edit.status_code == 200
    assert edit.json()["member_transaction_count"] == 0
    assert (
        await async_client.patch(
            path, headers=api_headers, json={"merchant_match": "contains"}
        )
    ).json()["member_transaction_count"] == 1


async def test_bulk_rejects_all_ineligible_rows_without_writes(
    async_client, api_headers, db_session
):
    bundle = _bundle()
    valid = _tx("sample-x")
    loan_tx, installment_tx, event_tx = (_tx(f"sample-{i}") for i in range(3))
    income = _tx("sample-income", type="수입")
    foreign = _tx("sample-foreign", currency="USD")
    deleted = _tx("sample-deleted", is_deleted=True)
    superseded = _tx("sample-superseded", source_lifecycle_status="superseded")
    merged = _tx("sample-merged")
    replaced = _tx("sample-replaced")
    loan = LoanAccount(lender="synthetic-lender", product_name="synthetic-loan")
    plan = InstallmentPlan(
        display_name="synthetic-plan",
        merchant="synthetic-installment",
        total_installments=2,
        monthly_amount=121,
        first_payment_date=date(2026, 2, 1),
    )
    event = OneOffEvent(name="synthetic-event")
    db_session.add_all(
        [
            bundle,
            valid,
            loan_tx,
            installment_tx,
            event_tx,
            income,
            foreign,
            deleted,
            superseded,
            merged,
            replaced,
            loan,
            plan,
            event,
        ]
    )
    await db_session.flush()
    merged.merged_into_id = valid.id
    replaced.superseded_by_transaction_id = valid.id
    db_session.add_all(
        [
            LoanTransactionLink(transaction_id=loan_tx.id, loan_account_id=loan.id),
            InstallmentTransactionLink(
                transaction_id=installment_tx.id,
                installment_plan_id=plan.id,
                installment_number=1,
            ),
            OneOffEventMember(transaction_id=event_tx.id, event_id=event.id),
        ]
    )
    await db_session.commit()
    expected = {
        loan_tx.id: "loan_linked",
        installment_tx.id: "installment_linked",
        event_tx.id: "one_off_member",
        income.id: "not_expense",
        foreign.id: "not_krw",
        deleted.id: "inactive",
        superseded.id: "inactive",
        merged.id: "inactive",
        replaced.id: "inactive",
        999999: "not_found",
    }
    valid_id = valid.id
    path = f"{BUNDLES}/{bundle.id}/members"
    response = await async_client.post(
        path, headers=api_headers, json={"transaction_ids": [valid_id, *expected]}
    )
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == {
        "code": "recurring_membership_rejected",
        "rejections": [
            {"transaction_id": tx_id, "reason": reason}
            for tx_id, reason in expected.items()
        ],
    }
    assert (await db_session.scalars(select(TransactionNatureOverride))).all() == []
    # A remove/restore request must also reject the whole batch if an otherwise
    # eligible target is not currently a member/exclusion of the route's bundle.
    unrelated = _tx("sample-unrelated", category_major="synthetic-other")
    db_session.add(unrelated)
    await db_session.commit()
    unrelated_id = unrelated.id
    response = await async_client.post(
        path + "/remove",
        headers=api_headers,
        json={"transaction_ids": [valid_id, unrelated_id]},
    )
    assert response.json()["detail"]["rejections"][0]["reason"] == "not_member"
    assert (await db_session.scalars(select(TransactionNatureOverride))).all() == []
    assert (
        await async_client.post(
            path + "/remove", headers=api_headers, json={"transaction_ids": [valid_id]}
        )
    ).status_code == 204
    response = await async_client.post(
        path + "/restore",
        headers=api_headers,
        json={"transaction_ids": [valid_id, unrelated_id]},
    )
    assert (
        response.json()["detail"]["rejections"][0]["reason"] == "not_excluded_for_rule"
    )
    row = await db_session.get(TransactionNatureOverride, valid_id)
    assert row is not None and row.excluded_from_commitments
    event_id = next(
        tx_id for tx_id, reason in expected.items() if reason == "one_off_member"
    )
    response = await async_client.put(
        f"{BASE}/transactions/{event_id}/commitment",
        headers=api_headers,
        json={"mode": "excluded"},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["rejections"][0]["reason"] == "one_off_member"


async def test_single_membership_modes_preserve_other_overrides_and_refresh_reads(
    async_client, api_headers, db_session
):
    bundle = _bundle("synthetic-before", adjustability="protected")
    candidate = _tx("synthetic-renamed", date=date(2026, 2, 28))
    db_session.add_all(
        [
            bundle,
            candidate,
            _tx("synthetic-period-start", date=date(2026, 2, 1), amount=-5),
        ]
    )
    await db_session.flush()
    db_session.add(
        TransactionNatureOverride(
            transaction_id=candidate.id,
            adjustability="adjustable",
            necessity_conflict=True,
            installment_link_unconfirmed=True,
            source="migration",
        )
    )
    await db_session.commit()
    path = f"{BASE}/transactions/{candidate.id}/commitment"

    async def verify_read(amount, count):
        flow = await async_client.get(
            "/api/v1/read/monthly-flow?start_period=2026-02&end_period=2026-02",
            headers=api_headers,
        )
        assert flow.status_code == 200, flow.text
        row = flow.json()["data"]["items"][0]
        assert row["committed_recurring_total"] == amount
        assert row["ad_hoc_adjustable_total"] == -candidate.amount - amount
        commitments = await async_client.get(
            "/api/v1/read/commitments?period=2026-02", headers=api_headers
        )
        assert commitments.status_code == 200, commitments.text
        bundle_row = next(
            item
            for item in commitments.json()["data"]["items"]
            if item["source_id"] == bundle.id
        )
        assert bundle_row["observation"]["observed_transaction_count"] == count
        assert bundle_row["observation"]["observed_amount"] == amount

    await verify_read(0, 0)
    for mode, fields, amount in [
        ("explicit", {"commitment_id": bundle.id}, -candidate.amount),
        ("excluded", {}, 0),
        ("rule", {}, 0),
    ]:
        response = await async_client.put(
            path, headers=api_headers, json={"mode": mode, **fields}
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["membership_mode"] == mode
        assert body["excluded_from_commitments"] == (mode == "excluded")
        assert body["levels"]["transaction"] == "adjustable"
        assert body["necessity_conflict"] and body["installment_link_unconfirmed"]
        assert body["override_source"] == "migration"
        await verify_read(amount, int(bool(amount)))
