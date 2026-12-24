from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset_snapshot import AssetSnapshot
from app.models.loan import Loan
from app.models.loan_account import LoanAccount
from app.schemas.asset import LoanRepaymentMetadataPatchRequest, SnapshotComparisonMode
from app.services import assets_service


async def _seed_asset_snapshot(
    db_session: AsyncSession,
    *,
    snapshot_date: date,
    asset_total: str,
    liability_total: str,
) -> None:
    db_session.add_all(
        [
            AssetSnapshot(
                snapshot_date=snapshot_date,
                side="asset",
                category="현금",
                product_name=f"asset-{snapshot_date.isoformat()}",
                amount=Decimal(asset_total),
            ),
            AssetSnapshot(
                snapshot_date=snapshot_date,
                side="liability",
                category="부채",
                product_name=f"liability-{snapshot_date.isoformat()}",
                amount=Decimal(liability_total),
            ),
        ]
    )
    await db_session.commit()


async def test_get_asset_snapshot_comparison_uses_latest_available_pair_and_partial_label(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(assets_service, "_today", lambda: date(2026, 4, 8))
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 3, 31),
        asset_total="1000.00",
        liability_total="200.00",
    )
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 4, 7),
        asset_total="1300.00",
        liability_total="250.00",
    )

    result = await assets_service.get_asset_snapshot_comparison(db_session)

    assert (
        result.comparison_mode
        == SnapshotComparisonMode.LATEST_AVAILABLE_VS_PREVIOUS_AVAILABLE
    )
    assert result.current.snapshot_date == date(2026, 4, 7)
    assert result.baseline is not None
    assert result.baseline.snapshot_date == date(2026, 3, 31)
    assert result.comparison_days == 7
    assert result.is_partial is True
    assert result.is_stale is False
    assert result.can_compare is True
    assert result.comparison_label == "부분 기간"
    assert result.delta is not None
    assert result.delta.asset_total == Decimal("300.00")
    assert result.delta.liability_total == Decimal("50.00")
    assert result.delta.net_worth == Decimal("250.00")
    assert result.delta.asset_total_pct == 0.3
    assert result.delta.liability_total_pct == 0.25
    assert result.delta.net_worth_pct == 0.3125


async def test_get_asset_snapshot_comparison_uses_closed_month_pair_when_requested(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(assets_service, "_today", lambda: date(2026, 4, 8))
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 2, 28),
        asset_total="900.00",
        liability_total="300.00",
    )
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 3, 31),
        asset_total="1000.00",
        liability_total="200.00",
    )
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 4, 7),
        asset_total="1300.00",
        liability_total="250.00",
    )

    result = await assets_service.get_asset_snapshot_comparison(
        db_session,
        comparison_mode=SnapshotComparisonMode.LAST_CLOSED_MONTH_VS_PREVIOUS_CLOSED_MONTH,
    )

    assert (
        result.comparison_mode
        == SnapshotComparisonMode.LAST_CLOSED_MONTH_VS_PREVIOUS_CLOSED_MONTH
    )
    assert result.current.snapshot_date == date(2026, 3, 31)
    assert result.baseline is not None
    assert result.baseline.snapshot_date == date(2026, 2, 28)
    assert result.comparison_days == 31
    assert result.is_partial is False
    assert result.is_stale is False
    assert result.can_compare is True
    assert result.comparison_label == "마감월 기준"


async def test_get_asset_snapshot_comparison_marks_stale_snapshot_based_on_today_threshold(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 1, 31),
        asset_total="900.00",
        liability_total="300.00",
    )
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 2, 28),
        asset_total="1000.00",
        liability_total="200.00",
    )

    monkeypatch.setattr(assets_service, "_today", lambda: date(2026, 4, 20))

    result = await assets_service.get_asset_snapshot_comparison(db_session)

    assert result.current.snapshot_date == date(2026, 2, 28)
    assert result.is_stale is True
    assert result.comparison_label == "최신 스냅샷 기준 / stale snapshot"


async def test_get_asset_snapshot_comparison_returns_latest_state_only_when_baseline_is_missing(
    db_session: AsyncSession,
) -> None:
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 4, 7),
        asset_total="1300.00",
        liability_total="250.00",
    )

    result = await assets_service.get_asset_snapshot_comparison(db_session)

    assert result.current.snapshot_date == date(2026, 4, 7)
    assert result.baseline is None
    assert result.delta is None
    assert result.comparison_days is None
    assert result.can_compare is False
    assert result.comparison_label == "비교 기준 부족"


async def test_get_asset_snapshot_comparison_supports_selected_snapshot_pair(
    db_session: AsyncSession,
) -> None:
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 3, 24),
        asset_total="950.00",
        liability_total="250.00",
    )
    await _seed_asset_snapshot(
        db_session,
        snapshot_date=date(2026, 4, 7),
        asset_total="1300.00",
        liability_total="250.00",
    )

    result = await assets_service.get_asset_snapshot_comparison(
        db_session,
        comparison_mode=SnapshotComparisonMode.SELECTED_SNAPSHOT_VS_BASELINE_SNAPSHOT,
        snapshot_date=date(2026, 4, 7),
        baseline_snapshot_date=date(2026, 3, 24),
    )

    assert (
        result.comparison_mode
        == SnapshotComparisonMode.SELECTED_SNAPSHOT_VS_BASELINE_SNAPSHOT
    )
    assert result.current.snapshot_date == date(2026, 4, 7)
    assert result.baseline is not None
    assert result.baseline.snapshot_date == date(2026, 3, 24)
    assert result.comparison_days == 14
    assert result.can_compare is True


async def test_get_asset_liability_health_reports_liquidity_and_debt_burden(
    db_session: AsyncSession,
) -> None:
    db_session.add_all(
        [
            AssetSnapshot(
                snapshot_date=date(2026, 4, 30),
                side="asset",
                category="예금",
                product_name="생활비 통장",
                amount=Decimal("3000000.00"),
            ),
            AssetSnapshot(
                snapshot_date=date(2026, 4, 30),
                side="asset",
                category="부동산",
                product_name="전세보증금",
                amount=Decimal("10000000.00"),
                liquidity_tier="locked",
                is_cash_equivalent=False,
            ),
            AssetSnapshot(
                snapshot_date=date(2026, 4, 30),
                side="liability",
                category="대출",
                product_name="주담대",
                amount=Decimal("5000000.00"),
            ),
            Loan(
                snapshot_date=date(2026, 4, 30),
                lender="국민은행",
                product_name="주담대",
                principal=Decimal("6000000.00"),
                balance=Decimal("5000000.00"),
                monthly_payment=Decimal("500000.00"),
            ),
        ]
    )
    await db_session.commit()

    result = await assets_service.get_asset_liability_health(
        db_session,
        monthly_required_spend=Decimal("1000000.00"),
        monthly_income=Decimal("4000000.00"),
    )

    assert result.snapshot_date == date(2026, 4, 30)
    assert result.cash_equivalent_total == Decimal("3000000.00")
    assert result.emergency_fund_months == 3.0
    assert result.monthly_debt_payment == Decimal("500000.00")
    assert result.debt_payment_ratio == 0.125
    assert result.debt_to_asset_ratio == 0.3846


async def test_net_worth_and_liquidity_exclude_negative_asset_rows(
    db_session: AsyncSession,
) -> None:
    db_session.add_all(
        [
            AssetSnapshot(
                snapshot_date=date(2026, 5, 31),
                side="asset",
                category="자유입출금",
                product_name="생활비 통장",
                amount=Decimal("310099.00"),
            ),
            AssetSnapshot(
                snapshot_date=date(2026, 5, 31),
                side="asset",
                category="자유입출금",
                product_name="마이너스통장",
                amount=Decimal("-5000000.00"),
            ),
            AssetSnapshot(
                snapshot_date=date(2026, 5, 31),
                side="asset",
                category="예금",
                product_name="청약 통장",
                amount=Decimal("1000000.00"),
            ),
            AssetSnapshot(
                snapshot_date=date(2026, 5, 31),
                side="liability",
                category="대출",
                product_name="마이너스통장 대출",
                amount=Decimal("5000000.00"),
            ),
        ]
    )
    await db_session.commit()

    breakdown = await assets_service.get_net_worth_breakdown(db_session)
    health = await assets_service.get_asset_liability_health(
        db_session,
        monthly_required_spend=Decimal("1000000.00"),
    )

    assert breakdown.asset_total == Decimal("1310099.00")
    assert breakdown.negative_asset_excluded_total == Decimal("-5000000.00")
    assert breakdown.liability_total == Decimal("5000000.00")
    assert breakdown.net_worth == Decimal("-3689901.00")
    assert breakdown.liability_items
    assert (
        sum(item.amount for item in breakdown.liability_items)
        == breakdown.liability_total
    )
    assert health.asset_total == breakdown.asset_total
    assert health.cash_equivalent_total == Decimal("310099.00")
    assert health.emergency_fund_months == 0.310099
    assert "negative_asset_rows_excluded" in health.assumptions


async def test_patch_loan_repayment_metadata_marks_manual_sources(
    db_session: AsyncSession,
) -> None:
    loan = Loan(
        snapshot_date=date(2026, 5, 31),
        lender="국민은행",
        product_name="주담대",
        balance=Decimal("100000000.00"),
    )
    db_session.add(loan)
    await db_session.commit()

    response = await assets_service.patch_loan_repayment_metadata(
        db_session,
        loan.id,
        LoanRepaymentMetadataPatchRequest(
            monthly_payment=Decimal("650000.00"),
            repayment_method="principal_interest",
        ),
    )

    assert response.monthly_payment == Decimal("650000.00")
    assert response.repayment_method == "principal_interest"
    assert response.monthly_payment_source == "manual"
    assert response.repayment_method_source == "manual"


async def test_get_loan_summary_derives_repayment_method_from_loan_account_kind(
    db_session: AsyncSession,
) -> None:
    db_session.add_all(
        [
            LoanAccount(
                lender="국민은행",
                product_name="우리집 주담대",
                loan_kind="equal_principal",
            ),
            Loan(
                snapshot_date=date(2026, 5, 31),
                lender="국민은행",
                product_name="우리집 주담대",
                principal=Decimal("100000000.00"),
                balance=Decimal("90000000.00"),
            ),
        ]
    )
    await db_session.commit()

    response = await assets_service.get_loan_summary(db_session, None)

    assert len(response.items) == 1
    assert response.items[0].loan_kind == "equal_principal"
    assert response.items[0].repayment_method == "principal_equal"
    assert response.items[0].repayment_method_source == "derived_from_loan_account"


async def test_get_loan_summary_excludes_user_hidden_accounts(
    db_session: AsyncSession,
) -> None:
    db_session.add_all(
        [
            LoanAccount(
                lender="종료은행",
                product_name="완납대출",
                is_hidden=True,
            ),
            Loan(
                snapshot_date=date(2026, 5, 31),
                lender="종료은행",
                product_name="완납대출",
                balance=Decimal("0.00"),
                principal=Decimal("0.00"),
            ),
            Loan(
                snapshot_date=date(2026, 5, 31),
                lender="국민은행",
                product_name="활성대출",
                balance=Decimal("90000000.00"),
                principal=Decimal("100000000.00"),
            ),
        ]
    )
    await db_session.commit()

    response = await assets_service.get_loan_summary(db_session, None)

    assert [item.product_name for item in response.items] == ["활성대출"]
    assert response.excluded_historical_count == 1
    assert response.totals.balance == Decimal("90000000.00")


async def test_get_loan_summary_keeps_manual_repayment_method_over_account_kind(
    db_session: AsyncSession,
) -> None:
    db_session.add_all(
        [
            LoanAccount(
                lender="국민은행",
                product_name="우리집 주담대",
                loan_kind="equal_principal",
            ),
            Loan(
                snapshot_date=date(2026, 5, 31),
                lender="국민은행",
                product_name="우리집 주담대",
                balance=Decimal("90000000.00"),
                repayment_method="principal_interest",
                repayment_method_source="manual",
            ),
        ]
    )
    await db_session.commit()

    response = await assets_service.get_loan_summary(db_session, None)

    assert response.items[0].loan_kind == "equal_principal"
    assert response.items[0].repayment_method == "principal_interest"
    assert response.items[0].repayment_method_source == "manual"
