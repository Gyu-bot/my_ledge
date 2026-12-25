"""Round trip 0049 with an existing flag and a replacement on PostgreSQL."""

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.installment_plan_exclusion import InstallmentPlanExclusion
from app.models.nature_axes import TransactionNatureOverride
from app.schemas.installment import InstallmentCompletionReviewRequest
from app.services.installment_completion_service import review_installment_completion
from app.services.monthly_projection_service import _load_expense_lines
from app.services.upload_apply_service import _move_transaction_relationships

scratch_url = helpers.scratch_url
BEFORE = "20261208_0048"
AFTER = "20261212_0049"


def test_completion_and_replacement_round_trip(scratch_url: str):
    async def exercise(step):
        engine = create_async_engine(scratch_url)
        try:
            if step == "seed":
                # 현재 코드가 읽는 T098(0052) 표를 옛 스키마에 빈 채로 준비한다.
                async with engine.begin() as connection:
                    await connection.run_sync(InstallmentPlanExclusion.__table__.create)
            async with AsyncSession(engine, expire_on_commit=False) as db:
                if step == "seed":
                    tx = helpers._tx("synthetic", -300, helpers.JAN, id=1)
                    db.add(tx)
                    await db.flush()
                    db.add(
                        TransactionNatureOverride(
                            transaction_id=1,
                            source="migration",
                            installment_link_unconfirmed=True,
                        )
                    )
                    await db.commit()
                if step == "review":
                    await review_installment_completion(
                        db,
                        InstallmentCompletionReviewRequest(
                            action="complete", transaction_ids=[1]
                        ),
                    )
                    [line] = await _load_expense_lines(db, helpers.JAN, helpers.FEB)
                    assert (
                        line["installment_completed"] and line["mapping_note"] is None
                    )
                    assert line["amount"] == -300
                    db.add(helpers._tx("replacement", -300, helpers.FEB, id=2))
                    await db.flush()
                    await _move_transaction_relationships(
                        db, old_transaction_id=1, new_transaction_id=2
                    )
                    await db.commit()
                    assert (
                        await db.scalar(
                            text(
                                "SELECT transaction_id FROM installment_completion_reviews"
                            )
                        )
                        == 2
                    )
                tx_id = 1 if step == "seed" else 2
                assert await db.scalar(
                    text(
                        "SELECT installment_link_unconfirmed FROM transaction_nature_overrides WHERE transaction_id=:id"
                    ),
                    {"id": tx_id},
                )
                flagged = await db.scalar(
                    text(
                        "SELECT installment_link_unconfirmed FROM vw_transaction_nature WHERE transaction_id=:id"
                    ),
                    {"id": tx_id},
                )
                assert flagged is (step != "review")
        finally:
            await engine.dispose()

    for direction, revision, step in (
        ("upgrade", BEFORE, "seed"),
        ("upgrade", AFTER, "review"),
        ("downgrade", BEFORE, "downgraded"),
        ("upgrade", AFTER, "upgraded"),
    ):
        helpers._alembic(scratch_url, direction, revision)
        asyncio.run(exercise(step))
