"""Two-axis transaction nature (T056): human-managed inputs and their read side.

- Category adjustability defaults, recurring commitments (정기 지급 묶음), and
  transaction-level adjustability are written only by explicit API calls.
- Resolution (precedence) lives in SQL: ``vw_transaction_nature``.
"""

from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
import re

from fastapi import HTTPException, status
from sqlalchemy import case, delete, exists, func, inspect, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.nature_axes import (
    CategoryAdjustabilityDefault,
    RecurringCommitment,
    TransactionNatureOverride,
)
from app.models.one_off_event import OneOffEventMember
from app.models.transaction import Transaction, effective_type_expression
from app.schemas.bulk_transaction_edit import BulkTransactionEditResponse
from app.services.bulk_transaction_edit_service import (
    bulk_transaction_edit,
    lock_transaction_rows,
)
from app.services.recurring_configuration_lock import lock_recurring_configuration
from app.services.upload_rollback_service import lock as lock_upload_rollback
from app.schemas.nature_axes import (
    BulkTransactionAdjustabilityRequest,
    CategoryAdjustabilityDefaultListResponse,
    CategoryAdjustabilityDefaultRequest,
    CategoryAdjustabilityDefaultResponse,
    MembershipAction,
    MembershipMode,
    MembershipRejection,
    NatureCommitmentRef,
    NatureLevels,
    RecurringCommitmentBulkDeleteRequest,
    RecurringCommitmentMergeRequest,
    RecurringMergeSuggestion,
    _check_merchant_match,
    RecurringCommitmentCreateRequest,
    RecurringCommitmentListResponse,
    RecurringCommitmentMember,
    RecurringCommitmentMembersResponse,
    RecurringCommitmentOverlap,
    RecurringCommitmentResponse,
    RecurringCommitmentUpdateRequest,
    RecurringMembershipTransaction,
    TransactionMembershipRequest,
    TransactionNatureResponse,
    _check_cycle_and_dates,
)
from app.services.metric_views import (
    EXPENSE,
    METRIC_CURRENCY,
    TRANSACTION_NATURE_VIEW,
    _is_effective,
    commitment_match_order,
    commitment_match_predicate,
    inherited_category_commitment_join,
)


_CHUNK = 500


# --------------------------------------------------------------------------
# Membership helpers (same predicate as vw_transaction_nature).
# --------------------------------------------------------------------------


async def find_rule_commitment_id(
    db_session: AsyncSession,
    *,
    merchant: str,
    category_major: str,
    category_minor: str | None,
    on_date: date,
) -> int | None:
    commitments = RecurringCommitment.__table__
    return await db_session.scalar(
        select(commitments.c.id)
        .where(
            commitment_match_predicate(
                commitments,
                merchant=merchant,
                category_major=category_major,
                category_minor=category_minor,
                on_date=on_date,
            )
        )
        .order_by(*commitment_match_order(commitments))
        .limit(1)
    )


def _effective_category(transaction: Transaction) -> tuple[str, str | None]:
    """Same as the views: COALESCE(user override, imported category)."""
    return (
        transaction.category_major_user
        if transaction.category_major_user is not None
        else transaction.category_major,
        transaction.category_minor_user
        if transaction.category_minor_user is not None
        else transaction.category_minor,
    )


async def _rule_commitment_for(
    db_session: AsyncSession, transaction: Transaction
) -> int | None:
    major, minor = _effective_category(transaction)
    return await find_rule_commitment_id(
        db_session,
        merchant=transaction.merchant,
        category_major=major,
        category_minor=minor,
        on_date=transaction.date,
    )


def _is_empty(override: TransactionNatureOverride) -> bool:
    return (
        override.adjustability is None
        and override.commitment_id is None
        and not override.excluded_from_commitments
        and not override.installment_link_unconfirmed
        and not override.necessity_conflict
    )


async def _store_or_drop(
    db_session: AsyncSession, override: TransactionNatureOverride
) -> None:
    state = inspect(override)
    if _is_empty(override):
        if state.persistent:
            await db_session.delete(override)
        elif state.pending:
            db_session.expunge(override)
        return
    if state.transient:
        db_session.add(override)


# --------------------------------------------------------------------------
# Old-column write-through.
# --------------------------------------------------------------------------


async def move_nature_override(
    db_session: AsyncSession,
    *,
    old_transaction_id: int,
    new_transaction_id: int,
) -> None:
    """Carry the new-axis classification to a re-import replacement row.

    Called where the safe-apply import already moves loan/installment links.
    When the old row was a bundle member by rule and the replacement's
    merchant/category no longer matches that bundle, the membership is pinned
    explicitly so the replacement keeps the same commitment.
    """
    old = await db_session.get(Transaction, old_transaction_id)
    new = await db_session.get(Transaction, new_transaction_id)
    if old is None or new is None:
        return
    override = await db_session.get(TransactionNatureOverride, old_transaction_id)
    pinned: int | None = None
    if (
        # A bundle resting under a corrected type (T101) must come back with it.
        EXPENSE in (old.type, old.effective_type)
        and not (override is not None and override.excluded_from_commitments)
        and not (override is not None and override.commitment_id is not None)
    ):
        old_commitment = await _rule_commitment_for(db_session, old)
        if old_commitment is not None and old_commitment != (
            await _rule_commitment_for(db_session, new)
        ):
            pinned = old_commitment
    if override is None and pinned is None:
        return
    target = await db_session.get(TransactionNatureOverride, new_transaction_id)
    if target is None:
        target = TransactionNatureOverride(
            transaction_id=new_transaction_id,
            excluded_from_commitments=False,
            installment_link_unconfirmed=False,
            necessity_conflict=False,
            source=override.source if override is not None else "user",
        )
        db_session.add(target)
    if override is not None:
        target.adjustability = override.adjustability
        target.commitment_id = override.commitment_id
        target.excluded_from_commitments = override.excluded_from_commitments
        target.installment_link_unconfirmed = override.installment_link_unconfirmed
        target.necessity_conflict = override.necessity_conflict
        target.source = override.source
        await db_session.delete(override)
    if pinned is not None:
        target.commitment_id = pinned
    await db_session.flush()


# --------------------------------------------------------------------------
# Category adjustability defaults.
# --------------------------------------------------------------------------


def _serialize_default(
    row: CategoryAdjustabilityDefault,
) -> CategoryAdjustabilityDefaultResponse:
    return CategoryAdjustabilityDefaultResponse.model_validate(
        row, from_attributes=True
    )


async def list_category_defaults(
    db_session: AsyncSession,
) -> CategoryAdjustabilityDefaultListResponse:
    rows = (
        await db_session.scalars(
            select(CategoryAdjustabilityDefault).order_by(
                CategoryAdjustabilityDefault.category_major,
                CategoryAdjustabilityDefault.category_minor.is_not(None),
                CategoryAdjustabilityDefault.category_minor,
            )
        )
    ).all()
    return CategoryAdjustabilityDefaultListResponse(
        items=[_serialize_default(row) for row in rows]
    )


async def set_category_default(
    db_session: AsyncSession, payload: CategoryAdjustabilityDefaultRequest
) -> CategoryAdjustabilityDefaultResponse:
    minor = (payload.category_minor or "").strip() or None
    major = payload.category_major.strip()
    row = await db_session.scalar(
        select(CategoryAdjustabilityDefault).where(
            CategoryAdjustabilityDefault.category_major == major,
            CategoryAdjustabilityDefault.category_minor.is_not_distinct_from(minor),
        )
    )
    if row is None:
        row = CategoryAdjustabilityDefault(category_major=major, category_minor=minor)
        db_session.add(row)
    row.adjustability = payload.adjustability
    await db_session.commit()
    await db_session.refresh(row)
    return _serialize_default(row)


async def delete_category_default(db_session: AsyncSession, default_id: int) -> None:
    row = await db_session.get(CategoryAdjustabilityDefault, default_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category default not found")
    await db_session.delete(row)
    await db_session.commit()


# --------------------------------------------------------------------------
# Recurring commitments (정기 지급 묶음).
# --------------------------------------------------------------------------


async def _member_stats(
    db_session: AsyncSession, commitment_ids: list[int] | None = None
) -> dict[int, tuple[int, date | None, date | None]]:
    nature = TRANSACTION_NATURE_VIEW
    query = (
        select(
            nature.c.recurring_commitment_id,
            func.count(),
            func.min(nature.c.date),
            func.max(nature.c.date),
        )
        .where(nature.c.recurring_commitment_id.is_not(None))
        .group_by(nature.c.recurring_commitment_id)
    )
    if commitment_ids is not None:
        query = query.where(nature.c.recurring_commitment_id.in_(commitment_ids))
    stats: dict[int, tuple[int, date | None, date | None]] = {}
    for commitment_id, count, first, last in (await db_session.execute(query)).all():
        stats[int(commitment_id)] = (
            int(count),
            date.fromisoformat(first) if isinstance(first, str) else first,
            date.fromisoformat(last) if isinstance(last, str) else last,
        )
    return stats


def _serialize_commitment(
    row: RecurringCommitment,
    stats: dict[int, tuple[int, date | None, date | None]],
) -> RecurringCommitmentResponse:
    count, first, last = stats.get(row.id, (0, None, None))
    return RecurringCommitmentResponse(
        id=row.id,
        label=row.label,
        match_scope=row.match_scope,  # type: ignore[arg-type]
        merchant=row.merchant,
        merchant_match=row.merchant_match,
        category_major=row.category_major,
        category_minor=row.category_minor,
        cycle=row.cycle,  # type: ignore[arg-type]
        total_count=row.total_count,
        amount_kind=row.amount_kind,  # type: ignore[arg-type]
        adjustability=row.adjustability,  # type: ignore[arg-type]
        start_date=row.start_date,
        end_date=row.end_date,
        origin=row.origin,  # type: ignore[arg-type]
        memo=row.memo,
        attributes_confirmed_at=row.attributes_confirmed_at,
        needs_attribute_confirmation=(
            row.origin == "migration" and row.attributes_confirmed_at is None
        ),
        observed_transaction_count=count,
        first_observed_date=first,
        last_observed_date=last,
        low_observation=row.origin == "migration"
        and row.attributes_confirmed_at is None
        and count <= 1,
        member_transaction_count=count,
        first_member_date=first,
        last_member_date=last,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def merge_suggestions(
    rows: list[RecurringCommitment],
) -> list[RecurringMergeSuggestion]:
    groups: dict[tuple[str, str | None, str], list[RecurringCommitment]] = {}
    for row in rows:
        if row.match_scope != "merchant" or not row.merchant:
            continue
        stem = "".join(re.sub(r"[0-9]+$", "", row.merchant.strip()).split()).lower()
        if len(stem) >= 2:
            groups.setdefault(
                (row.category_major, row.category_minor, stem), []
            ).append(row)
    return [
        RecurringMergeSuggestion(
            ids=sorted(r.id for r in group),
            suggested_prefix=key[2],
            target_id=min(r.id for r in group),
        )
        for key, group in groups.items()
        if len(group) >= 2
    ]


async def list_commitments(db_session: AsyncSession) -> RecurringCommitmentListResponse:
    rows = (
        await db_session.scalars(
            select(RecurringCommitment).order_by(RecurringCommitment.id)
        )
    ).all()
    stats = await _member_stats(db_session)
    return RecurringCommitmentListResponse(
        items=[_serialize_commitment(row, stats) for row in rows],
        merge_suggestions=merge_suggestions(rows),
        pending_confirmation_count=sum(
            row.origin == "migration" and row.attributes_confirmed_at is None
            for row in rows
        ),
    )


async def _commitment_or_404(
    db_session: AsyncSession, commitment_id: int
) -> RecurringCommitment:
    row = await db_session.get(RecurringCommitment, commitment_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurring commitment not found")
    return row


async def _respond(
    db_session: AsyncSession, row: RecurringCommitment
) -> RecurringCommitmentResponse:
    await db_session.commit()
    await db_session.refresh(row)
    return _serialize_commitment(row, await _member_stats(db_session, [row.id]))


async def create_commitment(
    db_session: AsyncSession, payload: RecurringCommitmentCreateRequest
) -> RecurringCommitmentResponse:
    await lock_recurring_configuration(db_session)
    data = payload.model_dump()
    data["merchant"] = (data["merchant"] or "").strip() or None
    data["category_minor"] = (data["category_minor"] or "").strip() or None
    row = RecurringCommitment(**data, origin="user")
    db_session.add(row)
    return await _respond(db_session, row)


async def update_commitment(
    db_session: AsyncSession,
    commitment_id: int,
    payload: RecurringCommitmentUpdateRequest,
) -> RecurringCommitmentResponse:
    await lock_recurring_configuration(db_session)
    row = await _commitment_or_404(db_session, commitment_id)
    changes = payload.model_dump(exclude_unset=True)
    confirm_attributes = changes.pop("confirm_attributes", False)
    if changes.get("category_major", "set") is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "category_major cannot be null"
        )
    if changes.get("match_scope", "set") is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "match_scope cannot be null"
        )
    for field, value in changes.items():
        setattr(row, field, value)
    if row.match_scope == "merchant" and not (row.merchant or "").strip():
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "merchant is required for match_scope=merchant",
        )
    if row.match_scope == "category":
        row.merchant = None
    try:
        if "merchant" in changes:
            row.merchant = (row.merchant or "").strip() or None
        _check_merchant_match(row.match_scope, row.merchant_match, row.merchant)
        _check_cycle_and_dates(row.cycle, row.total_count, row.start_date, row.end_date)
    except ValueError as exc:
        await db_session.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    if row.origin == "migration" and (
        confirm_attributes or {"cycle", "amount_kind"}.intersection(changes)
    ):
        row.attributes_confirmed_at = datetime.now(timezone.utc)
    return await _respond(db_session, row)


async def end_commitment(
    db_session: AsyncSession, commitment_id: int, end_date: date
) -> RecurringCommitmentResponse:
    await lock_recurring_configuration(db_session)
    row = await _commitment_or_404(db_session, commitment_id)
    if row.start_date is not None and end_date < row.start_date:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "end_date must not be before start_date",
        )
    row.end_date = end_date
    return await _respond(db_session, row)


async def _delete_commitments(db_session: AsyncSession, ids: list[int]) -> None:
    rows = (
        await db_session.scalars(
            select(RecurringCommitment)
            .where(RecurringCommitment.id.in_(ids))
            .order_by(RecurringCommitment.id)
            .with_for_update()
        )
    ).all()
    if len(rows) != len(ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurring commitment not found")
    await db_session.execute(
        update(TransactionNatureOverride)
        .where(TransactionNatureOverride.commitment_id.in_(ids))
        .values(commitment_id=None)
    )
    for row in rows:
        await db_session.delete(row)
    await db_session.flush()
    await db_session.execute(
        delete(TransactionNatureOverride).where(
            TransactionNatureOverride.adjustability.is_(None),
            TransactionNatureOverride.commitment_id.is_(None),
            TransactionNatureOverride.excluded_from_commitments.is_(False),
            TransactionNatureOverride.installment_link_unconfirmed.is_(False),
            TransactionNatureOverride.necessity_conflict.is_(False),
        )
    )


async def bulk_delete_commitments(
    db_session: AsyncSession, payload: RecurringCommitmentBulkDeleteRequest
) -> None:
    await lock_recurring_configuration(db_session)
    await _delete_commitments(db_session, payload.ids)
    await db_session.commit()


async def delete_commitment(db_session: AsyncSession, commitment_id: int) -> None:
    await bulk_delete_commitments(
        db_session, RecurringCommitmentBulkDeleteRequest(ids=[commitment_id])
    )


async def merge_commitments(
    db_session: AsyncSession, payload: RecurringCommitmentMergeRequest
) -> RecurringCommitmentResponse:
    await lock_recurring_configuration(db_session)
    ids = [payload.target_id, *payload.source_ids]
    rows = (
        await db_session.scalars(
            select(RecurringCommitment)
            .where(RecurringCommitment.id.in_(ids))
            .order_by(RecurringCommitment.id)
            .with_for_update()
        )
    ).all()
    if len(rows) != len(ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurring commitment not found")
    target = next(row for row in rows if row.id == payload.target_id)
    if any(
        (row.category_major, row.category_minor)
        != (target.category_major, target.category_minor)
        for row in rows
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "All commitments must have the same category",
        )
    mode = payload.merchant_match or target.merchant_match
    merchant = (
        payload.merchant.strip() if payload.merchant is not None else target.merchant
    )
    try:
        _check_merchant_match(target.match_scope, mode, merchant)
        if target.match_scope == "merchant" and not merchant:
            raise ValueError("merchant is required")
        if target.match_scope == "category" and payload.merchant is not None:
            raise ValueError("category scope cannot have merchant")
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    target.merchant_match, target.merchant = mode, merchant
    # NULL 시작일은 제한 없음이므로 가장 이른 범위다. 종료일 등 속성은 대상 유지.
    target.start_date = (
        None
        if any(row.start_date is None for row in rows)
        else min(row.start_date for row in rows)
    )
    # 충돌은 대상 값을 유지하되 확인을 해제한다. 합치기가 속성 확인은 아니다.
    attrs = ("cycle", "total_count", "amount_kind", "adjustability", "end_date")
    if any(
        any(getattr(row, field) != getattr(target, field) for field in attrs)
        for row in rows
    ):
        target.attributes_confirmed_at = None
    await db_session.execute(
        update(TransactionNatureOverride)
        .where(TransactionNatureOverride.commitment_id.in_(payload.source_ids))
        .values(commitment_id=target.id)
    )
    for row in rows:
        if row.id != target.id:
            await db_session.delete(row)
    return await _respond(db_session, target)


# --------------------------------------------------------------------------
# Transaction-level adjustability and explanation.
# --------------------------------------------------------------------------


def _membership_ineligibility():
    tx = Transaction.__table__
    return case(
        (~_is_effective(tx), "inactive"),
        (effective_type_expression(tx.c) != EXPENSE, "not_expense"),
        (func.upper(tx.c.currency) != METRIC_CURRENCY, "not_krw"),
        (exists().where(LoanTransactionLink.transaction_id == tx.c.id), "loan_linked"),
        (
            exists().where(InstallmentTransactionLink.transaction_id == tx.c.id),
            "installment_linked",
        ),
        (
            exists().where(OneOffEventMember.transaction_id == tx.c.id),
            "one_off_member",
        ),
    )


def _rule_for_transaction(commitments):
    return commitment_match_predicate(
        commitments,
        merchant=Transaction.merchant,
        category_major=func.coalesce(
            Transaction.category_major_user, Transaction.category_major
        ),
        category_minor=func.coalesce(
            Transaction.category_minor_user, Transaction.category_minor
        ),
        on_date=Transaction.date,
    )


def _outside_period(on_date: date, start: date | None, end: date | None) -> bool:
    return (start is not None and on_date < start) or (
        end is not None and on_date > end
    )


def _commitment_ref(commitment: RecurringCommitment, match: str) -> NatureCommitmentRef:
    return NatureCommitmentRef.model_validate(
        {
            field: getattr(commitment, field) if field != "match" else match
            for field in NatureCommitmentRef.model_fields
        }
    )


async def list_commitment_members(
    db_session: AsyncSession, commitment_id: int
) -> RecurringCommitmentMembersResponse:
    commitment = await _commitment_or_404(db_session, commitment_id)
    tx = Transaction.__table__
    nature = TRANSACTION_NATURE_VIEW
    target = RecurringCommitment.__table__.alias("target_rule")
    other = RecurringCommitment.__table__.alias("other_rule")
    winner = RecurringCommitment.__table__.alias("winning_rule")
    matches_target = exists(
        select(target.c.id).where(
            target.c.id == commitment_id, _rule_for_transaction(target)
        )
    )
    matches_other = exists(
        select(other.c.id).where(
            other.c.id != commitment_id, _rule_for_transaction(other)
        )
    )
    winning_id = (
        select(other.c.id)
        .where(_rule_for_transaction(other))
        .order_by(*commitment_match_order(other))
        .limit(1)
        .scalar_subquery()
    )
    eligible = _membership_ineligibility().is_(None)
    is_member = nature.c.recurring_commitment_id == commitment_id
    columns = (
        tx.c.id.label("transaction_id"),
        tx.c.date,
        tx.c.merchant,
        tx.c.description,
        nature.c.effective_category_major,
        nature.c.effective_category_minor,
        tx.c.payment_method,
        tx.c.amount,
    )
    base = (
        select(*columns)
        .select_from(tx.join(nature, nature.c.transaction_id == tx.c.id))
        .order_by(tx.c.date.desc(), tx.c.id.desc())
    )
    member_rows = (
        await db_session.execute(
            base.add_columns(
                nature.c.commitment_match,
                eligible.label("membership_eligible"),
                nature.c.adjustability,
                nature.c.adjustability_source,
            ).where(is_member)
        )
    ).mappings()
    members = [
        RecurringCommitmentMember(
            **row,
            outside_period=_outside_period(
                row["date"], commitment.start_date, commitment.end_date
            ),
        )
        for row in member_rows
    ]
    diagnostic_rows = (
        await db_session.execute(
            base.add_columns(
                nature.c.excluded_from_commitments,
                nature.c.recurring_commitment_id,
                winner.c.id.label("rule_winner_id"),
                func.coalesce(
                    winner.c.label, winner.c.merchant, winner.c.category_major
                ).label("rule_winner_label"),
            )
            .outerjoin(winner, matches_other & (winner.c.id == winning_id))
            .where(
                eligible,
                matches_target,
                or_(nature.c.excluded_from_commitments, winner.c.id.is_not(None)),
            )
        )
    ).mappings()
    excluded: list[RecurringMembershipTransaction] = []
    overlaps: list[RecurringCommitmentOverlap] = []
    for row in diagnostic_rows:
        if row["excluded_from_commitments"]:
            excluded.append(RecurringMembershipTransaction.model_validate(row))
        if row["rule_winner_id"] is not None:
            overlaps.append(
                RecurringCommitmentOverlap(
                    **row, resolved_commitment_id=row["recurring_commitment_id"]
                )
            )
    return RecurringCommitmentMembersResponse(
        commitment_id=commitment_id,
        member_transaction_count=len(members),
        members=members,
        excluded_count=len(excluded),
        excluded=excluded,
        overlap_count=len(overlaps),
        overlaps=overlaps,
    )


@asynccontextmanager
async def _membership_write(db_session: AsyncSession):
    try:
        # Serialize against uploads, rollback, one-off writes and rule edits.
        await lock_upload_rollback(db_session)
        await lock_recurring_configuration(db_session)
        yield
        await db_session.commit()
    except Exception:
        await db_session.rollback()
        raise


def _reject_memberships(rejected: list[MembershipRejection]) -> None:
    if rejected:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "recurring_membership_rejected",
                "rejections": [rejection.model_dump() for rejection in rejected],
            },
        )


async def _validate_memberships(
    db_session: AsyncSession,
    ids: list[int],
    *,
    action: MembershipAction = "add",
    commitment_id: int | None = None,
) -> set[int]:
    tx = Transaction.__table__
    query = select(tx.c.id, _membership_ineligibility().label("reason")).where(
        tx.c.id.in_(ids)
    )
    if action != "add":
        nature = TRANSACTION_NATURE_VIEW
        target = RecurringCommitment.__table__
        query = query.outerjoin(nature, nature.c.transaction_id == tx.c.id).add_columns(
            nature.c.recurring_commitment_id,
            nature.c.excluded_from_commitments,
            exists(
                select(target.c.id).where(
                    target.c.id == commitment_id, _rule_for_transaction(target)
                )
            ).label("matches_target"),
        )
    rows = {row["id"]: row for row in (await db_session.execute(query)).mappings()}
    rejected = []
    matches = set()
    for tx_id in ids:
        row = rows.get(tx_id)
        if row is None:
            reason = "not_found"
        elif row["reason"] is not None:
            reason = row["reason"]
        elif action == "remove" and row["recurring_commitment_id"] != commitment_id:
            reason = "not_member"
        elif action == "restore" and not (
            row["excluded_from_commitments"] and row["matches_target"]
        ):
            reason = "not_excluded_for_rule"
        else:
            if action == "remove" and row["matches_target"]:
                matches.add(tx_id)
            continue
        rejected.append(MembershipRejection(transaction_id=tx_id, reason=reason))
    _reject_memberships(rejected)
    return matches


async def _store_membership(
    db_session: AsyncSession,
    transaction_id: int,
    override: TransactionNatureOverride | None,
    mode: MembershipMode,
    commitment_id: int | None = None,
) -> None:
    if override is None:
        if mode == "rule":
            return
        override = TransactionNatureOverride(
            transaction_id=transaction_id,
            installment_link_unconfirmed=False,
            necessity_conflict=False,
            source="user",
        )
    override.commitment_id = commitment_id if mode == "explicit" else None
    override.excluded_from_commitments = mode == "excluded"
    await _store_or_drop(db_session, override)


async def edit_commitment_members(
    db_session: AsyncSession,
    commitment_id: int,
    ids: list[int],
    action: MembershipAction,
) -> None:
    async with _membership_write(db_session):
        await _commitment_or_404(db_session, commitment_id)
        await lock_transaction_rows(db_session, ids)
        matches = await _validate_memberships(
            db_session, ids, action=action, commitment_id=commitment_id
        )
        overrides = {
            row.transaction_id: row
            for row in (
                await db_session.scalars(
                    select(TransactionNatureOverride).where(
                        TransactionNatureOverride.transaction_id.in_(ids)
                    )
                )
            )
        }
        for tx_id in ids:
            mode: MembershipMode
            if action == "add":
                mode = "explicit"
            elif tx_id in matches:
                mode = "excluded"
            else:
                mode = "rule"
            await _store_membership(
                db_session, tx_id, overrides.get(tx_id), mode, commitment_id
            )


async def set_transaction_membership(
    db_session: AsyncSession, transaction_id: int, payload: TransactionMembershipRequest
) -> TransactionNatureResponse:
    async with _membership_write(db_session):
        if payload.commitment_id is not None:
            await _commitment_or_404(db_session, payload.commitment_id)
        await lock_transaction_rows(db_session, [transaction_id])
        await _validate_memberships(db_session, [transaction_id])
        override = await db_session.get(TransactionNatureOverride, transaction_id)
        await _store_membership(
            db_session, transaction_id, override, payload.mode, payload.commitment_id
        )
        await db_session.flush()
        return await explain_transaction(db_session, transaction_id)


async def _transaction_or_404(
    db_session: AsyncSession, transaction_id: int
) -> Transaction:
    transaction = await db_session.get(Transaction, transaction_id)
    if transaction is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction not found")
    return transaction


async def bulk_set_transaction_adjustability(
    db_session: AsyncSession, payload: BulkTransactionAdjustabilityRequest
) -> BulkTransactionEditResponse:
    ids = payload.transaction_ids
    adjustability = payload.adjustability
    changed_count = 0
    async with bulk_transaction_edit(db_session, ids, required_type=EXPENSE):
        overrides = {
            row.transaction_id: row
            for row in await db_session.scalars(
                select(TransactionNatureOverride).where(
                    TransactionNatureOverride.transaction_id.in_(ids)
                )
            )
        }
        for tx_id in ids:
            override = overrides.get(tx_id)
            if adjustability is None:
                if override is None:
                    continue
                if override.adjustability is None:
                    if not _is_empty(override):
                        continue
                    await _store_or_drop(db_session, override)
                    changed_count += 1
                    continue
                override.adjustability = None
            else:
                if override is None:
                    override = TransactionNatureOverride(
                        transaction_id=tx_id,
                        excluded_from_commitments=False,
                        installment_link_unconfirmed=False,
                    )
                elif (
                    override.adjustability == adjustability
                    and not override.necessity_conflict
                    and override.source == "user"
                ):
                    continue
                override.adjustability = adjustability
                override.necessity_conflict = False
                override.source = "user"
            await _store_or_drop(db_session, override)
            changed_count += 1
    return BulkTransactionEditResponse(transaction_ids=ids, changed_count=changed_count)


async def set_transaction_adjustability(
    db_session: AsyncSession, transaction_id: int, adjustability: str
) -> TransactionNatureResponse:
    await lock_upload_rollback(db_session)
    await lock_recurring_configuration(db_session)
    await lock_transaction_rows(db_session, [transaction_id])
    transaction = await _transaction_or_404(db_session, transaction_id)
    if transaction.effective_type != EXPENSE:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Adjustability applies only to 지출; 수입·이체 are not_applicable",
        )
    override = await db_session.get(TransactionNatureOverride, transaction_id)
    if override is None:
        override = TransactionNatureOverride(
            transaction_id=transaction_id,
            excluded_from_commitments=False,
            installment_link_unconfirmed=False,
        )
        db_session.add(override)
    override.adjustability = adjustability
    override.necessity_conflict = False  # the human decided
    override.source = "user"
    await db_session.commit()
    return await explain_transaction(db_session, transaction_id)


async def clear_transaction_adjustability(
    db_session: AsyncSession, transaction_id: int
) -> TransactionNatureResponse:
    await lock_upload_rollback(db_session)
    await lock_recurring_configuration(db_session)
    await lock_transaction_rows(db_session, [transaction_id])
    await _transaction_or_404(db_session, transaction_id)
    override = await db_session.get(TransactionNatureOverride, transaction_id)
    if override is not None:
        override.adjustability = None
        override.source = "user"
        await _store_or_drop(db_session, override)
        await db_session.commit()
    return await explain_transaction(db_session, transaction_id)


async def explain_transaction(
    db_session: AsyncSession, transaction_id: int
) -> TransactionNatureResponse:
    transaction = await _transaction_or_404(db_session, transaction_id)
    await db_session.refresh(transaction)
    override = await db_session.get(TransactionNatureOverride, transaction_id)
    if override is not None:
        await db_session.refresh(override)
    nature = TRANSACTION_NATURE_VIEW
    commitments = RecurringCommitment.__table__
    member = commitments.alias("member_commitment")
    donor = commitments.alias("inherited_category_commitment")
    donor_model = aliased(RecurringCommitment, donor, name=donor.name)
    row = (
        (
            await db_session.execute(
                select(nature, donor_model)
                .select_from(
                    nature.outerjoin(
                        member, member.c.id == nature.c.recurring_commitment_id
                    ).outerjoin(
                        donor, inherited_category_commitment_join(nature, member, donor)
                    )
                )
                .where(nature.c.transaction_id == transaction_id)
            )
        )
        .mappings()
        .one_or_none()
    )
    major, minor = _effective_category(transaction)
    inherited = row[donor.name] if row is not None else None
    commitment_ref: NatureCommitmentRef | None = None
    if row is not None and row["recurring_commitment_id"] is not None:
        commitment = await db_session.get(
            RecurringCommitment, int(row["recurring_commitment_id"])
        )
        if commitment is not None:
            commitment_ref = _commitment_ref(commitment, row["commitment_match"])
    eligible = (
        row is not None
        and await db_session.scalar(
            select(_membership_ineligibility())
            .select_from(Transaction)
            .where(Transaction.id == transaction_id)
        )
        is None
    )
    rule_matches = []
    if eligible:
        rules = RecurringCommitment.__table__
        rule_matches = [
            _commitment_ref(rule, "rule")
            for rule in await db_session.scalars(
                select(RecurringCommitment)
                .where(
                    commitment_match_predicate(
                        rules,
                        merchant=transaction.merchant,
                        category_major=major,
                        category_minor=minor,
                        on_date=transaction.date,
                    )
                )
                .order_by(*commitment_match_order(rules))
            )
        ]
    excluded = bool(override is not None and override.excluded_from_commitments)
    explicit_id = override.commitment_id if override is not None else None
    is_expense = transaction.effective_type == EXPENSE
    linked = await db_session.scalar(
        select(
            exists().where(LoanTransactionLink.transaction_id == transaction_id)
            | exists().where(
                InstallmentTransactionLink.transaction_id == transaction_id
            )
        )
    )
    return TransactionNatureResponse(
        transaction_id=transaction.id,
        effective=row is not None,
        type=transaction.effective_type,
        date=transaction.date,
        merchant=transaction.merchant,
        effective_category_major=major,
        effective_category_minor=minor,
        payment_form=row["payment_form"] if row is not None else None,
        commitment_kind=row["commitment_kind"] if row is not None else None,
        loan_account_id=row["loan_account_id"] if row is not None else None,
        installment_plan_id=row["installment_plan_id"] if row is not None else None,
        commitment=commitment_ref,
        inherited_category_commitment=(
            _commitment_ref(inherited, "rule") if inherited is not None else None
        ),
        adjustability=row["adjustability"] if row is not None else None,
        adjustability_source=row["adjustability_source"] if row is not None else None,
        levels=NatureLevels(
            fixed="protected" if is_expense and linked else None,
            transaction=override.adjustability if override is not None else None,  # type: ignore[arg-type]
            commitment=row["commitment_adjustability"] if row is not None else None,
            category_commitment=inherited.adjustability
            if inherited is not None
            else None,
            category_default=row["category_default_adjustability"]
            if row is not None
            else None,
        ),
        excluded_from_commitments=excluded,
        membership_mode="excluded"
        if excluded
        else "explicit"
        if explicit_id is not None
        else "rule",
        membership_eligible=eligible,
        explicit_commitment_id=explicit_id,
        outside_period=commitment_ref is not None
        and _outside_period(
            transaction.date, commitment_ref.start_date, commitment_ref.end_date
        ),
        matching_rule_commitments=rule_matches,
        installment_link_unconfirmed=bool(
            row["installment_link_unconfirmed"]
            if row is not None
            else override is not None and override.installment_link_unconfirmed
        ),
        necessity_conflict=bool(override is not None and override.necessity_conflict),
        override_source=override.source if override is not None else None,  # type: ignore[arg-type]
    )
