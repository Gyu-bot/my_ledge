"""Two-axis nature API (T056). Every route requires X-API-Key."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.security import require_api_key
from app.schemas.bulk_transaction_edit import (
    BulkTransactionEditErrorResponse,
    BulkTransactionEditResponse,
)
from app.schemas.nature_axes import (
    BulkTransactionAdjustabilityRequest,
    CategoryAdjustabilityDefaultListResponse,
    CategoryAdjustabilityDefaultRequest,
    CategoryAdjustabilityDefaultResponse,
    RecurringCommitmentBulkDeleteRequest,
    RecurringCommitmentMergeRequest,
    RecurringCommitmentCreateRequest,
    RecurringCommitmentEndRequest,
    RecurringCommitmentListResponse,
    RecurringCommitmentMembersResponse,
    RecurringCommitmentResponse,
    RecurringCommitmentUpdateRequest,
    RecurringMembershipBulkRequest,
    RecurringRenamedCandidateListResponse,
    RecurringRenamedCandidateQuery,
    RecurringRenamedCandidateReviewRequest,
    RecurringRenamedCandidateReviewResponse,
    TransactionAdjustabilityRequest,
    TransactionMembershipRequest,
    TransactionNatureResponse,
)
from app.services import nature_axes_service as service
from app.services import recurring_candidate_service

router = APIRouter(prefix="/nature", dependencies=[Depends(require_api_key)])


@router.get(
    "/category-defaults", response_model=CategoryAdjustabilityDefaultListResponse
)
async def get_category_defaults(
    db_session: AsyncSession = Depends(get_db_session),
) -> CategoryAdjustabilityDefaultListResponse:
    return await service.list_category_defaults(db_session)


@router.put("/category-defaults", response_model=CategoryAdjustabilityDefaultResponse)
async def put_category_default(
    payload: CategoryAdjustabilityDefaultRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> CategoryAdjustabilityDefaultResponse:
    return await service.set_category_default(db_session, payload)


@router.delete(
    "/category-defaults/{default_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_category_default(
    default_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.delete_category_default(db_session, default_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/recurring-commitments", response_model=RecurringCommitmentListResponse)
async def get_recurring_commitments(
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentListResponse:
    return await service.list_commitments(db_session)


@router.post(
    "/recurring-commitments",
    response_model=RecurringCommitmentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def post_recurring_commitment(
    payload: RecurringCommitmentCreateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentResponse:
    return await service.create_commitment(db_session, payload)


@router.post("/recurring-commitments/merge", response_model=RecurringCommitmentResponse)
async def post_merge_commitments(
    payload: RecurringCommitmentMergeRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentResponse:
    return await service.merge_commitments(db_session, payload)


@router.post(
    "/recurring-commitments/bulk-delete", status_code=status.HTTP_204_NO_CONTENT
)
async def post_bulk_delete_commitments(
    payload: RecurringCommitmentBulkDeleteRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.bulk_delete_commitments(db_session, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/recurring-commitments/renamed-candidates",
    response_model=RecurringRenamedCandidateListResponse,
)
async def get_recurring_renamed_candidates(
    params: Annotated[RecurringRenamedCandidateQuery, Query()],
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringRenamedCandidateListResponse:
    return await recurring_candidate_service.list_renamed_candidates(
        db_session,
        commitment_id=params.commitment_id,
        include_dismissed=params.include_dismissed,
    )


@router.put(
    "/recurring-commitments/renamed-candidates/{candidate_key}/review",
    response_model=RecurringRenamedCandidateReviewResponse,
)
async def put_recurring_renamed_candidate_review(
    candidate_key: Annotated[str, Path(pattern=r"^[0-9a-f]{64}$")],
    payload: RecurringRenamedCandidateReviewRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringRenamedCandidateReviewResponse:
    return await recurring_candidate_service.review_renamed_candidate(
        db_session, candidate_key, payload
    )


@router.patch(
    "/recurring-commitments/{commitment_id}",
    response_model=RecurringCommitmentResponse,
)
async def patch_recurring_commitment(
    commitment_id: int,
    payload: RecurringCommitmentUpdateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentResponse:
    return await service.update_commitment(db_session, commitment_id, payload)


@router.post(
    "/recurring-commitments/{commitment_id}/end",
    response_model=RecurringCommitmentResponse,
)
async def post_end_recurring_commitment(
    commitment_id: int,
    payload: RecurringCommitmentEndRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentResponse:
    return await service.end_commitment(db_session, commitment_id, payload.end_date)


@router.delete(
    "/recurring-commitments/{commitment_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_recurring_commitment(
    commitment_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.delete_commitment(db_session, commitment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/recurring-commitments/{commitment_id}/members",
    response_model=RecurringCommitmentMembersResponse,
)
async def get_commitment_members(
    commitment_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> RecurringCommitmentMembersResponse:
    return await service.list_commitment_members(db_session, commitment_id)


@router.post(
    "/recurring-commitments/{commitment_id}/members",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def add_commitment_members(
    commitment_id: int,
    payload: RecurringMembershipBulkRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.edit_commitment_members(
        db_session, commitment_id, payload.transaction_ids, "add"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/recurring-commitments/{commitment_id}/members/remove",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_commitment_members(
    commitment_id: int,
    payload: RecurringMembershipBulkRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.edit_commitment_members(
        db_session, commitment_id, payload.transaction_ids, "remove"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/recurring-commitments/{commitment_id}/members/restore",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def restore_commitment_members(
    commitment_id: int,
    payload: RecurringMembershipBulkRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await service.edit_commitment_members(
        db_session, commitment_id, payload.transaction_ids, "restore"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/transactions/bulk-adjustability",
    response_model=BulkTransactionEditResponse,
    responses={422: {"model": BulkTransactionEditErrorResponse}},
)
async def put_bulk_transaction_adjustability(
    payload: BulkTransactionAdjustabilityRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> BulkTransactionEditResponse:
    return await service.bulk_set_transaction_adjustability(db_session, payload)


@router.get("/transactions/{transaction_id}", response_model=TransactionNatureResponse)
async def get_transaction_nature(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionNatureResponse:
    return await service.explain_transaction(db_session, transaction_id)


@router.put(
    "/transactions/{transaction_id}/commitment",
    response_model=TransactionNatureResponse,
)
async def put_transaction_membership(
    transaction_id: int,
    payload: TransactionMembershipRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionNatureResponse:
    return await service.set_transaction_membership(db_session, transaction_id, payload)


@router.put(
    "/transactions/{transaction_id}/adjustability",
    response_model=TransactionNatureResponse,
)
async def put_transaction_adjustability(
    transaction_id: int,
    payload: TransactionAdjustabilityRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionNatureResponse:
    return await service.set_transaction_adjustability(
        db_session, transaction_id, payload.adjustability
    )


@router.delete(
    "/transactions/{transaction_id}/adjustability",
    response_model=TransactionNatureResponse,
)
async def delete_transaction_adjustability(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionNatureResponse:
    return await service.clear_transaction_adjustability(db_session, transaction_id)
