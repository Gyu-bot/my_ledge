"""T069 PR3 candidate boundaries and human review using synthetic expenses."""

import json
from datetime import date, time
from hashlib import sha256

import pytest
from sqlalchemy import event, select

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_account import LoanAccount
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.recurring_candidate_review import RecurringCandidateReview
from app.models.transaction import Transaction
from app.services.recurring_candidate_service import list_renamed_candidates
from app.services.upload_review_service import finance_tables
from app.services.upload_rollback_service import scope_tables

BUNDLES = "/api/v1/nature/recurring-commitments"
CANDIDATES = f"{BUNDLES}/renamed-candidates"
OLD = "별빛나루 이전"
NEW = "별빛나루 새 이름"


def _tx(merchant, day, **kwargs):
    return Transaction(
        **(
            dict(
                date=day,
                time=time(12),
                type="지출",
                category_major="synthetic-category",
                merchant=merchant,
                description=merchant,
                amount=-1000,
                currency="KRW",
                payment_method="Synthetic Card",
            )
            | kwargs
        )
    )


async def _seed(db, *, dates=(date(2026, 1, 15), date(2026, 2, 15)), **kwargs):
    bundle = RecurringCommitment(
        **(
            dict(
                match_scope="merchant",
                merchant=OLD,
                category_major="synthetic-category",
                label="합성 정기 묶음",
                origin="user",
                cycle="monthly",
            )
            | kwargs
        )
    )
    history = [_tx(OLD, day) for day in dates]
    db.add_all([bundle, *history])
    await db.commit()
    return bundle, history


@pytest.mark.parametrize(
    ("overrides", "matches"),
    [
        ({"payment_method": "  synthetic\tCARD  "}, True),
        ({"payment_method": "synthetic-other"}, False),
        ({"payment_method": "  "}, False),
        ({"payment_method": None}, False),
        ({"amount": -900}, True),
        ({"amount": -1100}, True),
        ({"amount": -899}, False),
        ({"amount": -1101}, False),
        ({"amount": 1000}, False),  # Refund.
        ({"amount": 0}, False),
        ({"date": date(2026, 3, 10)}, True),
        ({"date": date(2026, 3, 20)}, True),
        ({"date": date(2026, 3, 9)}, False),
        ({"date": date(2026, 3, 21)}, False),
        ({"date": date(2026, 2, 16)}, False),  # Latest month already occupied.
        ({"date": date(2026, 1, 16)}, False),
        ({"type": "이체"}, False),
        ({"currency": "USD"}, False),
        ({"currency": "krw"}, True),
        ({"is_deleted": True}, False),
        ({"source_lifecycle_status": "superseded"}, False),
    ],
)
async def test_candidate_boundaries(db_session, overrides, matches):
    await _seed(db_session)
    day = overrides.get("date", date(2026, 3, 15))
    row = _tx(
        NEW, day, **{key: value for key, value in overrides.items() if key != "date"}
    )
    db_session.add(row)
    await db_session.commit()

    result = await list_renamed_candidates(db_session)
    assert [item.transaction_ids for item in result.items] == (
        [[row.id]] if matches else []
    )


@pytest.mark.parametrize(
    ("cycle", "dates", "end_date", "match_scope", "expected"),
    [
        (None, (date(2026, 1, 15), date(2026, 2, 15)), None, "merchant", True),
        (None, (date(2026, 2, 14), date(2026, 2, 15)), None, "merchant", False),
        ("monthly", (date(2026, 2, 14), date(2026, 2, 15)), None, "merchant", True),
        ("monthly", (date(2026, 2, 15),), None, "merchant", False),
        ("yearly", (date(2026, 1, 15), date(2026, 2, 15)), None, "merchant", False),
        ("n_times", (date(2026, 1, 15), date(2026, 2, 15)), None, "merchant", False),
        (
            "monthly",
            (date(2026, 1, 15), date(2026, 2, 15)),
            date(2026, 3, 14),
            "merchant",
            False,
        ),
        (
            "monthly",
            (date(2026, 1, 15), date(2026, 2, 15)),
            date(2026, 3, 15),
            "merchant",
            True,
        ),
        ("monthly", (date(2026, 1, 15), date(2026, 2, 15)), None, "category", False),
    ],
)
async def test_target_eligibility(
    db_session, cycle, dates, end_date, match_scope, expected
):
    await _seed(
        db_session, dates=dates, cycle=cycle, end_date=end_date, match_scope=match_scope
    )
    db_session.add(
        _tx(NEW, date(2026, 3, 15), category_major="synthetic-other-category")
    )
    await db_session.commit()
    assert bool((await list_renamed_candidates(db_session)).items) is expected


async def test_uses_dominant_payment_method_and_ignores_blank_method_and_refund(
    db_session,
):
    _, history = await _seed(db_session)
    history[0].payment_method = " "
    row = _tx(NEW, date(2026, 4, 15))
    db_session.add_all([row, _tx(OLD, date(2026, 3, 15), amount=1000)])
    await db_session.commit()
    assert (await list_renamed_candidates(db_session)).items == []

    history[0].payment_method = "Synthetic Card"
    db_session.add_all(
        [
            _tx(OLD, date(2026, 3, 15), payment_method="Synthetic Other"),
            _tx("합성 다른 결제", date(2026, 4, 15), payment_method="Synthetic Other"),
        ]
    )
    await db_session.commit()
    [result] = (await list_renamed_candidates(db_session)).items
    assert result.transaction_ids == [row.id]
    assert result.evidence.reference_payment_method == "Synthetic Card"


async def test_month_end_grouping_key_and_evidence(db_session):
    bundle, _ = await _seed(db_session, dates=(date(2026, 1, 30), date(2026, 3, 30)))
    apr = _tx(NEW, date(2026, 4, 1), amount=-950)
    may = _tx("별빛나루  새 이름 ", date(2026, 5, 1), amount=-1000)
    too_far = _tx("합성 차이 초과", date(2026, 4, 5))
    db_session.add_all([apr, may, too_far])
    await db_session.commit()
    [candidate] = (await list_renamed_candidates(db_session)).items
    expected = sha256(
        json.dumps([bundle.id, "synthetic card", NEW], ensure_ascii=False).encode()
    ).hexdigest()
    assert candidate.candidate_key == expected
    assert candidate.transaction_ids == [may.id, apr.id]
    assert candidate.commitment_name == "합성 정기 묶음"
    assert [item.amount for item in candidate.transactions] == [-1000, -950]
    assert candidate.evidence.model_dump(exclude={"summary"}) == {
        "match_basis": "similar_name",
        "match_basis_label": "거래처 이름이 이어짐",
        "reference_payment_method": "Synthetic Card",
        "reference_amount_median": 1000,
        "candidate_amount_median": 975,
        "amount_diff_pct": -2.5,
        "reference_day_of_month": 30,
        "max_day_diff": 2,
        "last_member_date": date(2026, 3, 30),
        "observed_count": 2,
    }
    assert "후보 거래 2건" in candidate.evidence.summary


async def test_month_end_median_and_short_month_wrap(db_session):
    await _seed(db_session, dates=(date(2025, 12, 1), date(2026, 1, 31)))
    feb = _tx(NEW, date(2026, 2, 23))  # 31st clips to Feb 28, exactly five days.
    mar = _tx(NEW, date(2026, 3, 1))
    too_far = _tx(NEW, date(2026, 2, 22))
    db_session.add_all([feb, mar, too_far])
    await db_session.commit()
    [candidate] = (await list_renamed_candidates(db_session)).items
    assert candidate.transaction_ids == [mar.id, feb.id]
    assert candidate.evidence.reference_day_of_month == 31.5
    assert candidate.evidence.max_day_diff == 5


@pytest.mark.parametrize("mode", ["prefix", "contains"])
async def test_ignores_resolved_excluded_linked_and_same_rule_transactions(
    db_session,
    mode,
):
    await _seed(db_session, merchant_match=mode)
    await _seed(db_session, merchant="합성 다른 묶음", dates=(), cycle="yearly")
    lender = LoanAccount(lender="synthetic-lender", product_name="synthetic-loan")
    plan = InstallmentPlan(
        display_name="synthetic-plan",
        merchant="synthetic-plan",
        total_installments=2,
        monthly_amount=1000,
        first_payment_date=date(2026, 3, 15),
    )
    group = OneOffEvent(name="synthetic-event")
    valid, linked, excluded, loan, installment, one_off, same_prefix = [
        _tx(name, date(2026, 3, 15))
        for name in (
            NEW,
            "합성 다른 묶음",
            "합성 제외",
            "합성 대출",
            "합성 할부",
            "합성 일회성",
            "별빛나루이전 접미" if mode == "prefix" else "새 표기 별빛나루이전 접미",
        )
    ]
    # Same merchant rule but different category means it isn't resolved by the rule.
    same_prefix.category_major_user = "synthetic-other-category"
    db_session.add_all(
        [
            lender,
            plan,
            group,
            valid,
            linked,
            excluded,
            loan,
            installment,
            one_off,
            same_prefix,
        ]
    )
    await db_session.flush()
    db_session.add_all(
        [
            TransactionNatureOverride(
                transaction_id=excluded.id,
                excluded_from_commitments=True,
                source="user",
            ),
            LoanTransactionLink(transaction_id=loan.id, loan_account_id=lender.id),
            InstallmentTransactionLink(
                transaction_id=installment.id,
                installment_plan_id=plan.id,
                installment_number=1,
            ),
            OneOffEventMember(transaction_id=one_off.id, event_id=group.id),
        ]
    )
    await db_session.commit()

    [candidate] = (await list_renamed_candidates(db_session)).items
    assert candidate.transaction_ids == [valid.id]


async def test_discovery_emits_only_selects_even_with_unflushed_changes(
    async_client, api_headers, db_session
):
    await _seed(db_session)
    row = _tx(NEW, date(2026, 3, 15))
    db_session.add(row)
    await db_session.commit()
    pending_rule = RecurringCommitment(
        match_scope="merchant",
        merchant=NEW,
        category_major="synthetic-category",
        origin="user",
    )
    db_session.add(pending_rule)
    engine = db_session.bind.sync_engine
    statements = []

    def capture(_conn, _cursor, sql, *_args):
        statements.append(sql)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = await async_client.get(CANDIDATES, headers=api_headers)
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert response.status_code == 200, response.text
    assert response.json()["items"][0]["transaction_ids"] == [row.id]
    assert statements and all(
        sql.lstrip().upper().startswith("SELECT ") for sql in statements
    )
    assert pending_rule in db_session.new
    await db_session.rollback()
    assert (await db_session.scalars(select(RecurringCandidateReview))).all() == []
    assert (await db_session.scalars(select(TransactionNatureOverride))).all() == []
    assert len((await db_session.scalars(select(RecurringCommitment))).all()) == 1


async def test_review_dismiss_reupload_restore_and_accept(
    async_client, api_headers, db_session
):
    bundle, _ = await _seed(db_session)
    row = _tx(NEW, date(2026, 3, 15))
    db_session.add(row)
    await db_session.commit()

    async def get(**params):
        response = await async_client.get(
            CANDIDATES, params=params, headers=api_headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    [item] = (await get(commitment_id=bundle.id))["items"]
    key = item["candidate_key"]
    assert await get(commitment_id=bundle.id + 1) == {"items": [], "dismissed_count": 0}

    async def review(status):
        response = await async_client.put(
            f"{CANDIDATES}/{key}/review",
            headers=api_headers,
            json={"commitment_id": bundle.id, "review_status": status},
        )
        assert response.status_code == 200, response.text
        assert response.json() == {
            "candidate_key": key,
            "commitment_id": bundle.id,
            "review_status": status,
        }

    await review("dismissed")
    await review("dismissed")
    assert await get() == {"items": [], "dismissed_count": 1}
    old_id = row.id
    row.is_deleted = True
    replacement = _tx("  별빛나루 새 이름", row.date)
    db_session.add(replacement)
    await db_session.commit()
    assert replacement.id != old_id
    dismissed = await get(include_dismissed=True)
    assert dismissed["dismissed_count"] == 1
    [after_reupload] = dismissed["items"]
    assert after_reupload["candidate_key"] == key
    assert after_reupload["review_status"] == "dismissed"
    assert after_reupload["transaction_ids"] == [replacement.id]
    assert (
        await db_session.get(RecurringCandidateReview, key)
    ).commitment_id == bundle.id

    await review("pending")
    await review("pending")
    assert await db_session.get(RecurringCandidateReview, key) is None
    assert (await get())["items"][0]["review_status"] == "pending"
    replacement_id = replacement.id
    batch = f"{BUNDLES}/{bundle.id}/members"
    rejected = await async_client.post(
        batch,
        headers=api_headers,
        json={"transaction_ids": [replacement_id, 9999]},
    )
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["rejections"] == [
        {"transaction_id": 9999, "reason": "not_found"}
    ]
    assert (await get())["items"][0]["transaction_ids"] == [replacement_id]
    accepted = await async_client.post(
        batch,
        headers=api_headers,
        json={"transaction_ids": [replacement_id]},
    )
    assert accepted.status_code == 204, accepted.text
    assert await get(include_dismissed=True) == {"items": [], "dismissed_count": 0}
    members = await async_client.get(batch, headers=api_headers)
    assert members.json()["members"][0]["commitment_match"] == "explicit"
    assert members.json()["members"][0]["transaction_id"] == replacement_id


async def test_contract_validation(async_client, api_headers, db_session):
    key = "a" * 64
    url = f"{CANDIDATES}/{key}/review"
    request = {"commitment_id": 1, "review_status": "dismissed"}
    assert (await async_client.get(CANDIDATES)).status_code == 401
    assert (await async_client.put(url, json=request)).status_code == 401
    assert (
        await async_client.put(url, json=request, headers=api_headers)
    ).status_code == 404
    assert (
        await async_client.get(
            CANDIDATES, params={"unknown": True}, headers=api_headers
        )
    ).status_code == 422
    assert (
        await async_client.put(url, json=request | {"other": True}, headers=api_headers)
    ).status_code == 422
    assert (
        await async_client.put(
            url, json=request | {"review_status": "accepted"}, headers=api_headers
        )
    ).status_code == 422
    assert (
        await async_client.put(
            f"{CANDIDATES}/bad-key/review", json=request, headers=api_headers
        )
    ).status_code == 422

    bundle, _ = await _seed(db_session)
    assert (
        await async_client.put(
            url, json=request | {"commitment_id": bundle.id}, headers=api_headers
        )
    ).status_code == 404


def test_review_table_follows_installment_review_upload_scope():
    for tables in (finance_tables(), scope_tables()):
        names = [table.name for table in tables]
        assert "installment_candidate_reviews" in names
        assert "recurring_candidate_reviews" in names
    assert names.index("recurring_commitments") < names.index(
        "recurring_candidate_reviews"
    )


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("별빛나루(주)", "주식회사 별빛-나루", True),
        ("GalaxyMist, Inc.", "(galaxy mist) 온라인", True),
        ("달내음", "달내음새벽", True),
        ("주식회사 달내음 서쪽나루점", "바다꽃 서쪽나루점", False),
        ("가상결제대행사 (달내음)", "가상결제대행사 (바다꽃)", False),
        # 표시가 없는 대행사 이름은 앞뒤 위치나 구분자에 관계없이 제외한다.
        ("KG이니시스 달내음상점", "KG이니시스 파도꽃집", False),
        ("달내음상점 이니시스", "파도꽃집 이니시스", False),
        ("KG Inicis_달내음상점", "KG Inicis_파도꽃집", False),
        ("달내음상점(페이코)", "파도꽃집(페이코)", False),
        ("PAYCO*달내음상점", "PAYCO*파도꽃집", False),
        ("KG모빌리언스 달내음상점", "KG모빌리언스 파도꽃집", False),
        ("달내음상점(KG Mobilians)", "파도꽃집(KG Mobilians)", False),
        ("NHN KCP 달내음상점", "NHN KCP 파도꽃집", False),
        ("NHNKCP_달내음상점", "NHNKCP_파도꽃집", False),
        ("달내음상점 스마트로", "파도꽃집 스마트로", False),
        ("Smartro_달내음상점", "Smartro_파도꽃집", False),
        ("달내음상점(헥토파이낸셜)", "파도꽃집(헥토파이낸셜)", False),
        ("Hecto Financial 달내음상점", "Hecto Financial 파도꽃집", False),
        ("KG이니시스 달내음상점", "달내음상점", True),
        ("PAYCO*달내음상점", "NHN KCP 달내음상점", True),
        ("KG Inicis_달내음상점", "달내음상점(스마트로)", True),
        ("NebulaPG * Lunar", "NebulaPG * Solar", False),
        ("은하결제 PG (달내음)", "은하결제 PG (바다꽃)", False),
        ("(주) 달빛 음식", "달빛 바다꽃", False),
        ("AB-99", "AB-45", False),
        ("LUNARMIST *SUBSCR", "SOLARWIND SUBSCRIPTION", False),
        ("달내음 코리아", "바다꽃 코리아", False),
        ("달내음 가상나루-PG", "바다꽃 가상나루-PG", False),
        ("달내음 가상나루 페이", "바다꽃 가상나루 페이", False),
        ("별빛나루 강남역 1호점", "파도바다 강남역 1호점", False),
        ("달내음 가상나루-PG", "달내음 물결바다 페이", True),
        ("별빛나루 강남역 1호점", "별빛나루 2호점", True),
        ("별빛나루 구독료", "별빛나루 결제대행사", True),
        ("CloudWave", "CloudWave Payments", True),
        ("별빛나루", "별빛나루 지점", True),
        # 짧은 상호는 비교할 수 없을 뿐, 함께 적힌 대행사·지점이 근거가 되지 않는다.
        ("나비 가상나루-PG", "파도 가상나루-PG", False),
        ("가상나루 페이 (나비)", "가상나루 페이 (파도)", False),
        ("나비 강남역 1호점", "파도 강남역 1호점", False),
        ("나비 강남역 지점", "파도 강남역 지점", False),
        ("달내음 강남역 본점", "바다꽃 강남역 본점", False),
        ("나비 서쪽나루점", "파도 서쪽나루점", False),
        ("가상나루-PG", "가상나루 페이 1234", False),
        ("가상나루_PG_달내음", "가상나루_PG_바다꽃", False),
        ("가상나루_페이_달내음", "가상나루_페이_바다꽃", False),
        ("달내음 가상나루 페이먼트", "바다꽃 가상나루 페이먼트", False),
        ("달내음 강남역 직영점", "바다꽃 강남역 직영점", False),
        ("달내음 강남역-직영점", "바다꽃 강남역-직영점", False),
        ("파도상점 강남역점", "바다서점 강남역점", False),
        ("나비 가상나루(PG)", "파도 가상나루(PG)", False),
        ("나비 가상나루*PG", "파도 가상나루*PG", False),
        ("나비 가상나루페이(PG)", "나비 가상나루-PG", False),
        ("Lunar 1호점", "Lunar 제2호점", True),
        ("강남역 지점", "강남역 본점", False),
        ("Lunar GangnamBranch", "Solar GangnamBranch", False),
        ("달내음 강남역Branch", "바다꽃 강남역Branch", False),
        ("파도상점 강남역지점", "파도상점 홍대입구지점", True),
        ("달내음 가상나루페이(PG)", "달내음 은하수페이(PG)", True),
        ("가상나루_PG_달내음", "달내음", True),
        ("달내음 강남역 본점", "달내음", True),
        ("파도상점", "파도상점 정기결제", True),
        ("파도상점", "바다상점", False),
    ],
)
def test_name_evidence(old, new, expected):
    from app.services.recurring_candidate_service import _similar_name

    assert _similar_name(old, new) is expected
    assert _similar_name(new, old) is expected


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("달내음", "바다꽃"),
        ("나비", "파도"),
        ("파도상점", "바다서점"),
        ("Lunar", "Solar"),
    ],
)
@pytest.mark.parametrize("separator", [" ", "-", "_", "*", "/", ".", " - "])
def test_shared_place_or_processor_is_never_name_evidence(old, new, separator):
    from app.services.recurring_candidate_service import _similar_name

    branches = [
        separator.join(["강남역", mark])
        for mark in ("지점", "본점", "직영점", "1호점", "제2호점", "branch")
    ]
    processors = [
        separator.join(["가상나루", mark])
        for mark in ("PG", "페이", "페이먼츠", "페이먼트", "결제대행사", "payments")
    ]
    shared = [*branches, *processors, "강남역점", "강남1호점", "가상나루(PG)"]
    shared += ["가상나루페이", f"{branches[0]} {processors[0]}"]
    for tail in shared:
        name = separator.join([old, tail]), separator.join([new, tail])
        assert not _similar_name(*name), name
        assert not _similar_name(*reversed(name)), name
        if len(old) > 2:  # 두 글자 상호는 비교하지 않는다.
            assert _similar_name(old, name[0]), name
            assert _similar_name(name[0], old), name
    for tail in processors:
        name = f"{tail}{separator}{old}", f"{tail}{separator}{new}"
        assert not _similar_name(*name), name
        assert not _similar_name(*reversed(name)), name


@pytest.mark.parametrize(
    "pattern", ["{} {}", "{}-{}", "{}_{}", "{}*{}", "{}/{}", "{}.{}", "{}({})"]
)
def test_attached_and_repeated_markers_preserve_only_the_brand(pattern):
    from app.services.recurring_candidate_service import _similar_name

    join = pattern.format

    def check(old, new, expected):
        assert _similar_name(old, new) is expected, (old, new)
        assert _similar_name(new, old) is expected, (new, old)

    for mark in ("지점", "본점", "직영점", "1호점", "Branch"):
        for old, new, place in (
            ("Lunar", "Solar", "Gangnam"),
            ("달내음", "바다꽃", "강남역"),
        ):
            check(join(old, place + mark), join(new, place + mark), False)
        check(
            join("파도상점", "강남역" + mark), join("파도상점", "홍대입구" + mark), True
        )
        check(
            join("파도상점", join("강남역", mark)),
            join("파도상점", join("홍대입구", mark)),
            True,
        )

    for suffix in ("{}페이(PG)", join("{}페이", "PG"), join(join("{}", "페이"), "PG")):
        old = join("달내음", suffix.format("가상나루"))
        check(old, join("바다꽃", suffix.format("가상나루")), False)
        check(old, join("달내음", suffix.format("은하수")), True)


@pytest.mark.parametrize(
    ("case", "expected"),
    [
        ("consecutive", True),
        ("one", False),
        ("skipped_start", False),
        ("gap", False),
        ("too_expensive", False),
        ("old_expense", False),
        ("other_method", False),
        ("outside_day", False),
        ("duplicate", False),
        ("other_category", False),
        ("other_minor", False),
        ("uncategorized", True),
        ("override", True),
        ("deleted_history", True),
        ("linked_history", False),
    ],
)
async def test_continuation_uses_all_effective_expenses(db_session, case, expected):
    await _seed(db_session, dates=(date(2025, 10, 15), date(2025, 11, 15)))
    merchant = "바다꽃"
    first = _tx(merchant, date(2025, 12, 15), amount=-1050)
    second = _tx(merchant, date(2026, 1, 15), amount=-950)
    rows = [first, second]
    if case == "one":
        rows.pop()
    if case == "skipped_start":
        first.date, second.date = date(2026, 1, 15), date(2026, 2, 15)
    if case == "gap":
        second.date = date(2026, 2, 15)
    if case == "too_expensive":
        second.amount = -1051
    if case in ("old_expense", "deleted_history", "linked_history"):
        rows.append(
            _tx(
                "  바다꽃 ",
                date(2025, 11, 15),
                payment_method=None,
                amount=-30,
                is_deleted=case == "deleted_history",
            )
        )
    if case in ("other_method", "outside_day", "duplicate"):
        rows.append(
            _tx(
                merchant,
                date(2025, 12, 1 if case == "outside_day" else 14),
                payment_method="Other"
                if case == "other_method"
                else first.payment_method,
            )
        )
    if case == "other_category":
        second.category_major_user = "unrelated"
    if case == "other_minor":
        second.category_minor_user = "changed"
    if case == "uncategorized":
        second.category_major_user = "미분류"
    if case == "override":
        second.category_major = "other"
        second.category_major_user = "synthetic-category"
    db_session.add_all(rows)
    if case == "linked_history":
        await db_session.flush()
        db_session.add(
            TransactionNatureOverride(
                transaction_id=rows[-1].id,
                source="user",
                excluded_from_commitments=True,
            )
        )
    await db_session.commit()
    items = (await list_renamed_candidates(db_session)).items
    assert bool(items) == expected
    if expected:
        [item] = items
        assert item.evidence.match_basis == "continued_monthly"
        assert item.evidence.match_basis_label in item.evidence.summary
        assert item.transaction_ids == [second.id, first.id]


@pytest.mark.parametrize("tie_breaker", ["name", "amount", "day", "id"])
async def test_assignment_precedes_filter_and_review(
    db_session, async_client, api_headers, tie_breaker
):
    first, history = await _seed(db_session)
    first.merchant = "달내음" if tie_breaker == "name" else OLD
    for row in history:
        row.merchant = first.merchant
        if tie_breaker == "amount":
            row.amount = -1010
        if tie_breaker == "day":
            row.date = row.date.replace(day=13)
    second, history2 = await _seed(db_session, merchant="별빛나루 약정")
    for row in history2:
        row.merchant = second.merchant
        if tie_breaker == "name":
            row.amount = -1050
    db_session.add_all([_tx(NEW, date(2026, month, 15)) for month in (3, 4)])
    await db_session.commit()
    winner, loser = (first, second) if tie_breaker == "id" else (second, first)
    [item] = (await list_renamed_candidates(db_session)).items
    assert item.commitment_id == winner.id
    assert (
        await list_renamed_candidates(db_session, commitment_id=winner.id)
    ).items == [item]
    assert not (await list_renamed_candidates(db_session, commitment_id=loser.id)).items
    for bundle_id, code in ((loser.id, 404), (winner.id, 200)):
        key = sha256(
            json.dumps([bundle_id, "synthetic card", NEW], ensure_ascii=False).encode()
        ).hexdigest()
        response = await async_client.put(
            f"{CANDIDATES}/{key}/review",
            headers=api_headers,
            json={"commitment_id": bundle_id, "review_status": "dismissed"},
        )
        assert response.status_code == code
    assert not (await list_renamed_candidates(db_session)).items
