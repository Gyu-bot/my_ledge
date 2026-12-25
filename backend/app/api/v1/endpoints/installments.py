from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.security import require_api_key
from app.schemas.installment import (
    InstallmentCompletionReviewRequest,
    InstallmentCompletionReviewResponse,
    InstallmentPlanCandidateListResponse,
    InstallmentCandidateReviewRequest,
    InstallmentCandidateReviewResponse,
    InstallmentCandidateCreateRequest,
    InstallmentSuggestionAcceptRequest,
    InstallmentLinkStateFilter,
    InstallmentPlanCreateRequest,
    InstallmentPlanExclusionRequest,
    InstallmentPlanExclusionResponse,
    InstallmentPlanListResponse,
    InstallmentPlanPatchRequest,
    InstallmentPlanResponse,
    InstallmentTransactionLinkBulkUpsertRequest,
    InstallmentTransactionLinkBulkUpsertResponse,
    InstallmentTransactionLinkItem,
    InstallmentTransactionLinkUpsertRequest,
    InstallmentTransactionMappingListResponse,
    InstallmentTransactionSuggestionListResponse,
    TransactionInstallmentLinkResponse,
)
from app.services.installment_completion_service import review_installment_completion
from app.services.installment_exclusion_service import (
    review_installment_plan_exclusion,
)
from app.services.installment_suggestion_service import (
    list_installment_transaction_suggestions,
)
from app.services.installment_service import (
    bulk_upsert_transaction_installment_links,
    create_installment_plan,
    delete_transaction_installment_link,
    get_transaction_installment_link,
    list_installment_plans,
    list_installment_transaction_mappings,
    update_installment_plan,
    upsert_transaction_installment_link,
)

router = APIRouter()


@router.get("/installment-plans", response_model=InstallmentPlanListResponse)
async def get_installment_plans(
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentPlanListResponse:
    return await list_installment_plans(db_session)


@router.post(
    "/installment-plans",
    response_model=InstallmentPlanResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_api_key)],
)
async def post_installment_plan(
    payload: InstallmentPlanCreateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentPlanResponse:
    return await create_installment_plan(db_session, payload)


@router.patch(
    "/installment-plans/{plan_id}",
    response_model=InstallmentPlanResponse,
    dependencies=[Depends(require_api_key)],
)
async def patch_installment_plan(
    plan_id: int,
    payload: InstallmentPlanPatchRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentPlanResponse:
    return await update_installment_plan(db_session, plan_id, payload)


@router.get(
    "/installment-transaction-links",
    response_model=InstallmentTransactionMappingListResponse,
)
async def get_installment_transaction_links(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    search: str | None = Query(default=None),
    linked: InstallmentLinkStateFilter = Query(default="all"),
    installment_plan_id: int | None = Query(default=None),
    unconfirmed_only: bool = Query(default=False),
    completed_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=40, ge=1, le=200),
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentTransactionMappingListResponse:
    return await list_installment_transaction_mappings(
        db_session,
        start_date=start_date,
        end_date=end_date,
        search=search,
        linked=linked,
        installment_plan_id=installment_plan_id,
        unconfirmed_only=unconfirmed_only,
        completed_only=completed_only,
        page=page,
        per_page=per_page,
    )


@router.get(
    "/installment-transaction-suggestions",
    response_model=InstallmentTransactionSuggestionListResponse,
)
async def get_installment_transaction_suggestions(
    installment_plan_id: int | None = Query(default=None),
    include_dismissed: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=40, ge=1, le=200),
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentTransactionSuggestionListResponse:
    return await list_installment_transaction_suggestions(
        db_session,
        installment_plan_id=installment_plan_id,
        include_dismissed=include_dismissed,
        page=page,
        per_page=per_page,
    )


@router.get(
    "/transactions/{transaction_id}/installment-link",
    response_model=TransactionInstallmentLinkResponse,
)
async def get_installment_link_for_transaction(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionInstallmentLinkResponse:
    return await get_transaction_installment_link(db_session, transaction_id)


@router.put(
    "/transactions/installment-links/bulk",
    response_model=InstallmentTransactionLinkBulkUpsertResponse,
    dependencies=[Depends(require_api_key)],
)
async def put_installment_links_for_transactions(
    payload: InstallmentTransactionLinkBulkUpsertRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentTransactionLinkBulkUpsertResponse:
    return await bulk_upsert_transaction_installment_links(db_session, payload)


@router.put(
    "/transactions/{transaction_id}/installment-link",
    response_model=InstallmentTransactionLinkItem,
    dependencies=[Depends(require_api_key)],
)
async def put_installment_link_for_transaction(
    transaction_id: int,
    payload: InstallmentTransactionLinkUpsertRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentTransactionLinkItem:
    return await upsert_transaction_installment_link(
        db_session, transaction_id, payload
    )


@router.delete(
    "/transactions/{transaction_id}/installment-link",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_api_key)],
)
async def delete_installment_link_for_transaction(
    transaction_id: int,
    require_inactive: bool = Query(default=False),
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await delete_transaction_installment_link(
        db_session, transaction_id, require_inactive=require_inactive
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/installment-plan-candidates", response_model=InstallmentPlanCandidateListResponse
)
async def get_installment_plan_candidates(
    include_dismissed: bool = False, db_session: AsyncSession = Depends(get_db_session)
) -> InstallmentPlanCandidateListResponse:
    from app.services.installment_candidate_service import (
        list_installment_plan_candidates,
    )

    return await list_installment_plan_candidates(
        db_session, include_dismissed=include_dismissed
    )


@router.patch(
    "/installment-plan-candidates/{series_key}/review",
    response_model=InstallmentCandidateReviewResponse,
    dependencies=[Depends(require_api_key)],
)
async def patch_installment_candidate_review(
    series_key: str,
    payload: InstallmentCandidateReviewRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentCandidateReviewResponse:
    from app.services.installment_candidate_service import review_installment_candidate

    return await review_installment_candidate(db_session, series_key, payload)


@router.post(
    "/installment-plan-candidates/{series_key}/create-plan",
    response_model=InstallmentPlanResponse,
    status_code=201,
    dependencies=[Depends(require_api_key)],
)
async def post_installment_candidate_plan(
    series_key: str,
    payload: InstallmentCandidateCreateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentPlanResponse:
    from app.services.installment_candidate_service import create_plan_from_candidate

    return await create_plan_from_candidate(db_session, series_key, payload)


@router.post(
    "/transactions/installment-links/accept-suggestions",
    response_model=InstallmentTransactionLinkBulkUpsertResponse,
    dependencies=[Depends(require_api_key)],
)
async def post_accept_installment_suggestions(
    payload: InstallmentSuggestionAcceptRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentTransactionLinkBulkUpsertResponse:
    from app.services.installment_suggestion_service import (
        accept_installment_suggestions,
    )

    return await accept_installment_suggestions(db_session, payload)


@router.put(
    "/installment-completion-reviews",
    response_model=InstallmentCompletionReviewResponse,
    dependencies=[Depends(require_api_key)],
)
async def put_installment_completion_reviews(
    payload: InstallmentCompletionReviewRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentCompletionReviewResponse:
    return await review_installment_completion(db_session, payload)


@router.put(
    "/installment-plan-exclusions",
    response_model=InstallmentPlanExclusionResponse,
    dependencies=[Depends(require_api_key)],
)
async def put_installment_plan_exclusion(
    payload: InstallmentPlanExclusionRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> InstallmentPlanExclusionResponse:
    return await review_installment_plan_exclusion(db_session, payload)
