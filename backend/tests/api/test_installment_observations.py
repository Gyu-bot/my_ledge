"""T083. Plan dates and completion never hide an actual linked payment."""

from datetime import date, time

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.nature_axes import TransactionNatureOverride
from app.models.transaction import Transaction


async def test_installment_observation_preserves_history_and_only_warns_when_due(
    async_client: AsyncClient, db_session: AsyncSession, api_headers: dict[str, str]
):
    def plan(name: str, status: str, merchant: str = "상점", count: int = 2):
        return InstallmentPlan(
            display_name=name,
            merchant=merchant,
            first_payment_date=date(2031, 5, 10),
            total_installments=count,
            monthly_amount=20_000,
            status=status,
        )

    done = plan("완료", "completed")
    db_session.add_all(
        [
            done,
            plan("중단", "cancelled"),
            plan("확인 필요", "active"),
            plan("마지막 회차", "active", "다른 상점"),
            plan("장기", "active", "또 다른 상점", 12),
        ]
    )
    linked, flagged, latest = [
        Transaction(
            date=date(2031, month, 10),
            time=time(12),
            merchant="상점",
            description="테스트 거래",
            type="지출",
            category_major="기타",
            amount=-20_000,
        )
        for month in (5, 6, 8)
    ]
    db_session.add_all([linked, flagged, latest])
    await db_session.flush()
    db_session.add_all(
        [
            InstallmentTransactionLink(
                transaction_id=linked.id,
                installment_plan_id=done.id,
                installment_number=1,
            ),
            TransactionNatureOverride(
                transaction_id=flagged.id,
                installment_link_unconfirmed=True,
                source="user",
            ),
        ]
    )
    await db_session.commit()

    async def observations(period: str):
        response = await async_client.get(
            "/api/v1/read/commitments", headers=api_headers, params={"period": period}
        )
        assert response.status_code == 200, response.text
        data = response.json()["data"]
        items = {item["name"]: item["observation"] for item in data["items"]}
        assert (
            sum(obs["observed_amount"] for obs in items.values())
            == data["totals"]["observed_committed_total"]
        )
        return items

    may = await observations("2031-05")
    assert may["완료"]["state"] == "observed"
    assert may["완료"]["observed_amount"] == 20_000
    assert may["완료"]["transaction_ids"] == [linked.id]

    june = await observations("2031-06")
    for name in ("완료", "중단"):
        assert june[name]["state"] == "not_expected"
        assert june[name]["reason"] == "commitment_inactive"
        assert not june[name]["transaction_ids"]
    assert june["확인 필요"]["state"] == "unlinked_transaction_present"
    assert june["확인 필요"]["transaction_ids"] == [flagged.id]
    assert june["마지막 회차"]["state"] == "expected_not_observed"

    # No July transactions. The ledger cannot tell us whether a payment was
    # made, but the recorded dates can still rule out a scheduled installment.
    july = await observations("2031-07")
    assert july["마지막 회차"]["state"] == "not_expected"
    assert july["마지막 회차"]["reason"] == "outside_commitment_dates"
    assert july["장기"]["state"] == "not_determinable"
    assert july["장기"]["reason"] == "period_without_transactions"
