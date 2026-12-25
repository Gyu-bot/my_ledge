"""Exclude or restore one observed (transaction, plan) pair. Never links or reclassifies."""

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_plan import InstallmentPlan
from app.models.installment_plan_exclusion import InstallmentPlanExclusion
from app.schemas.installment import (
    InstallmentPlanExclusionRequest,
    InstallmentPlanExclusionResponse,
)
from app.services.bulk_transaction_edit_service import lock_transaction_rows
from app.services.installment_suggestion_service import (
    load_installment_suggestion_candidates,
)
from app.services.upload_rollback_service import lock as lock_upload_rollback


async def review_installment_plan_exclusion(
    db_session: AsyncSession, payload: InstallmentPlanExclusionRequest
) -> InstallmentPlanExclusionResponse:
    pair = (payload.transaction_id, payload.installment_plan_id)
    updated = 0
    try:
        await lock_upload_rollback(db_session)
        # Link writers lock the same transaction row, so the check below sees them.
        await lock_transaction_rows(db_session, [payload.transaction_id])
        await db_session.execute(
            select(InstallmentPlan.id)
            .where(InstallmentPlan.id == payload.installment_plan_id)
            .with_for_update()
        )
        if payload.action == "restore":
            result = await db_session.execute(
                delete(InstallmentPlanExclusion).where(
                    InstallmentPlanExclusion.transaction_id == payload.transaction_id,
                    InstallmentPlanExclusion.installment_plan_id
                    == payload.installment_plan_id,
                )
            )
            updated = result.rowcount
        elif await db_session.get(InstallmentPlanExclusion, pair) is None:
            suggestions = await load_installment_suggestion_candidates(db_session)
            if not any((s.transaction.id, s.plan.id) == pair for s in suggestions):
                raise HTTPException(
                    409, "할부 추천이 변경되었습니다. 목록을 다시 확인하세요."
                )
            db_session.add(
                InstallmentPlanExclusion(
                    transaction_id=payload.transaction_id,
                    installment_plan_id=payload.installment_plan_id,
                )
            )
            updated = 1
        await db_session.commit()
    except Exception:
        await db_session.rollback()
        raise
    return InstallmentPlanExclusionResponse(updated=updated)
