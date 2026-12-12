"""The displayed decision explains emergency-fund totals without storing overrides."""

from datetime import date
from decimal import Decimal

from sqlalchemy import select

from app.models.asset_snapshot import AssetSnapshot
from app.services.net_worth_views import NET_WORTH_SNAPSHOTS_VIEW


async def test_cash_assessment_agrees_with_emergency_fund_and_cleanup(
    async_client, db_session, api_headers
):
    cases = [
        # name, category, amount, tier, stored flag, decision, basis
        ("예금계좌", "예금", 1, None, None, True, "asset_category"),
        ("my cma", "기타", 2, None, None, True, "product_name"),
        ("청약 통장", "예금", 4, None, None, False, "locked_name"),
        ("보험", "기타", 8, "immediate", None, True, "liquidity_tier"),
        ("예금통장", "예금", 16, "near_liquid", None, False, "liquidity_tier"),
        ("기타", "기타", 32, None, None, None, "unknown"),
        ("장기", "연금", 64, "illiquid", True, True, "manual"),
        ("직접 제외", "현금", 128, None, False, False, "manual"),
        ("마이너스", "예금", -256, "immediate", True, False, "excluded_amount"),
        (
            "설정 충돌",
            "현금",
            512,
            "immediate",
            False,
            True,
            "immediate_with_manual_exclusion",
        ),
    ]
    for name, category, amount, tier, flag, _, _ in cases:
        db_session.add(
            AssetSnapshot(
                snapshot_date=date(2026, 9, 30),
                side="asset",
                product_name=name,
                category=category,
                amount=amount,
                liquidity_tier=tier,
                is_cash_equivalent=flag,
            )
        )
    await db_session.commit()

    response = await async_client.get("/api/v1/assets/snapshots")
    rows = {row["product_name"]: row for row in response.json()["asset_items"]}
    for name, _, _, _, flag, decision, basis in cases:
        assert rows[name]["is_cash_equivalent"] is flag
        assert rows[name]["cash_equivalent_effective"] is decision
        assert rows[name]["cash_equivalent_basis"] == basis
    observed = sum(
        Decimal(row["amount"])
        for row in rows.values()
        if row["cash_equivalent_effective"]
    )
    assert (
        observed
        == await db_session.scalar(select(NET_WORTH_SNAPSHOTS_VIEW.c.cash_like_total))
        == 587
    )

    async def pending():
        result = await async_client.get(
            "/api/v1/read/hygiene-summary", headers=api_headers
        )
        return next(
            item
            for item in result.json()["data"]["items"]
            if item["key"] == "asset_liquidity_metadata_missing"
        )

    issue = await pending()
    assert (issue["count"], issue["amount"]) == (5, 167)
    url = f"/api/v1/assets/snapshots/{rows['기타']['id']}/liquidity"
    changed = await async_client.patch(
        url, headers=api_headers, json={"liquidity_tier": "near_liquid"}
    )
    assert changed.json()["is_cash_equivalent"] is None
    assert changed.json()["cash_equivalent_effective"] is False
    assert changed.json()["cash_equivalent_basis"] == "liquidity_tier"
    assert (await pending())["count"] == 4
