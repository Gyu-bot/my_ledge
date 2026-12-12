from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import AsyncMock

from app.models.asset_snapshot import AssetSnapshot
from app.models.investment import Investment
from app.services import upload_rollback_service

DAY = date(2026, 8, 31)
URL = "/api/v1/assets/snapshots"
PATCH_URL = f"{URL}/toss-group/liquidity"


def asset(name, amount="100", category="투자성 자산", day=DAY, **metadata):
    return AssetSnapshot(
        snapshot_date=day,
        side="asset",
        category=category,
        product_name=name,
        amount=Decimal(amount),
        **metadata,
    )


def holding(name, amount="100", broker="토스증권", kind="주식", day=DAY):
    return Investment(
        snapshot_date=day,
        broker=broker,
        product_name=name,
        market_value=Decimal(amount) if amount is not None else None,
        product_type=kind,
    )


async def snapshots(client):
    response = await client.get(URL)
    assert response.status_code == 200
    return response.json()


async def seed_group(db, client):
    db.add_all(
        [
            asset("A", is_cash_equivalent=True),
            holding("A"),
            asset("B", "250.70", is_cash_equivalent=False, liquidity_tier="illiquid"),
            holding("B", "250.70", broker="토스 증권", kind="ETF"),
            asset("C"),
            holding("C", broker="다른증권"),
        ]
    )
    await db.commit()
    return await snapshots(client)


def patch_payload(snapshot, **changes):
    group = snapshot["toss_group"]
    return {
        "snapshot_date": group["snapshot_date"],
        "asset_ids": group["asset_ids"],
        "revision": group["revision"],
        "changes": changes,
    }


async def test_group_excludes_uncertain_or_ineligible_rows(async_client, db_session):
    assert (await snapshots(async_client))["toss_group"] is None
    db_session.add_all(
        [
            asset("동명"),
            holding("동명"),
            holding("동명", broker="타사"),
            asset("중복"),
            asset("중복 (2)"),
            holding("중복"),
            holding("중복 (2)"),
            asset("예수금"),
            holding("예수금", kind="예수금"),
            asset("다른 종류", category="예금"),
            holding("다른 종류"),
            asset("시점 차이"),
            holding("시점 차이", day=DAY - timedelta(days=1)),
            asset("금액 차이"),
            holding("금액 차이", amount="100.01"),
            asset("금액 없음"),
            holding("금액 없음", amount=None),
            asset("음수", "-1"),
            holding("음수", "-1"),
            asset("이름"),
            holding("이 름"),
        ]
    )
    await db_session.commit()
    assert (await snapshots(async_client))["toss_group"] is None
    data = await seed_group(db_session, async_client)
    group = data["toss_group"]
    assert group["snapshot_date"] == DAY.isoformat()
    assert Decimal(group["amount"]) == Decimal("350.70")
    assert len(data["asset_items"]) == 13
    assert group["asset_ids"] == [
        a["id"] for a in data["asset_items"] if a["product_name"] in ("A", "B")
    ]


async def test_authenticated_atomic_patch_keeps_totals_and_omitted_fields(
    db_session, async_client, api_headers, monkeypatch
):
    data = await seed_group(db_session, async_client)
    payload = patch_payload(data, liquidity_tier="near_liquid")
    lock = AsyncMock()
    monkeypatch.setattr(upload_rollback_service, "lock", lock)
    assert (await async_client.patch(PATCH_URL, json=payload)).status_code == 401
    lock.assert_not_awaited()
    saved = await async_client.patch(PATCH_URL, json=payload, headers=api_headers)
    assert saved.status_code == 200
    assert saved.json() == {"updated_count": 2}
    lock.assert_awaited_once_with(db_session)
    now = await snapshots(async_client)
    assert now["items"] == data["items"]
    a, b, c = now["asset_items"]
    assert a["liquidity_tier"] == b["liquidity_tier"] == "near_liquid"
    assert a["is_cash_equivalent"] is True
    assert b["is_cash_equivalent"] is False
    assert c == data["asset_items"][2]
    reset = patch_payload(now, liquidity_tier=None, is_cash_equivalent=None)
    assert (
        await async_client.patch(PATCH_URL, json=reset, headers=api_headers)
    ).status_code == 200
    final = await snapshots(async_client)
    assert final["items"] == data["items"]
    assert all(
        a["liquidity_tier"] is None and a["is_cash_equivalent"] is None
        for a in final["asset_items"]
    )


async def test_bulk_rejects_stale_membership_or_metadata_before_any_write(
    db_session, async_client, api_headers
):
    original = await seed_group(db_session, async_client)
    payload = patch_payload(original, is_cash_equivalent=False)
    first, second = payload["asset_ids"]
    other = original["asset_items"][-1]["id"]
    for extra, status in [
        ({"changes": {}}, 422),
        ({"changes": {"amount": "0"}}, 422),
        ({"changes": {"is_cash_equivalent": "false"}}, 422),
        ({"asset_ids": [first, first]}, 422),
        ({"asset_ids": [first]}, 409),
        ({"asset_ids": [first, second, other]}, 409),
        ({"snapshot_date": "2026-08-01"}, 409),
        ({"revision": "0" * 64}, 409),
    ]:
        response = await async_client.patch(
            PATCH_URL, json=payload | extra, headers=api_headers
        )
        assert response.status_code == status
    assert (await snapshots(async_client)) == original

    # A per-row update after opening the group must survive a stale group edit.
    edited = await async_client.patch(
        f"{URL}/{second}/liquidity",
        json={"is_cash_equivalent": True},
        headers=api_headers,
    )
    assert edited.status_code == 200
    modified = await snapshots(async_client)
    assert (
        await async_client.patch(PATCH_URL, json=payload, headers=api_headers)
    ).status_code == 409
    assert (await snapshots(async_client)) == modified

    db_session.add_all([asset("D"), holding("D")])
    await db_session.commit()
    payload = patch_payload(modified, liquidity_tier="immediate")
    expanded = await snapshots(async_client)
    assert (
        await async_client.patch(PATCH_URL, json=payload, headers=api_headers)
    ).status_code == 409
    assert (await snapshots(async_client)) == expanded

    db_session.add(asset("새 날짜", day=DAY + timedelta(days=1)))
    await db_session.commit()
    payload = patch_payload(expanded, liquidity_tier="immediate")
    assert (
        await async_client.patch(PATCH_URL, json=payload, headers=api_headers)
    ).status_code == 409
    assert (await snapshots(async_client))["toss_group"] is None
