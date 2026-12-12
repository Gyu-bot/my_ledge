"""Review only observed payments. No schedule, future suppression or reclassification."""

from fastapi import HTTPException
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_completion_review import InstallmentCompletionReview
from app.schemas.installment import (
    InstallmentCompletionReviewRequest,
    InstallmentCompletionReviewResponse,
)
from app.services.bulk_transaction_edit_service import lock_transaction_rows
from app.services.installment_candidate_service import list_installment_plan_candidates
from app.services.installment_service import _build_mapping_query
from app.services.recurring_configuration_lock import lock_recurring_configuration
from app.services.upload_rollback_service import lock as lock_upload_rollback


async def review_installment_completion(
    db_session: AsyncSession, payload: InstallmentCompletionReviewRequest
) -> InstallmentCompletionReviewResponse:
    ids = payload.transaction_ids
    restore = payload.action == "restore"
    try:
        await lock_upload_rollback(db_session)
        await lock_recurring_configuration(db_session)
        await lock_transaction_rows(db_session, ids)
        if payload.series_key is not None:
            # Discovery keys can recur later. Validate the full observed set, not
            # just the key, and never store a merchant-wide dismissal.
            candidates = await list_installment_plan_candidates(db_session)
            eligible = any(
                item.series_key == payload.series_key
                and set(item.transaction_ids) == set(ids)
                for item in candidates.items
            )
        else:
            query = _build_mapping_query(
                start_date=None,
                end_date=None,
                search=None,
                linked="unlinked",
                installment_plan_id=None,
                candidate_ids=set(),
                unconfirmed_only=not restore,
                completed_only=restore,
            )
            tx_id = query.selected_columns.id
            current = await db_session.scalars(
                query.with_only_columns(tx_id).where(tx_id.in_(ids))
            )
            eligible = set(current) == set(ids)
        if not eligible:
            raise HTTPException(
                409, "할부 검토 대상이 변경되었습니다. 목록을 다시 확인하세요."
            )
        if restore:
            await db_session.execute(
                delete(InstallmentCompletionReview).where(
                    InstallmentCompletionReview.transaction_id.in_(ids)
                )
            )
        else:
            db_session.add_all(
                InstallmentCompletionReview(transaction_id=i) for i in ids
            )
        await db_session.commit()
    except Exception:
        await db_session.rollback()
        raise
    return InstallmentCompletionReviewResponse(updated=len(ids))
