"""Round trip 0052 and carry exclusions to an import replacement on PostgreSQL."""

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.installment_plan import InstallmentPlan
from app.schemas.installment import InstallmentPlanExclusionRequest
from app.services.installment_exclusion_service import (
    review_installment_plan_exclusion,
)
from app.services.upload_apply_service import _move_transaction_relationships

scratch_url = helpers.scratch_url
BEFORE = "20261224_0051"
AFTER = "20261225_0052"
ROWS = text(
    "SELECT transaction_id, installment_plan_id FROM installment_plan_exclusions ORDER BY 1, 2"
)


def test_exclusions_round_trip_and_follow_a_replacement(scratch_url: str):
    async def exercise():
        engine = create_async_engine(scratch_url)
        try:
            async with AsyncSession(engine, expire_on_commit=False) as db:
                db.add_all(
                    [
                        helpers._tx("synthetic", -300, helpers.JAN, id=1),
                        helpers._tx("synthetic", -300, helpers.JAN, id=2),
                        *(
                            InstallmentPlan(
                                id=plan_id,
                                display_name=f"plan {plan_id}",
                                merchant="synthetic",
                                total_installments=3,
                                monthly_amount=300,
                                first_payment_date=helpers.JAN,
                            )
                            for plan_id in (1, 2)
                        ),
                    ]
                )
                await db.commit()
                for plan_id in (1, 2):
                    result = await review_installment_plan_exclusion(
                        db,
                        InstallmentPlanExclusionRequest(
                            action="exclude",
                            transaction_id=1,
                            installment_plan_id=plan_id,
                        ),
                    )
                    assert result.updated == 1
                await _move_transaction_relationships(
                    db, old_transaction_id=1, new_transaction_id=2
                )
                await db.commit()
                assert [tuple(r) for r in await db.execute(ROWS)] == [(2, 1), (2, 2)]
                await db.execute(text("DELETE FROM transactions WHERE id = 2"))
                await db.commit()
                assert (await db.execute(ROWS)).all() == []
        finally:
            await engine.dispose()

    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise())
    helpers._alembic(scratch_url, "downgrade", BEFORE)
    helpers._alembic(scratch_url, "upgrade", "head")
