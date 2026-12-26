import calendar
from datetime import date

from fastapi import HTTPException, status
from sqlalchemy import Select, and_, delete, func, or_, select
from sqlalchemy.engine import RowMapping
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.installment_completion_review import (
    InstallmentCompletionReview,
    completed_installment_ids,
)
from app.models.installment_plan import InstallmentPlan
from app.models.installment_plan_exclusion import InstallmentPlanExclusion
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.nature_axes import TransactionNatureOverride
from app.models.transaction import Transaction
from app.schemas.installment import (
    InstallmentLinkStateFilter,
    InstallmentPlanCreateRequest,
    InstallmentPlanListResponse,
    InstallmentPlanPatchRequest,
    InstallmentPlanResponse,
    InstallmentTransactionLinkBulkUpsertRequest,
    InstallmentTransactionLinkBulkUpsertResponse,
    InstallmentTransactionLinkItem,
    InstallmentTransactionLinkUpsertRequest,
    InstallmentTransactionMappingItem,
    InstallmentTransactionMappingListResponse,
    TransactionInstallmentLinkResponse,
)
from app.services.canonical_views import build_transactions_effective_select
from app.services.metric_views import EXPENSE, METRIC_CURRENCY, _is_effective


async def list_installment_plans(
    db_session: AsyncSession,
) -> InstallmentPlanListResponse:
    link_count = func.count(Transaction.id).label("linked_installment_count")
    result = await db_session.execute(
        select(InstallmentPlan, link_count)
        .outerjoin(
            InstallmentTransactionLink,
            InstallmentTransactionLink.installment_plan_id == InstallmentPlan.id,
        )
        .outerjoin(
            Transaction,
            and_(
                Transaction.id == InstallmentTransactionLink.transaction_id,
                Transaction.is_deleted.is_(False),
                Transaction.merged_into_id.is_(None),
                Transaction.effective_type == EXPENSE,
            ),
        )
        .group_by(InstallmentPlan.id)
        .order_by(
            InstallmentPlan.status.asc(),
            InstallmentPlan.first_payment_date.desc(),
            InstallmentPlan.display_name.asc(),
        )
    )
    return InstallmentPlanListResponse(
        items=[
            _serialize_plan(plan, linked_installment_count)
            for plan, linked_installment_count in result.all()
        ]
    )


async def create_installment_plan(
    db_session: AsyncSession,
    payload: InstallmentPlanCreateRequest,
) -> InstallmentPlanResponse:
    plan = InstallmentPlan(
        display_name=payload.display_name.strip(),
        merchant=payload.merchant.strip(),
        payment_method=_normalize_optional_text(payload.payment_method),
        total_installments=payload.total_installments,
        monthly_amount=payload.monthly_amount,
        first_payment_date=payload.first_payment_date,
        status=payload.status,
        memo=payload.memo,
    )
    db_session.add(plan)
    await db_session.commit()
    return await _load_plan_or_500(db_session, plan.id)


async def update_installment_plan(
    db_session: AsyncSession,
    plan_id: int,
    payload: InstallmentPlanPatchRequest,
) -> InstallmentPlanResponse:
    plan = await _get_plan_or_404(db_session, plan_id)
    update_fields = payload.model_dump(exclude_unset=True)
    if "total_installments" in update_fields:
        max_linked_number = await _load_max_linked_installment_number(
            db_session, plan.id
        )
        if update_fields["total_installments"] < max_linked_number:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="total_installments cannot be lower than existing linked installment numbers.",
            )
    for field, value in update_fields.items():
        if field in {"display_name", "merchant"} and value is not None:
            value = value.strip()
        elif field == "payment_method":
            value = _normalize_optional_text(value)
        setattr(plan, field, value)
    await db_session.commit()
    return await _load_plan_or_500(db_session, plan.id)


async def list_installment_transaction_mappings(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None,
    linked: InstallmentLinkStateFilter,
    installment_plan_id: int | None,
    unconfirmed_only: bool = False,
    completed_only: bool = False,
    page: int,
    per_page: int,
) -> InstallmentTransactionMappingListResponse:
    candidate_ids: set[int] = set()
    if completed_only and unconfirmed_only:
        raise HTTPException(422, "미확인과 종료 확인 필터는 함께 쓸 수 없습니다.")
    if not unconfirmed_only and not completed_only:
        # Reuse the same evidence as the review suggestions, so unclassified next
        # installments are visible without turning every expense into a candidate.
        from app.services.installment_suggestion_service import (
            load_installment_suggestion_candidates,
        )

        suggestions = await load_installment_suggestion_candidates(db_session)
        candidate_ids = {
            item.transaction.id
            for item in suggestions
            if installment_plan_id is None or item.plan.id == installment_plan_id
        }
    base_query = _build_mapping_query(
        start_date=start_date,
        end_date=end_date,
        search=search,
        linked=linked,
        installment_plan_id=installment_plan_id,
        candidate_ids=candidate_ids,
        unconfirmed_only=unconfirmed_only,
        completed_only=completed_only,
    )
    total = (
        await db_session.scalar(select(func.count()).select_from(base_query.subquery()))
        or 0
    )
    tx = base_query.selected_columns
    result = await db_session.execute(
        base_query.order_by(tx.date.desc(), tx.time.desc(), tx.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    return InstallmentTransactionMappingListResponse(
        total=total,
        page=page,
        per_page=per_page,
        items=[_serialize_mapping_row(row) for row in result.mappings().all()],
    )


async def get_transaction_installment_link(
    db_session: AsyncSession,
    transaction_id: int,
) -> TransactionInstallmentLinkResponse:
    await _get_transaction_or_404(db_session, transaction_id)
    return TransactionInstallmentLinkResponse(
        link=await _load_link_item(db_session, transaction_id)
    )


async def upsert_transaction_installment_link(
    db_session: AsyncSession,
    transaction_id: int,
    payload: InstallmentTransactionLinkUpsertRequest,
) -> InstallmentTransactionLinkItem:
    transaction = await _get_transaction_or_404(
        db_session, transaction_id, for_update=True
    )
    _validate_active_link_target(transaction)
    await _reject_completed(db_session, [transaction_id])
    plan = await _get_plan_or_404(db_session, payload.installment_plan_id)
    _validate_installment_number(plan, payload.installment_number)
    await _ensure_plan_number_available(
        db_session,
        plan_id=plan.id,
        installment_number=payload.installment_number,
        transaction_id=transaction_id,
    )

    link = await db_session.scalar(
        select(InstallmentTransactionLink).where(
            InstallmentTransactionLink.transaction_id == transaction_id,
        )
    )
    if link is None:
        link = InstallmentTransactionLink(
            transaction_id=transaction_id,
            installment_plan_id=plan.id,
        )
        db_session.add(link)

    link.installment_plan_id = plan.id
    link.installment_number = payload.installment_number
    link.source = "manual"
    link.memo = payload.memo

    try:
        await _clear_exclusions(db_session, plan.id, [transaction_id])
        await db_session.commit()
    except IntegrityError as exc:
        await db_session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Installment link conflicts with an existing mapping.",
        ) from exc

    return await _load_link_item_or_500(db_session, transaction_id)


async def bulk_upsert_transaction_installment_links(
    db_session: AsyncSession,
    payload: InstallmentTransactionLinkBulkUpsertRequest,
) -> InstallmentTransactionLinkBulkUpsertResponse:
    if len(set(payload.transaction_ids)) != len(payload.transaction_ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="transaction_ids must be unique.",
        )

    plan = await _get_plan_or_404(db_session, payload.installment_plan_id)
    transactions = await _load_transactions_by_ids_or_404(
        db_session,
        payload.transaction_ids,
    )
    await _reject_completed(db_session, payload.transaction_ids)
    existing_result = await db_session.execute(
        select(InstallmentTransactionLink).where(
            InstallmentTransactionLink.transaction_id.in_(payload.transaction_ids),
        )
    )
    existing_links = {
        link.transaction_id: link for link in existing_result.scalars().all()
    }

    for index, transaction in enumerate(transactions):
        installment_number = payload.start_installment_number + index
        _validate_installment_number(plan, installment_number)
        await _ensure_plan_number_available(
            db_session,
            plan_id=plan.id,
            installment_number=installment_number,
            transaction_id=transaction.id,
        )
        link = existing_links.get(transaction.id)
        if link is None:
            link = InstallmentTransactionLink(
                transaction_id=transaction.id,
                installment_plan_id=plan.id,
            )
            db_session.add(link)
        link.installment_plan_id = plan.id
        link.installment_number = installment_number
        link.source = "manual"
        link.memo = payload.memo

    try:
        await _clear_exclusions(db_session, plan.id, payload.transaction_ids)
        await db_session.commit()
    except IntegrityError as exc:
        await db_session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Installment link conflicts with an existing mapping.",
        ) from exc

    return InstallmentTransactionLinkBulkUpsertResponse(updated=len(transactions))


async def delete_transaction_installment_link(
    db_session: AsyncSession,
    transaction_id: int,
    *,
    require_inactive: bool = False,
) -> bool:
    transaction = await _get_transaction_or_404(
        db_session, transaction_id, for_update=True
    )
    if require_inactive and link_holder_inactive_state(transaction) is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The linked transaction is active again. Refresh before removing its link.",
        )
    link = await db_session.scalar(
        select(InstallmentTransactionLink).where(
            InstallmentTransactionLink.transaction_id == transaction_id,
        )
    )
    if link is None:
        return False
    await db_session.delete(link)
    await db_session.commit()
    return True


def _build_mapping_query(
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None,
    linked: InstallmentLinkStateFilter,
    installment_plan_id: int | None,
    candidate_ids: set[int],
    unconfirmed_only: bool = False,
    completed_only: bool = False,
) -> Select:
    canonical = build_transactions_effective_select().subquery("tx")
    unconfirmed_ids = select(TransactionNatureOverride.transaction_id).where(
        TransactionNatureOverride.installment_link_unconfirmed.is_(True)
    )
    query = (
        select(
            canonical,
            InstallmentTransactionLink.installment_plan_id,
            InstallmentTransactionLink.installment_number,
            InstallmentTransactionLink.source.label("installment_link_source"),
            InstallmentTransactionLink.memo.label("installment_link_memo"),
            InstallmentTransactionLink.created_at.label("installment_link_created_at"),
            InstallmentTransactionLink.updated_at.label("installment_link_updated_at"),
            InstallmentPlan.display_name.label("installment_plan_display_name"),
            InstallmentPlan.total_installments,
            InstallmentPlan.monthly_amount,
            InstallmentPlan.first_payment_date,
        )
        .select_from(canonical)
        .outerjoin(
            InstallmentTransactionLink,
            InstallmentTransactionLink.transaction_id == canonical.c.id,
        )
        .outerjoin(
            InstallmentPlan,
            InstallmentPlan.id == InstallmentTransactionLink.installment_plan_id,
        )
        .where(canonical.c.type == "지출")
    )
    completed = canonical.c.id.in_(completed_installment_ids())
    query = query.where(completed if completed_only else ~completed)
    if unconfirmed_only or completed_only:
        query = query.where(
            _is_effective(canonical),
            func.upper(canonical.c.currency) == METRIC_CURRENCY,
            InstallmentTransactionLink.id.is_(None),
        )
        if unconfirmed_only:
            query = query.where(canonical.c.id.in_(unconfirmed_ids))
    else:
        query = query.where(
            or_(
                canonical.c.id.in_(unconfirmed_ids),
                InstallmentTransactionLink.id.is_not(None),
                canonical.c.id.in_(candidate_ids),
            )
        )
    if start_date is not None:
        query = query.where(canonical.c.date >= start_date)
    if end_date is not None:
        query = query.where(canonical.c.date <= end_date)
    if linked == "linked":
        query = query.where(InstallmentTransactionLink.id.is_not(None))
    elif linked == "unlinked":
        query = query.where(InstallmentTransactionLink.id.is_(None))
    if installment_plan_id is not None:
        query = query.where(
            or_(
                InstallmentTransactionLink.installment_plan_id == installment_plan_id,
                canonical.c.id.in_(candidate_ids),
            )
        )
    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                canonical.c.description.ilike(pattern),
                canonical.c.merchant.ilike(pattern),
                canonical.c.payment_method.ilike(pattern),
                canonical.c.memo.ilike(pattern),
                InstallmentPlan.display_name.ilike(pattern),
            )
        )
    return query


async def _get_plan_or_404(
    db_session: AsyncSession,
    plan_id: int,
) -> InstallmentPlan:
    plan = await db_session.get(InstallmentPlan, plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installment plan not found.",
        )
    return plan


async def _get_transaction_or_404(
    db_session: AsyncSession,
    transaction_id: int,
    *,
    for_update: bool = False,
) -> Transaction:
    if for_update:
        transaction = await db_session.scalar(
            select(Transaction)
            .where(Transaction.id == transaction_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    else:
        transaction = await db_session.get(Transaction, transaction_id)
    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )
    return transaction


async def _clear_exclusions(
    db_session: AsyncSession, plan_id: int, transaction_ids: list[int]
) -> None:
    """A person linking the pair overrides their earlier "not this plan"."""
    await db_session.execute(
        delete(InstallmentPlanExclusion).where(
            InstallmentPlanExclusion.installment_plan_id == plan_id,
            InstallmentPlanExclusion.transaction_id.in_(transaction_ids),
        )
    )


async def _reject_completed(db_session: AsyncSession, ids: list[int]) -> None:
    tx_id = InstallmentCompletionReview.transaction_id
    if (
        await db_session.scalar(select(tx_id).where(tx_id.in_(ids)).limit(1))
        is not None
    ):
        raise HTTPException(409, "종료 확인한 거래는 복원한 뒤 연결하세요.")


async def _load_transactions_by_ids_or_404(
    db_session: AsyncSession,
    transaction_ids: list[int],
) -> list[Transaction]:
    result = await db_session.execute(
        select(Transaction)
        .where(Transaction.id.in_(transaction_ids))
        .order_by(Transaction.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    transactions = list(result.scalars().all())
    transaction_by_id = {transaction.id: transaction for transaction in transactions}
    missing_ids = [tx_id for tx_id in transaction_ids if tx_id not in transaction_by_id]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transactions not found: {missing_ids}",
        )
    for transaction in transactions:
        _validate_active_link_target(transaction)
    return sorted(
        transaction_by_id.values(),
        key=lambda transaction: (
            transaction.date,
            transaction.time,
            transaction.id,
        ),
    )


async def _ensure_plan_number_available(
    db_session: AsyncSession,
    *,
    plan_id: int,
    installment_number: int,
    transaction_id: int,
) -> None:
    existing = await db_session.scalar(
        select(InstallmentTransactionLink).where(
            InstallmentTransactionLink.installment_plan_id == plan_id,
            InstallmentTransactionLink.installment_number == installment_number,
            InstallmentTransactionLink.transaction_id != transaction_id,
        )
    )
    if existing is not None:
        transaction = await _get_transaction_or_404(db_session, existing.transaction_id)
        inactive_state = link_holder_inactive_state(transaction)
        if inactive_state is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "inactive_installment_link",
                    "message": "An inactive transaction retains this link. Explicitly unlink it before connecting a replacement.",
                    "conflicting_transaction_id": transaction.id,
                    "conflicting_transaction_state": inactive_state,
                },
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Installment number is already linked for this plan.",
        )


def _inactive_transaction_state(transaction: Transaction) -> str | None:
    if transaction.is_deleted:
        return "deleted"
    if transaction.merged_into_id is not None:
        return "merged"
    return None


def link_holder_inactive_state(transaction: Transaction) -> str | None:
    """Why a stored link no longer counts: deleted, merged, or not 지출 (T101).

    A user-corrected type keeps the link and its installment number so that
    undoing the correction brings back exactly the same schedule.
    """
    state = _inactive_transaction_state(transaction)
    if state is None and transaction.effective_type != EXPENSE:
        return "not_expense"
    return state


def _validate_active_link_target(transaction: Transaction) -> None:
    if _inactive_transaction_state(transaction) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deleted or merged transactions cannot receive installment links.",
        )


def _validate_installment_number(
    plan: InstallmentPlan,
    installment_number: int,
) -> None:
    if installment_number < 1 or installment_number > plan.total_installments:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="installment_number must be within the plan installment range.",
        )


async def _load_link_item(
    db_session: AsyncSession,
    transaction_id: int,
) -> InstallmentTransactionLinkItem | None:
    result = await db_session.execute(
        select(InstallmentTransactionLink, InstallmentPlan)
        .join(
            InstallmentPlan,
            InstallmentPlan.id == InstallmentTransactionLink.installment_plan_id,
        )
        .where(InstallmentTransactionLink.transaction_id == transaction_id)
    )
    row = result.one_or_none()
    if row is None:
        return None
    link, plan = row
    return _serialize_link(link, plan)


async def _load_link_item_or_500(
    db_session: AsyncSession,
    transaction_id: int,
) -> InstallmentTransactionLinkItem:
    item = await _load_link_item(db_session, transaction_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Installment link was not persisted.",
        )
    return item


async def _load_plan_or_500(
    db_session: AsyncSession,
    plan_id: int,
) -> InstallmentPlanResponse:
    link_count = func.count(Transaction.id).label("linked_installment_count")
    result = await db_session.execute(
        select(InstallmentPlan, link_count)
        .outerjoin(
            InstallmentTransactionLink,
            InstallmentTransactionLink.installment_plan_id == InstallmentPlan.id,
        )
        .outerjoin(
            Transaction,
            and_(
                Transaction.id == InstallmentTransactionLink.transaction_id,
                Transaction.is_deleted.is_(False),
                Transaction.merged_into_id.is_(None),
                Transaction.effective_type == EXPENSE,
            ),
        )
        .where(InstallmentPlan.id == plan_id)
        .group_by(InstallmentPlan.id)
    )
    row = result.one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Installment plan was not persisted.",
        )
    plan, linked_installment_count = row
    return _serialize_plan(plan, linked_installment_count)


async def _load_max_linked_installment_number(
    db_session: AsyncSession,
    plan_id: int,
) -> int:
    value = await db_session.scalar(
        select(func.max(InstallmentTransactionLink.installment_number)).where(
            InstallmentTransactionLink.installment_plan_id == plan_id
        )
    )
    return 0 if value is None else int(value)


def _serialize_plan(
    plan: InstallmentPlan,
    linked_installment_count: int,
) -> InstallmentPlanResponse:
    return InstallmentPlanResponse(
        id=plan.id,
        display_name=plan.display_name,
        merchant=plan.merchant,
        payment_method=plan.payment_method,
        total_installments=plan.total_installments,
        monthly_amount=plan.monthly_amount,
        first_payment_date=plan.first_payment_date,
        status=plan.status,
        memo=plan.memo,
        linked_installment_count=linked_installment_count,
        created_at=plan.created_at,
        updated_at=plan.updated_at,
    )


def _serialize_link(
    link: InstallmentTransactionLink,
    plan: InstallmentPlan,
) -> InstallmentTransactionLinkItem:
    return InstallmentTransactionLinkItem(
        transaction_id=link.transaction_id,
        installment_plan_id=plan.id,
        installment_plan_display_name=plan.display_name,
        installment_number=link.installment_number,
        total_installments=plan.total_installments,
        monthly_amount=plan.monthly_amount,
        due_date=_add_months(plan.first_payment_date, link.installment_number - 1),
        source=link.source,
        memo=link.memo,
        created_at=link.created_at,
        updated_at=link.updated_at,
    )


def _serialize_mapping_row(row: RowMapping) -> InstallmentTransactionMappingItem:
    link = None
    if row["installment_plan_id"] is not None:
        link = InstallmentTransactionLinkItem(
            transaction_id=row["id"],
            installment_plan_id=row["installment_plan_id"],
            installment_plan_display_name=row["installment_plan_display_name"],
            installment_number=row["installment_number"],
            total_installments=row["total_installments"],
            monthly_amount=row["monthly_amount"],
            due_date=_add_months(
                row["first_payment_date"],
                row["installment_number"] - 1,
            ),
            source=row["installment_link_source"],
            memo=row["installment_link_memo"],
            created_at=row["installment_link_created_at"],
            updated_at=row["installment_link_updated_at"],
        )
    return InstallmentTransactionMappingItem(
        transaction_id=row["id"],
        date=row["date"],
        time=row["time"],
        type=row["type"],
        effective_category_major=row["effective_category_major"],
        effective_category_minor=row["effective_category_minor"],
        description=row["description"],
        merchant=row["merchant"],
        amount=row["amount"],
        currency=row["currency"],
        payment_method=row["payment_method"],
        memo=row["memo"],
        link=link,
    )


def _add_months(value: date, months: int) -> date:
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _normalize_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    return normalized or None
