from collections import defaultdict
from datetime import date

from fastapi import HTTPException, status
from sqlalchemy import (
    BigInteger,
    Select,
    and_,
    case,
    cast,
    exists,
    func,
    literal,
    or_,
    select,
    true,
)
from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import FromClause

from app.models.nature_axes import TransactionNatureOverride
from app.models.one_off_event import OneOffEvent, OneOffEventMember
from app.models.transaction import Transaction
from app.models.loan_transaction_link import LoanTransactionLink
from app.services.canonical_views import build_transactions_effective_select
from app.services.metric_views import (
    EXPENSE,
    FLOW_LINES_VIEW,
    INCOME,
    TRANSFER,
    _is_metric_currency,
)
from app.services.metrics_service import (
    spend_flow_conditions,
    uncategorized_expense_line,
)
from app.services.transaction_axes_service import load_transaction_axes
from app.services.transaction_type_service import (
    apply_type_change,
    lock_for_type_change,
)
from app.schemas.metrics import OneOffMode, SpendScope
from app.schemas.nature_axes import AdjustabilitySource
from app.schemas.transaction import (
    CategorySummaryItem,
    CategorySummaryResponse,
    CategoryTimelineItem,
    CategoryTimelineResponse,
    PaymentMethodSummaryItem,
    PaymentMethodSummaryResponse,
    TransactionBulkUpdateRequest,
    TransactionBulkUpdateResponse,
    TransactionBulkMutationPreview,
    TransactionBulkMutationRequest,
    TransactionBulkMutationResponse,
    TransactionCategoryCount,
    TransactionTypeCategoryCount,
    TransactionTypeCount,
    TransactionCommitmentKindFilter,
    TransactionCreateRequest,
    TransactionDayTotal,
    TransactionFilterOptionsResponse,
    TransactionGroupBy,
    TransactionListResponse,
    TransactionListSummary,
    TransactionListTotals,
    TransactionOneOffFilter,
    TransactionResponse,
    TransactionSort,
    TransactionSourceFilter,
    TransactionSummaryBasis,
    TransactionSummaryItem,
    TransactionSummaryResponse,
    TransactionTypeFilter,
    TransactionUpdateRequest,
)


async def list_transactions(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    tx_type: TransactionTypeFilter,
    source: TransactionSourceFilter,
    category_major: str | None,
    payment_method: str | None,
    is_edited: str,
    include_deleted: bool,
    include_merged: bool,
    search: str | None,
    page: int,
    per_page: int,
    category_minor: str | None = None,
    merchant: str | None = None,
    sort: TransactionSort = "date_desc",
    flow_row: str | None = None,
    payment_form: str | None = None,
    commitment_kind: TransactionCommitmentKindFilter | None = None,
    adjustability: str | None = None,
    adjustability_source: AdjustabilitySource | None = None,
    one_off_event_id: int | None = None,
    one_off: TransactionOneOffFilter | None = None,
    spend_scope: SpendScope | None = None,
    uncategorized_major: bool = False,
    include_summary: bool = False,
) -> TransactionListResponse:
    base_query, canonical = _build_transaction_query(
        source=source,
        is_edited=is_edited,
        include_deleted=include_deleted,
        include_merged=include_merged,
        search=search,
    )
    lines = FLOW_LINES_VIEW
    flow_filters = {
        "flow_row": flow_row,
        "payment_form": payment_form,
        "commitment_kind": commitment_kind,
        "adjustability": adjustability,
        "adjustability_source": adjustability_source,
        "one_off_event_id": one_off_event_id,
    }
    use_flow_lines = (
        uncategorized_major
        or one_off is not None
        or spend_scope is not None
        or any(value is not None for value in flow_filters.values())
    )
    # Summary facets drop either the category alone or both type and category.
    basis = lines if use_flow_lines else canonical
    types = _included_transaction_types(tx_type) if tx_type != "all" else None
    type_condition = basis.c.type.in_(types) if types else true()
    conditions = _transaction_field_conditions(
        basis,
        start_date=start_date,
        end_date=end_date,
        tx_type="all",
        category_major=None,
        merchant=merchant,
        payment_method=payment_method,
    )
    category_conditions = _transaction_field_conditions(
        basis,
        start_date=None,
        end_date=None,
        tx_type="all",
        category_major=category_major,
        category_minor=category_minor,
        payment_method=None,
    )
    unfiltered_query = base_query
    if use_flow_lines:
        # Every predicate must match the same line. In particular, allocated
        # refund parts have the category and axes of the original purchase
        # but keep the refund's posting date and transaction ID.
        if uncategorized_major:
            category_conditions.append(uncategorized_expense_line(lines))
        one_off_mode: OneOffMode
        if isinstance(one_off, bool):
            one_off_mode = "only" if one_off else "exclude"
        else:
            one_off_mode = one_off or "include"
        conditions.extend(
            lines.c[name].is_(None)
            if name == "commitment_kind" and value == ""
            else lines.c[name] == value
            for name, value in flow_filters.items()
            if value is not None
        )
        conditions.extend(
            spend_flow_conditions(
                lines, one_off=one_off_mode, spend_scope=spend_scope or "total"
            )
        )
        matching_line = (
            select(literal(1))
            .select_from(lines)
            .where(
                lines.c.transaction_id == canonical.c.id,
                type_condition,
                *conditions,
                *category_conditions,
            )
        )
        base_query = base_query.where(exists(matching_line))
    else:
        base_query = base_query.where(type_condition, *conditions, *category_conditions)
    total = (
        await db_session.scalar(select(func.count()).select_from(base_query.subquery()))
        or 0
    )
    result = await db_session.execute(
        base_query.order_by(*_transaction_order_by(canonical, sort))
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    items = await _with_axes(
        db_session,
        [_serialize_transaction_row(row) for row in result.mappings().all()],
    )
    summary = None
    if include_summary:
        summary = await _list_summary(
            db_session,
            unfiltered_query=unfiltered_query,
            lines=lines if use_flow_lines else None,
            conditions=conditions,
            category_conditions=category_conditions,
            types=types,
            canonical=canonical,
            total=total,
            dates=sorted({item.date for item in items}, reverse=True),
        )
    return TransactionListResponse(
        total=total, page=page, per_page=per_page, items=items, summary=summary
    )


async def _list_summary(
    db_session: AsyncSession,
    *,
    unfiltered_query: Select,
    lines: FromClause | None,
    conditions: list[ColumnElement[bool]],
    category_conditions: list[ColumnElement[bool]],
    types: list[str] | None,
    canonical: FromClause,
    total: int,
    dates: list[date],
) -> TransactionListSummary:
    """Totals, day totals and category counts over every page of a list.

    With flow-line filters the amounts are those of the matching lines, so
    they equal the drill-down amount the filters came from. Otherwise they are
    the listed transactions' own amounts.
    """
    if lines is not None:
        # Flow lines hold effective KRW transactions only.
        source = (
            select(
                lines.c.transaction_id.label("id"),
                lines.c.date,
                lines.c.type,
                lines.c.amount,
                lines.c.effective_category_major.label("category"),
                *[
                    condition.label(f"category_{index}")
                    for index, condition in enumerate(category_conditions)
                ],
            )
            .where(
                *conditions,
                lines.c.transaction_id.in_(
                    unfiltered_query.with_only_columns(canonical.c.id)
                ),
            )
            .subquery("summary_rows")
        )
        countable = true()
    else:
        source = (
            unfiltered_query.with_only_columns(
                canonical.c.id,
                canonical.c.date,
                canonical.c.type,
                canonical.c.amount,
                canonical.c.effective_category_major.label("category"),
                canonical.c.currency,
                canonical.c.is_deleted,
                canonical.c.merged_into_id,
                *[
                    condition.label(f"category_{index}")
                    for index, condition in enumerate(category_conditions)
                ],
            )
            .where(*conditions)
            .subquery("summary_rows")
        )
        countable = and_(
            _is_metric_currency(source.c.currency),
            source.c.is_deleted.is_(False),
            source.c.merged_into_id.is_(None),
        )
    in_type = source.c.type.in_(types) if types else true()
    in_category = [
        in_type,
        *(source.c[f"category_{index}"] for index in range(len(category_conditions))),
    ]

    def amount(condition: ColumnElement[bool], value: ColumnElement) -> ColumnElement:
        return func.coalesce(
            func.sum(case((and_(countable, condition), value), else_=0)), 0
        )

    expense = amount(source.c.type == EXPENSE, -source.c.amount).label("expense_net")
    income = amount(source.c.type == INCOME, source.c.amount).label("income")
    transfer = source.c.type == TRANSFER
    counted = func.count(source.c.id.distinct()).filter(countable).label("counted")
    row = (
        await db_session.execute(
            select(
                expense,
                income,
                amount(and_(transfer, source.c.amount > 0), source.c.amount).label(
                    "transfer_in"
                ),
                amount(and_(transfer, source.c.amount < 0), -source.c.amount).label(
                    "transfer_out"
                ),
                counted,
            ).where(*in_category)
        )
    ).one()
    day_rows = (
        (
            await db_session.execute(
                select(source.c.date, expense, income, counted)
                .where(*in_category, source.c.date.in_(dates))
                .group_by(source.c.date)
                .order_by(source.c.date.desc())
            )
        ).all()
        if dates
        else []
    )
    category = func.coalesce(source.c.category, "")
    category_rows = await db_session.execute(
        select(category.label("category"), func.count(source.c.id.distinct()))
        .where(in_type)
        .group_by(category)
        .order_by(func.count(source.c.id.distinct()).desc(), category.asc())
    )
    type_category_rows = await db_session.execute(
        select(source.c.type, category, func.count(source.c.id.distinct()))
        .group_by(source.c.type, category)
        .order_by(
            source.c.type, func.count(source.c.id.distinct()).desc(), category.asc()
        )
    )
    type_rows = await db_session.execute(
        select(source.c.type, func.count(source.c.id.distinct()))
        .group_by(source.c.type)
        .order_by(source.c.type)
    )
    return TransactionListSummary(
        amount_basis="transactions" if lines is None else "matching_flow_lines",
        totals=TransactionListTotals(
            expense_net=int(row.expense_net),
            income=int(row.income),
            transfer_in=int(row.transfer_in),
            transfer_out=int(row.transfer_out),
            transaction_count=int(row.counted),
            excluded_transaction_count=total - int(row.counted),
        ),
        day_totals=[
            TransactionDayTotal(
                date=day.date,
                expense_net=int(day.expense_net),
                income=int(day.income),
                transaction_count=int(day.counted),
            )
            for day in day_rows
        ],
        type_category_counts=[
            TransactionTypeCategoryCount(
                type=kind, category_major=name, transaction_count=int(count)
            )
            for kind, name, count in type_category_rows
        ],
        type_counts=[
            TransactionTypeCount(type=kind, transaction_count=int(count))
            for kind, count in type_rows
        ],
        category_counts=[
            TransactionCategoryCount(category_major=name, transaction_count=int(count))
            for name, count in category_rows
        ],
    )


def _transaction_order_by(
    canonical: FromClause, sort: TransactionSort
) -> tuple[ColumnElement, ...]:
    columns = (canonical.c.date, canonical.c.time, canonical.c.id)
    if sort == "date_asc":
        return tuple(column.asc() for column in columns)
    latest_first = tuple(column.desc() for column in columns)
    if sort == "date_desc":
        return latest_first
    # PostgreSQL abs(int) overflows at INT_MIN. Widen before taking the
    # absolute value so sorting works for all stored amounts.
    abs_amount = func.abs(cast(canonical.c.amount, BigInteger))
    amount_order = abs_amount.desc() if sort == "abs_amount_desc" else abs_amount.asc()
    return (amount_order, *latest_first)


async def _with_axes(
    db_session: AsyncSession, items: list[TransactionResponse]
) -> list[TransactionResponse]:
    """Fill the resolved axes from vw_transaction_nature / vw_metric_flow_lines."""
    if not items:
        return []
    ids = [item.id for item in items]
    axes = await load_transaction_axes(db_session, ids)
    membership = {
        tx_id: {"one_off_event_id": event_id, "one_off_event_name": name}
        for tx_id, event_id, name in await db_session.execute(
            select(OneOffEventMember.transaction_id, OneOffEvent.id, OneOffEvent.name)
            .join(OneOffEvent, OneOffEvent.id == OneOffEventMember.event_id)
            .where(OneOffEventMember.transaction_id.in_(ids))
        )
    }
    edited_ids = set(
        (
            await db_session.scalars(
                select(TransactionNatureOverride.transaction_id).where(
                    TransactionNatureOverride.transaction_id.in_(ids),
                    TransactionNatureOverride.source.in_(("user", "legacy_edit")),
                )
            )
        ).all()
    )
    return [
        item.model_copy(
            update={
                **(axes[item.id].model_dump() if item.id in axes else {}),
                "is_edited": item.is_edited or item.id in edited_ids,
                **membership.get(item.id, {}),
            }
        )
        for item in items
    ]


async def _one_with_axes(
    db_session: AsyncSession, item: TransactionResponse
) -> TransactionResponse:
    return (await _with_axes(db_session, [item]))[0]


async def list_transaction_filter_options(
    db_session: AsyncSession,
    *,
    include_deleted: bool,
    include_merged: bool,
) -> TransactionFilterOptionsResponse:
    canonical = build_transactions_effective_select(
        include_deleted=include_deleted,
        include_merged=include_merged,
    ).subquery("vw_transactions_effective")

    category_rows = await db_session.execute(
        select(canonical.c.effective_category_major)
        .where(canonical.c.effective_category_major.is_not(None))
        .distinct()
        .order_by(canonical.c.effective_category_major.asc())
    )
    category_minor_rows = await db_session.execute(
        select(
            canonical.c.effective_category_major, canonical.c.effective_category_minor
        )
        .where(canonical.c.effective_category_major.is_not(None))
        .where(canonical.c.effective_category_minor.is_not(None))
        .distinct()
        .order_by(
            canonical.c.effective_category_major.asc(),
            canonical.c.effective_category_minor.asc(),
        )
    )
    payment_method_rows = await db_session.execute(
        select(canonical.c.payment_method)
        .where(canonical.c.payment_method.is_not(None))
        .distinct()
        .order_by(canonical.c.payment_method.asc())
    )

    category_minor_options_by_major: dict[str, list[str]] = defaultdict(list)
    category_minor_options: list[str] = []
    seen_minor_options: set[str] = set()
    for major, minor in category_minor_rows.all():
        if not major or not minor:
            continue
        category_minor_options_by_major[major].append(minor)
        if minor not in seen_minor_options:
            seen_minor_options.add(minor)
            category_minor_options.append(minor)

    return TransactionFilterOptionsResponse(
        category_options=[row[0] for row in category_rows.all() if row[0]],
        category_minor_options=category_minor_options,
        category_minor_options_by_major=dict(category_minor_options_by_major),
        payment_method_options=[row[0] for row in payment_method_rows.all() if row[0]],
    )


async def summarize_transactions(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    group_by: TransactionGroupBy,
    tx_type: TransactionTypeFilter,
) -> TransactionSummaryResponse:
    transactions = await _load_filtered_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        category_major=None,
        payment_method=None,
        tx_type=tx_type,
        source="all",
        is_edited="all",
        include_deleted=False,
        include_merged=False,
        search=None,
    )

    grouped: dict[str, int] = defaultdict(int)
    for transaction in transactions:
        grouped[_period_key(transaction["date"], group_by)] += transaction["amount"]

    return TransactionSummaryResponse(
        basis=TransactionSummaryBasis(
            aggregation_surface="raw_transactions_effective",
            amount_sign_convention="raw_signed_amount",
            included_types=_included_transaction_types(tx_type),
            excluded_types=_excluded_transaction_types(tx_type),
            includes_loan_repayments=tx_type in {"all", "income_expense", "지출"},
            excludes_deleted=True,
            excludes_merged=True,
            canonical_cashflow_equivalent=False,
        ),
        items=[
            TransactionSummaryItem(period=period, amount=amount)
            for period, amount in sorted(grouped.items())
        ],
    )


async def summarize_by_category(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    level: str,
    tx_type: TransactionTypeFilter,
) -> CategorySummaryResponse:
    transactions = await _load_filtered_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        category_major=None,
        payment_method=None,
        tx_type=tx_type,
        source="all",
        is_edited="all",
        include_deleted=False,
        include_merged=False,
        search=None,
    )
    grouped: dict[str, int] = defaultdict(int)
    for transaction in transactions:
        category = (
            transaction["effective_category_major"]
            if level == "major"
            else transaction["effective_category_minor"]
        )
        grouped[category or "미분류"] += transaction["amount"]

    items = [
        CategorySummaryItem(category=category, amount=amount)
        for category, amount in sorted(
            grouped.items(), key=lambda item: (item[1], item[0])
        )
    ]
    return CategorySummaryResponse(items=items)


async def summarize_by_payment_method(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
) -> PaymentMethodSummaryResponse:
    transactions = await _load_filtered_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        category_major=None,
        payment_method=None,
        tx_type="all",
        source="all",
        is_edited="all",
        include_deleted=False,
        include_merged=False,
        search=None,
    )
    grouped: dict[str | None, int] = defaultdict(int)
    for transaction in transactions:
        grouped[transaction["payment_method"]] += transaction["amount"]

    return PaymentMethodSummaryResponse(
        items=[
            PaymentMethodSummaryItem(payment_method=payment_method, amount=amount)
            for payment_method, amount in sorted(
                grouped.items(), key=lambda item: (item[1], item[0] or "")
            )
        ]
    )


async def summarize_category_timeline(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    level: str,
    tx_type: TransactionTypeFilter,
) -> CategoryTimelineResponse:
    transactions = await _load_filtered_transactions(
        db_session,
        start_date=start_date,
        end_date=end_date,
        category_major=None,
        payment_method=None,
        tx_type=tx_type,
        source="all",
        is_edited="all",
        include_deleted=False,
        include_merged=False,
        search=None,
    )
    grouped: dict[tuple[str, str], int] = defaultdict(int)
    for transaction in transactions:
        category = (
            transaction["effective_category_major"]
            if level == "major"
            else transaction["effective_category_minor"]
        )
        grouped[(_period_key(transaction["date"], "month"), category or "미분류")] += (
            transaction["amount"]
        )

    return CategoryTimelineResponse(
        items=[
            CategoryTimelineItem(period=period, category=category, amount=amount)
            for (period, category), amount in sorted(grouped.items())
        ]
    )


async def create_transaction(
    db_session: AsyncSession,
    payload: TransactionCreateRequest,
) -> TransactionResponse:
    payload_data = payload.model_dump()
    payload_data["merchant"] = _normalized_merchant(
        merchant=payload_data.get("merchant"),
        description=payload_data["description"],
    )
    transaction = Transaction(
        **payload_data,
        source="manual",
    )
    db_session.add(transaction)
    await db_session.commit()
    await db_session.refresh(transaction)
    return await _one_with_axes(db_session, _serialize_transaction_model(transaction))


async def update_transaction(
    db_session: AsyncSession,
    transaction_id: int,
    payload: TransactionUpdateRequest,
) -> TransactionResponse:
    update_fields = payload.model_dump(exclude_unset=True)
    if "type_user" in update_fields:
        # Locks first, so an import or a link writer never sees half a change.
        await lock_for_type_change(db_session, transaction_id)
    transaction = await _get_transaction_or_404(db_session, transaction_id)
    type_user = update_fields.pop("type_user", transaction.type_user)
    _apply_transaction_updates(transaction, update_fields)
    await apply_type_change(db_session, transaction, type_user)
    await db_session.commit()
    await db_session.refresh(transaction)
    return await _one_with_axes(db_session, _serialize_transaction_model(transaction))


async def get_transaction(
    db_session: AsyncSession,
    transaction_id: int,
) -> TransactionResponse:
    return await _one_with_axes(
        db_session,
        _serialize_transaction_model(
            await _get_transaction_or_404(db_session, transaction_id)
        ),
    )


def _apply_transaction_updates(transaction: Transaction, fields: dict) -> None:
    for field, value in fields.items():
        if field == "merchant":
            value = _normalized_merchant(
                merchant=value, description=transaction.description
            )
        setattr(transaction, field, value)


async def soft_delete_transaction(
    db_session: AsyncSession,
    transaction_id: int,
) -> None:
    transaction = await _get_transaction_or_404(db_session, transaction_id)
    transaction.is_deleted = True
    await refresh_linked_loan_estimates(db_session, [transaction.id])
    await db_session.commit()


async def restore_transaction(
    db_session: AsyncSession,
    transaction_id: int,
) -> TransactionResponse:
    transaction = await _get_transaction_or_404(db_session, transaction_id)
    transaction.is_deleted = False
    await refresh_linked_loan_estimates(db_session, [transaction.id])
    await db_session.commit()
    await db_session.refresh(transaction)
    return await _one_with_axes(db_session, _serialize_transaction_model(transaction))


async def preview_bulk_transaction_mutation(
    db_session: AsyncSession,
    payload: TransactionBulkMutationRequest,
    *,
    target_deleted_state: bool,
) -> TransactionBulkMutationPreview:
    transactions = await _load_bulk_mutation_targets(
        db_session,
        payload,
        target_deleted_state=target_deleted_state,
    )
    return _build_bulk_mutation_preview(transactions)


async def bulk_delete_transactions(
    db_session: AsyncSession,
    payload: TransactionBulkMutationRequest,
) -> TransactionBulkMutationResponse:
    transactions = await _load_bulk_mutation_targets(
        db_session,
        payload,
        target_deleted_state=True,
    )
    preview = _build_bulk_mutation_preview(transactions)
    for transaction in transactions:
        transaction.is_deleted = True
    await refresh_linked_loan_estimates(db_session, [row.id for row in transactions])
    await db_session.commit()
    return TransactionBulkMutationResponse(updated=len(transactions), preview=preview)


async def bulk_restore_transactions(
    db_session: AsyncSession,
    payload: TransactionBulkMutationRequest,
) -> TransactionBulkMutationResponse:
    transactions = await _load_bulk_mutation_targets(
        db_session,
        payload,
        target_deleted_state=False,
    )
    preview = _build_bulk_mutation_preview(transactions)
    for transaction in transactions:
        transaction.is_deleted = False
    await refresh_linked_loan_estimates(db_session, [row.id for row in transactions])
    await db_session.commit()
    return TransactionBulkMutationResponse(updated=len(transactions), preview=preview)


async def bulk_update_transactions(
    db_session: AsyncSession,
    payload: TransactionBulkUpdateRequest,
) -> TransactionBulkUpdateResponse:
    result = await db_session.execute(
        select(Transaction).where(Transaction.id.in_(payload.ids))
    )
    transactions = result.scalars().all()
    update_fields = payload.model_dump(exclude={"ids"}, exclude_unset=True)
    for transaction in transactions:
        _apply_transaction_updates(transaction, update_fields)
    await db_session.commit()
    return TransactionBulkUpdateResponse(updated=len(transactions))


async def refresh_linked_loan_estimates(
    db_session: AsyncSession,
    transaction_ids: list[int],
) -> None:
    if not transaction_ids:
        return
    account_ids = set(
        (
            await db_session.scalars(
                select(LoanTransactionLink.loan_account_id)
                .where(LoanTransactionLink.transaction_id.in_(transaction_ids))
                .distinct()
            )
        ).all()
    )
    if account_ids:
        from app.services.loan_mapping_service import (
            apply_loan_repayment_estimates_for_accounts,
        )

        await apply_loan_repayment_estimates_for_accounts(
            db_session, account_ids=account_ids
        )


async def _load_bulk_mutation_targets(
    db_session: AsyncSession,
    payload: TransactionBulkMutationRequest,
    *,
    target_deleted_state: bool,
) -> list[Transaction]:
    result = await db_session.execute(
        select(Transaction)
        .where(Transaction.id.in_(payload.ids))
        .where(Transaction.is_deleted.is_(not target_deleted_state))
        .order_by(Transaction.date.asc(), Transaction.time.asc(), Transaction.id.asc())
    )
    return list(result.scalars().all())


def _build_bulk_mutation_preview(
    transactions: list[Transaction],
) -> TransactionBulkMutationPreview:
    if not transactions:
        return TransactionBulkMutationPreview(
            count=0,
            period_start=None,
            period_end=None,
            expense_total=0,
            representative_merchants=[],
        )
    dates = [transaction.date for transaction in transactions]
    merchant_totals: dict[str, int] = defaultdict(int)
    expense_total = 0
    for transaction in transactions:
        amount = -transaction.amount if transaction.effective_type == "지출" else 0
        expense_total += amount
        merchant_totals[transaction.merchant or transaction.description] += amount
    representative_merchants = [
        merchant
        for merchant, _amount in sorted(
            merchant_totals.items(),
            key=lambda item: (-item[1], item[0]),
        )[:5]
    ]
    return TransactionBulkMutationPreview(
        count=len(transactions),
        period_start=min(dates),
        period_end=max(dates),
        expense_total=expense_total,
        representative_merchants=representative_merchants,
    )


async def _load_filtered_transactions(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    category_major: str | None,
    payment_method: str | None,
    tx_type: TransactionTypeFilter,
    source: TransactionSourceFilter,
    is_edited: str,
    include_deleted: bool,
    include_merged: bool,
    search: str | None,
) -> list[RowMapping]:
    query, canonical = _build_transaction_query(
        source=source,
        is_edited=is_edited,
        include_deleted=include_deleted,
        include_merged=include_merged,
        search=search,
    )
    conditions = _transaction_field_conditions(
        canonical,
        start_date=start_date,
        end_date=end_date,
        tx_type=tx_type,
        category_major=category_major,
        payment_method=payment_method,
    )
    result = await db_session.execute(
        query.where(*conditions).order_by(
            canonical.c.date.asc(), canonical.c.time.asc(), canonical.c.id.asc()
        )
    )
    return result.mappings().all()


def _build_transaction_query(
    *,
    source: TransactionSourceFilter,
    is_edited: str,
    include_deleted: bool,
    include_merged: bool,
    search: str | None,
) -> tuple[Select, FromClause]:
    canonical = build_transactions_effective_select(
        include_deleted=include_deleted,
        include_merged=include_merged,
    ).subquery("vw_transactions_effective")
    query = select(canonical)
    if source != "all":
        query = query.where(canonical.c.source == source)
    if is_edited == "true":
        query = query.where(canonical.c.is_edited.is_(True))
    elif is_edited == "false":
        query = query.where(canonical.c.is_edited.is_(False))

    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                canonical.c.description.ilike(pattern),
                canonical.c.merchant.ilike(pattern),
                canonical.c.memo.ilike(pattern),
                canonical.c.payment_method.ilike(pattern),
            )
        )
    return query, canonical


def _transaction_field_conditions(
    basis: FromClause,
    *,
    start_date: date | None,
    end_date: date | None,
    tx_type: TransactionTypeFilter,
    category_major: str | None,
    payment_method: str | None,
    category_minor: str | None = None,
    merchant: str | None = None,
) -> list[ColumnElement[bool]]:
    """Use posting transaction fields or one flow line, never a mix of the two."""
    columns = basis.c
    conditions: list[ColumnElement[bool]] = []
    if start_date is not None:
        conditions.append(columns.date >= start_date)
    if end_date is not None:
        conditions.append(columns.date <= end_date)
    if tx_type != "all":
        conditions.append(columns.type.in_(_included_transaction_types(tx_type)))
    if category_major is not None:
        conditions.append(
            func.coalesce(columns.effective_category_major, "") == category_major
        )
    if category_minor is not None:
        conditions.append(
            func.coalesce(columns.effective_category_minor, "") == category_minor
        )
    if merchant is not None:
        conditions.append(columns.merchant == merchant)
    if payment_method is not None:
        conditions.append(columns.payment_method == payment_method)
    return conditions


async def _get_transaction_or_404(
    db_session: AsyncSession,
    transaction_id: int,
) -> Transaction:
    transaction = await db_session.get(Transaction, transaction_id)
    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found."
        )
    return transaction


def _serialize_transaction_model(transaction: Transaction) -> TransactionResponse:
    return TransactionResponse(
        id=transaction.id,
        date=transaction.date,
        time=transaction.time,
        type=transaction.effective_type,
        type_original=transaction.type,
        type_user=transaction.type_user,
        category_major=transaction.category_major,
        category_minor=transaction.category_minor,
        category_major_user=transaction.category_major_user,
        category_minor_user=transaction.category_minor_user,
        effective_category_major=_effective_category_major(transaction),
        effective_category_minor=_effective_category_minor(transaction),
        description=transaction.description,
        merchant=transaction.merchant,
        amount=transaction.amount,
        currency=transaction.currency,
        payment_method=transaction.payment_method,
        memo=transaction.memo,
        is_deleted=transaction.is_deleted,
        merged_into_id=transaction.merged_into_id,
        is_edited=_is_edited(transaction),
        source=transaction.source,
        created_at=transaction.created_at,
        updated_at=transaction.updated_at,
    )


def _serialize_transaction_row(transaction: RowMapping) -> TransactionResponse:
    return TransactionResponse(
        id=transaction["id"],
        date=transaction["date"],
        time=transaction["time"],
        type=transaction["type"],
        type_original=transaction["type_original"],
        type_user=transaction["type_user"],
        category_major=transaction["category_major"],
        category_minor=transaction["category_minor"],
        category_major_user=transaction["category_major_user"],
        category_minor_user=transaction["category_minor_user"],
        effective_category_major=transaction["effective_category_major"],
        effective_category_minor=transaction["effective_category_minor"],
        description=transaction["description"],
        merchant=transaction["merchant"],
        amount=transaction["amount"],
        currency=transaction["currency"],
        payment_method=transaction["payment_method"],
        memo=transaction["memo"],
        is_deleted=transaction["is_deleted"],
        merged_into_id=transaction["merged_into_id"],
        is_edited=transaction["is_edited"],
        source=transaction["source"],
        created_at=transaction["created_at"],
        updated_at=transaction["updated_at"],
    )


def _effective_category_major(transaction: Transaction) -> str:
    return transaction.category_major_user or transaction.category_major


def _effective_category_minor(transaction: Transaction) -> str | None:
    return transaction.category_minor_user or transaction.category_minor


def _is_edited(transaction: Transaction) -> bool:
    return any(
        (
            transaction.type_user is not None,
            transaction.category_major_user is not None,
            transaction.category_minor_user is not None,
            transaction.memo is not None,
            transaction.merchant != transaction.description,
        )
    )


def _normalized_merchant(*, merchant: str | None, description: str) -> str:
    if merchant is None:
        return description

    normalized = merchant.strip()
    return normalized or description


def _period_key(tx_date: date, group_by: TransactionGroupBy) -> str:
    if group_by == "day":
        return tx_date.isoformat()
    if group_by == "week":
        iso_year, iso_week, _ = tx_date.isocalendar()
        return f"{iso_year}-W{iso_week:02d}"
    return tx_date.strftime("%Y-%m")


def _included_transaction_types(tx_type: TransactionTypeFilter) -> list[str]:
    if tx_type == "all":
        return ["지출", "수입", "이체"]
    if tx_type == "income_expense":
        return ["지출", "수입"]
    return [tx_type]


def _excluded_transaction_types(tx_type: TransactionTypeFilter) -> list[str]:
    return [
        item
        for item in ["지출", "수입", "이체"]
        if item not in _included_transaction_types(tx_type)
    ]
