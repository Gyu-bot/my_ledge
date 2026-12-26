from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.security import require_api_key
from app.schemas.metrics import SpendScope
from app.schemas.nature_axes import AdjustabilitySource
from app.schemas.transaction import (
    CategorySummaryResponse,
    CategoryTimelineResponse,
    PaymentMethodSummaryResponse,
    TransactionBulkUpdateRequest,
    TransactionBulkUpdateResponse,
    TransactionBulkMutationPreview,
    TransactionBulkMutationRequest,
    TransactionBulkMutationResponse,
    TransactionCategoryLevel,
    TransactionCommitmentKindFilter,
    TransactionCreateRequest,
    TransactionAdjustabilityFilter,
    TransactionEditedFilter,
    TransactionFlowRowFilter,
    TransactionPaymentFormFilter,
    TransactionFilterOptionsResponse,
    TransactionGroupBy,
    TransactionListResponse,
    TransactionMergeRequest,
    TransactionOneOffFilter,
    TransactionResponse,
    TransactionSort,
    TransactionSourceFilter,
    TransactionSummaryResponse,
    TransactionTypeFilter,
    TransactionTypePreviewResponse,
    TransactionTypeValue,
    TransactionUpdateRequest,
)
from app.services.transactions_service import (
    bulk_delete_transactions,
    bulk_restore_transactions,
    bulk_update_transactions,
    create_transaction,
    get_transaction,
    list_transaction_filter_options,
    list_transactions,
    preview_bulk_transaction_mutation,
    restore_transaction,
    soft_delete_transaction,
    summarize_by_category,
    summarize_category_timeline,
    summarize_by_payment_method,
    summarize_transactions,
    update_transaction,
)
from app.services.transaction_type_service import preview_transaction_type

router = APIRouter()


@router.get("/transactions", response_model=TransactionListResponse)
async def get_transactions(
    request: Request,
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    type: TransactionTypeFilter = Query(default="all"),
    source: TransactionSourceFilter = Query(default="all"),
    category_major: str | None = Query(default=None),
    uncategorized_major: bool = Query(
        default=False,
        description="Match a KRW expense flow line with a blank or 미분류 effective major category.",
    ),
    category_minor: str | None = Query(
        default=None,
        description="Exact effective minor category. Empty matches null or empty.",
    ),
    merchant: str | None = Query(default=None, description="Exact merchant match."),
    payment_method: str | None = Query(default=None),
    is_edited: TransactionEditedFilter = Query(default="all"),
    include_deleted: bool = Query(default=False),
    include_merged: bool = Query(default=False),
    search: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=50, ge=1, le=200),
    sort: TransactionSort = Query(default="date_desc"),
    flow_row: TransactionFlowRowFilter | None = Query(
        default=None,
        description=(
            "Monthly-flow row of vw_metric_flow_lines. Keeps transactions with a "
            "flow line in this row."
        ),
    ),
    payment_form: TransactionPaymentFormFilter | None = Query(
        default=None,
        description="Payment form of a flow line (vw_metric_flow_lines).",
    ),
    commitment_kind: TransactionCommitmentKindFilter | None = Query(
        default=None,
        description="Commitment kind of a flow line. Empty matches no commitment.",
    ),
    adjustability: TransactionAdjustabilityFilter | None = Query(
        default=None,
        description=(
            "Resolved adjustability of a flow line (vw_metric_flow_lines). "
            "Combined filters must match on the same line."
        ),
    ),
    adjustability_source: AdjustabilitySource | None = Query(
        default=None, description="Resolved adjustability source of a flow line."
    ),
    one_off_event_id: int | None = Query(
        default=None, gt=0, description="Event attributed to a flow line."
    ),
    one_off: TransactionOneOffFilter | None = Query(
        default=None,
        description="One-off basis of flow lines. Legacy true means only, false means exclude.",
    ),
    spend_scope: SpendScope | None = Query(
        default=None,
        description="Flow-line basis. Total includes loans, living excludes committed_loan lines.",
    ),
    include_summary: bool = Query(
        default=False,
        description=(
            "Adds `summary`: KRW totals over every page, whole-day totals for the "
            "dates on this page, and transaction counts per major category with "
            "only the category filters removed. Type/category counts also remove the type filter."
        ),
    ),
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionListResponse:
    retired = [
        "cost_classification_source",
        "cost_kind",
        "fixed_cost_necessity",
        "recurring_payment_kind",
        "spend_necessity",
    ]
    if any(key in request.query_params for key in retired):
        raise HTTPException(
            status_code=422,
            detail="이전 분류 필터는 제거되었습니다. 지급 형태와 조정 가능성을 사용해 주세요.",
        )
    return await list_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        tx_type=type,
        source=source,
        category_major=category_major,
        uncategorized_major=uncategorized_major,
        category_minor=category_minor,
        merchant=merchant,
        payment_method=payment_method,
        is_edited=is_edited,
        include_deleted=include_deleted,
        include_merged=include_merged,
        search=search,
        page=page,
        per_page=per_page,
        sort=sort,
        flow_row=flow_row,
        payment_form=payment_form,
        commitment_kind=commitment_kind,
        adjustability=adjustability,
        adjustability_source=adjustability_source,
        one_off_event_id=one_off_event_id,
        one_off=one_off,
        spend_scope=spend_scope,
        include_summary=include_summary,
    )


@router.get(
    "/transactions/filter-options", response_model=TransactionFilterOptionsResponse
)
async def get_transaction_filter_options(
    include_deleted: bool = Query(default=False),
    include_merged: bool = Query(default=False),
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionFilterOptionsResponse:
    return await list_transaction_filter_options(
        db_session,
        include_deleted=include_deleted,
        include_merged=include_merged,
    )


@router.get("/transactions/summary", response_model=TransactionSummaryResponse)
async def get_transaction_summary(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    group_by: TransactionGroupBy = Query(default="month"),
    type: TransactionTypeFilter = Query(default="all"),
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionSummaryResponse:
    return await summarize_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        group_by=group_by,
        tx_type=type,
    )


@router.get("/transactions/by-category", response_model=CategorySummaryResponse)
async def get_transactions_by_category(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    level: TransactionCategoryLevel = Query(default="major"),
    type: TransactionTypeFilter = Query(default="all"),
    db_session: AsyncSession = Depends(get_db_session),
) -> CategorySummaryResponse:
    return await summarize_by_category(
        db_session,
        start_date=start_date,
        end_date=end_date,
        level=level,
        tx_type=type,
    )


@router.get(
    "/transactions/by-category/timeline", response_model=CategoryTimelineResponse
)
async def get_transactions_by_category_timeline(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    level: TransactionCategoryLevel = Query(default="major"),
    type: TransactionTypeFilter = Query(default="지출"),
    db_session: AsyncSession = Depends(get_db_session),
) -> CategoryTimelineResponse:
    return await summarize_category_timeline(
        db_session,
        start_date=start_date,
        end_date=end_date,
        level=level,
        tx_type=type,
    )


@router.get(
    "/transactions/payment-methods", response_model=PaymentMethodSummaryResponse
)
async def get_transaction_payment_methods(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db_session: AsyncSession = Depends(get_db_session),
) -> PaymentMethodSummaryResponse:
    return await summarize_by_payment_method(
        db_session,
        start_date=start_date,
        end_date=end_date,
    )


@router.post(
    "/transactions",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_api_key)],
)
async def create_manual_transaction(
    payload: TransactionCreateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionResponse:
    return await create_transaction(db_session, payload)


@router.patch(
    "/transactions/bulk-update",
    response_model=TransactionBulkUpdateResponse,
    dependencies=[Depends(require_api_key)],
)
async def bulk_update_transaction_categories(
    payload: TransactionBulkUpdateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionBulkUpdateResponse:
    return await bulk_update_transactions(db_session, payload)


@router.post(
    "/transactions/bulk-delete/preview",
    response_model=TransactionBulkMutationPreview,
    dependencies=[Depends(require_api_key)],
)
async def preview_bulk_delete_transactions(
    payload: TransactionBulkMutationRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionBulkMutationPreview:
    return await preview_bulk_transaction_mutation(
        db_session,
        payload,
        target_deleted_state=True,
    )


@router.post(
    "/transactions/bulk-delete",
    response_model=TransactionBulkMutationResponse,
    dependencies=[Depends(require_api_key)],
)
async def post_bulk_delete_transactions(
    payload: TransactionBulkMutationRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionBulkMutationResponse:
    return await bulk_delete_transactions(db_session, payload)


@router.post(
    "/transactions/bulk-restore/preview",
    response_model=TransactionBulkMutationPreview,
    dependencies=[Depends(require_api_key)],
)
async def preview_bulk_restore_transactions(
    payload: TransactionBulkMutationRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionBulkMutationPreview:
    return await preview_bulk_transaction_mutation(
        db_session,
        payload,
        target_deleted_state=False,
    )


@router.post(
    "/transactions/bulk-restore",
    response_model=TransactionBulkMutationResponse,
    dependencies=[Depends(require_api_key)],
)
async def post_bulk_restore_transactions(
    payload: TransactionBulkMutationRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionBulkMutationResponse:
    return await bulk_restore_transactions(db_session, payload)


@router.get("/transactions/{transaction_id}", response_model=TransactionResponse)
async def get_transaction_detail(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionResponse:
    return await get_transaction(db_session, transaction_id)


@router.get(
    "/transactions/{transaction_id}/type-preview",
    response_model=TransactionTypePreviewResponse,
)
async def get_transaction_type_preview(
    transaction_id: int,
    type_user: TransactionTypeValue | None = Query(
        default=None,
        description="바꿔 볼 유형. 생략하면 원본 유형으로 되돌리는 경우를 본다.",
    ),
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionTypePreviewResponse:
    return await preview_transaction_type(db_session, transaction_id, type_user)


@router.patch(
    "/transactions/{transaction_id}",
    response_model=TransactionResponse,
    dependencies=[Depends(require_api_key)],
)
async def patch_transaction(
    transaction_id: int,
    payload: TransactionUpdateRequest,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionResponse:
    return await update_transaction(db_session, transaction_id, payload)


@router.delete(
    "/transactions/{transaction_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_api_key)],
)
async def delete_transaction(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    await soft_delete_transaction(db_session, transaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/transactions/{transaction_id}/restore",
    response_model=TransactionResponse,
    dependencies=[Depends(require_api_key)],
)
async def restore_deleted_transaction(
    transaction_id: int,
    db_session: AsyncSession = Depends(get_db_session),
) -> TransactionResponse:
    return await restore_transaction(db_session, transaction_id)


@router.post(
    "/transactions/merge",
    dependencies=[Depends(require_api_key)],
)
async def merge_transactions(_: TransactionMergeRequest) -> None:
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Merge is out of MVP scope.",
    )
