from collections import Counter, defaultdict
from dataclasses import replace

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.auto_classification import MerchantAliasRule
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.installment_completion_review import completed_installment_ids
from app.models.installment_plan import InstallmentPlan
from app.models.installment_plan_exclusion import excluded_plan_ids_by_transaction
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.transaction import Transaction
from app.schemas.installment import (
    InstallmentSuggestionAcceptRequest,
    InstallmentTransactionLinkBulkUpsertResponse,
    InstallmentSuggestionConfidence,
    InstallmentTransactionSuggestionListResponse,
)
from app.services.installment_suggestion_types import (
    InstallmentSuggestionCandidate,
    serialize_installment_suggestion,
)
from app.services.installment_service import link_holder_inactive_state
from app.services.installment_plan_match import (
    match_installment_plan,
    normalized_plan_merchant,
)

_AMOUNT_TOLERANCE_RATIO = 0.10
_AMOUNT_TOLERANCE_FLOOR = 10_000


async def list_installment_transaction_suggestions(
    db_session: AsyncSession,
    *,
    installment_plan_id: int | None,
    page: int,
    per_page: int,
    include_dismissed: bool = False,
) -> InstallmentTransactionSuggestionListResponse:
    if installment_plan_id is not None:
        await _ensure_plan_exists(db_session, installment_plan_id)
    suggestions = await load_installment_suggestion_candidates(
        db_session, include_excluded=include_dismissed
    )
    if installment_plan_id is not None:
        suggestions = [
            item for item in suggestions if item.plan.id == installment_plan_id
        ]
    start = (page - 1) * per_page
    end = start + per_page
    return InstallmentTransactionSuggestionListResponse(
        total=len(suggestions),
        page=page,
        per_page=per_page,
        items=[
            serialize_installment_suggestion(item) for item in suggestions[start:end]
        ],
    )


async def load_installment_suggestion_candidates(
    db_session: AsyncSession, *, include_excluded: bool = False
) -> list[InstallmentSuggestionCandidate]:
    """Read-only candidates with conflicts computed across every active plan.

    Pairs a person excluded never compete with the rest. They are returned after
    the open ones, and only on request, so they can be restored.
    """
    plans = await _load_active_plans(db_session, None)
    if not plans:
        return []
    transactions = await _load_unlinked_expense_transactions(db_session)
    occupied_numbers = await _load_occupied_plan_numbers(db_session, plans)
    linked_result = await db_session.execute(
        select(InstallmentTransactionLink.installment_plan_id, Transaction)
        .join(Transaction, Transaction.id == InstallmentTransactionLink.transaction_id)
        .where(
            InstallmentTransactionLink.installment_plan_id.in_(
                [plan.id for plan in plans]
            )
        )
        .where(Transaction.is_deleted.is_(False))
        .where(Transaction.merged_into_id.is_(None))
        .where(Transaction.effective_type == "지출")
        .where(Transaction.amount < 0)
    )
    linked_evidence: dict[int, list[Transaction]] = defaultdict(list)
    for plan_id, transaction in linked_result.all():
        linked_evidence[plan_id].append(transaction)
    alias_rules = list((await db_session.scalars(select(MerchantAliasRule))).all())
    return _build_suggestions(
        plans=plans,
        transactions=transactions,
        occupied_numbers=occupied_numbers,
        linked_evidence=linked_evidence,
        alias_rules=alias_rules,
        excluded_plan_ids=await excluded_plan_ids_by_transaction(db_session),
        include_excluded=include_excluded,
    )


async def _ensure_plan_exists(
    db_session: AsyncSession,
    installment_plan_id: int,
) -> None:
    plan = await db_session.get(InstallmentPlan, installment_plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installment plan not found.",
        )


async def _load_active_plans(
    db_session: AsyncSession,
    installment_plan_id: int | None,
) -> list[InstallmentPlan]:
    query = select(InstallmentPlan).where(InstallmentPlan.status == "active")
    if installment_plan_id is not None:
        query = query.where(InstallmentPlan.id == installment_plan_id)
    result = await db_session.execute(
        query.order_by(InstallmentPlan.first_payment_date, InstallmentPlan.id)
    )
    return list(result.scalars().all())


async def _load_unlinked_expense_transactions(
    db_session: AsyncSession,
) -> list[Transaction]:
    result = await db_session.execute(
        select(Transaction)
        .outerjoin(
            InstallmentTransactionLink,
            InstallmentTransactionLink.transaction_id == Transaction.id,
        )
        .where(Transaction.effective_type == "지출")
        .where(Transaction.amount < 0)
        .where(Transaction.currency == "KRW")
        .where(Transaction.is_deleted.is_(False))
        .where(Transaction.merged_into_id.is_(None))
        .where(InstallmentTransactionLink.id.is_(None))
        .where(Transaction.id.not_in(completed_installment_ids()))
        .where(
            ~select(LoanTransactionLink.id)
            .where(LoanTransactionLink.transaction_id == Transaction.id)
            .exists()
        )
        .order_by(Transaction.date, Transaction.time, Transaction.id)
    )
    return list(result.scalars().all())


async def _load_occupied_plan_numbers(
    db_session: AsyncSession,
    plans: list[InstallmentPlan],
) -> dict[tuple[int, int], tuple[int, str | None]]:
    result = await db_session.execute(
        select(
            InstallmentTransactionLink.installment_plan_id,
            InstallmentTransactionLink.installment_number,
            Transaction,
        )
        .join(Transaction, Transaction.id == InstallmentTransactionLink.transaction_id)
        .where(
            InstallmentTransactionLink.installment_plan_id.in_(
                [plan.id for plan in plans]
            )
        )
    )
    return {
        (plan_id, number): (transaction.id, link_holder_inactive_state(transaction))
        for plan_id, number, transaction in result.all()
    }


def _build_suggestions(
    *,
    plans: list[InstallmentPlan],
    transactions: list[Transaction],
    occupied_numbers: dict[tuple[int, int], tuple[int, str | None]],
    linked_evidence: dict[int, list[Transaction]],
    alias_rules: list[MerchantAliasRule],
    excluded_plan_ids: dict[int, set[int]],
    include_excluded: bool,
) -> list[InstallmentSuggestionCandidate]:
    suggestions: list[InstallmentSuggestionCandidate] = []
    excluded: list[InstallmentSuggestionCandidate] = []
    for plan in plans:
        for transaction in transactions:
            suggestion = _match_transaction_to_plan(
                transaction=transaction,
                plan=plan,
                occupied_numbers=occupied_numbers,
                linked_evidence=linked_evidence.get(plan.id, []),
                alias_rules=alias_rules,
            )
            if suggestion is None:
                continue
            if plan.id in excluded_plan_ids.get(transaction.id, ()):
                excluded.append(
                    replace(
                        suggestion,
                        excluded=True,
                        conflict_reason=None,
                        conflicting_transaction_id=None,
                        conflicting_transaction_state=None,
                    )
                )
            else:
                suggestions.append(suggestion)
    suggestions = _prefer_exact_amounts(suggestions)
    plans_per_transaction = Counter(item.transaction.id for item in suggestions)
    transactions_per_slot = Counter(
        (item.plan.id, item.installment_number) for item in suggestions
    )
    for index, item in enumerate(suggestions):
        if item.conflict_reason is not None:
            continue
        conflict_reason = None
        if plans_per_transaction[item.transaction.id] > 1:
            conflict_reason = "ambiguous_plan_match"
        elif transactions_per_slot[(item.plan.id, item.installment_number)] > 1:
            conflict_reason = "competing_transactions"
        if conflict_reason is not None:
            suggestions[index] = replace(
                item, conflict_reason=conflict_reason, confidence="low"
            )
    return sorted(
        suggestions + excluded if include_excluded else suggestions,
        key=lambda item: (
            item.excluded,
            item.expected_billing_date,
            item.plan.display_name,
            item.transaction.date,
            item.transaction.id,
        ),
    )


def _prefer_exact_amounts(
    suggestions: list[InstallmentSuggestionCandidate],
) -> list[InstallmentSuggestionCandidate]:
    """Drop near-amount pairs once the exact amount already explains them.

    An exact pair whose installment is still open settles both its transaction
    and its installment. Without one, a taken installment only keeps the exact
    duplicate a person must look at. Several exact pairs all stay: choosing
    between equal amounts, or between two near amounts, is left to a person.
    """

    def taken(item: InstallmentSuggestionCandidate) -> bool:
        return item.conflict_reason == "installment_number_already_linked"

    open_exact = [
        item for item in suggestions if item.amount_delta == 0 and not taken(item)
    ]
    exact_transactions = {item.transaction.id for item in open_exact}
    exact_slots = {(item.plan.id, item.installment_number) for item in open_exact}
    kept = []
    for item in suggestions:
        if item.amount_delta == 0:
            keep = not taken(item) or item.transaction.id not in exact_transactions
        else:
            keep = (
                not taken(item)
                and item.transaction.id not in exact_transactions
                and (item.plan.id, item.installment_number) not in exact_slots
            )
        if keep:
            kept.append(item)
    return kept


def _match_transaction_to_plan(
    *,
    transaction: Transaction,
    plan: InstallmentPlan,
    occupied_numbers: dict[tuple[int, int], tuple[int, str | None]],
    linked_evidence: list[Transaction],
    alias_rules: list[MerchantAliasRule],
) -> InstallmentSuggestionCandidate | None:
    if plan.payment_method and transaction.payment_method != plan.payment_method:
        return None
    merchant_reason = _merchant_continuity_reason(
        transaction, plan, linked_evidence=linked_evidence, alias_rules=alias_rules
    )
    if merchant_reason is None:
        return None
    match = match_installment_plan(
        plan=plan,
        transaction_date=transaction.date,
        amount=transaction.amount,
        merchant=transaction.merchant,
        payment_method=transaction.payment_method,
        amount_tolerance=_amount_tolerance(plan.monthly_amount),
        confirmed_merchant_continuity=True,
    )
    if match is None:
        return None
    installment_number = match.installment_number
    expected_billing_date = match.expected_billing_date
    amount_delta = match.amount_delta
    billing_day_delta = match.billing_day_delta
    score, confidence, reason_labels = _score_match(
        transaction=transaction,
        plan=plan,
        amount_delta=amount_delta,
        billing_day_delta=billing_day_delta,
    )
    if merchant_reason != "same_merchant":
        reason_labels[0] = merchant_reason
        score = min(score, 89)
        confidence = "medium"
    conflicting = occupied_numbers.get((plan.id, installment_number))
    conflict_reason = None
    if conflicting is not None:
        conflict_reason = (
            "inactive_installment_link"
            if conflicting[1] is not None
            else "installment_number_already_linked"
        )
    return InstallmentSuggestionCandidate(
        transaction=transaction,
        plan=plan,
        installment_number=installment_number,
        expected_billing_date=expected_billing_date,
        amount_delta=amount_delta,
        billing_day_delta=billing_day_delta,
        score=score,
        confidence=confidence,
        reason_labels=reason_labels,
        conflict_reason=conflict_reason,
        conflicting_transaction_id=conflicting[0] if conflicting is not None else None,
        conflicting_transaction_state=conflicting[1]
        if conflicting is not None
        else None,
    )


def _merchant_continuity_reason(
    transaction: Transaction,
    plan: InstallmentPlan,
    *,
    linked_evidence: list[Transaction],
    alias_rules: list[MerchantAliasRule],
) -> str | None:
    if normalized_plan_merchant(transaction.merchant) == normalized_plan_merchant(
        plan.merchant
    ):
        return "same_merchant"
    # Alias/description continuity is only evidence for review. Require exact
    # amount and an observed payment method; loose text similarity is insufficient.
    if abs(transaction.amount) != plan.monthly_amount or not transaction.payment_method:
        return None
    matching_evidence = [
        linked
        for linked in linked_evidence
        if linked.payment_method == transaction.payment_method
        and linked.currency == transaction.currency
        and abs(linked.amount) == plan.monthly_amount
    ]
    if transaction.description.strip() and any(
        linked.description.strip().casefold()
        == transaction.description.strip().casefold()
        for linked in matching_evidence
    ):
        return "same_linked_description"
    if any(linked.merchant == transaction.merchant for linked in matching_evidence):
        return "confirmed_merchant_alias"
    normalized_merchants = {
        rule.normalized_merchant
        for rule in alias_rules
        if rule.alias_pattern.strip()
        and rule.alias_pattern.casefold() in transaction.description.casefold()
    }
    if (
        normalized_merchants == {plan.merchant}
        and plan.payment_method == transaction.payment_method
    ):
        return "merchant_alias_rule"
    return None


def _amount_tolerance(monthly_amount: int) -> int:
    return max(int(monthly_amount * _AMOUNT_TOLERANCE_RATIO), _AMOUNT_TOLERANCE_FLOOR)


def _score_match(
    *,
    transaction: Transaction,
    plan: InstallmentPlan,
    amount_delta: int,
    billing_day_delta: int,
) -> tuple[int, InstallmentSuggestionConfidence, list[str]]:
    score = 70
    reason_labels = ["same_merchant", "similar_amount"]
    if billing_day_delta == 0:
        score += 15
        reason_labels.append("same_billing_day")
    else:
        score += 8
        reason_labels.append("near_billing_day")
    if amount_delta == 0:
        score += 5
        reason_labels.append("same_amount")
    if (
        plan.payment_method is not None
        and transaction.payment_method == plan.payment_method
    ):
        score += 5
        reason_labels.append("same_payment_method")
    # Preserve the forecast's seven-day window in suggestions, but keep
    # wider date deviations out of high-confidence bulk confirmation.
    capped_score = min(score, 89 if billing_day_delta > 3 else 100)
    if capped_score >= 90:
        confidence: InstallmentSuggestionConfidence = "high"
    elif capped_score >= 80:
        confidence = "medium"
    else:
        confidence = "low"
    return capped_score, confidence, reason_labels


async def accept_installment_suggestions(
    db_session: AsyncSession, payload: InstallmentSuggestionAcceptRequest
) -> InstallmentTransactionLinkBulkUpsertResponse:
    """Only explicit, fresh high-confidence, conflict-free human confirmations."""
    from sqlalchemy.exc import IntegrityError

    ids = [item.transaction_id for item in payload.items]
    if len(set(ids)) != len(ids):
        raise HTTPException(status_code=422, detail="transaction_ids must be unique")
    await db_session.execute(
        select(Transaction)
        .where(Transaction.id.in_(ids))
        .order_by(Transaction.id)
        .with_for_update()
    )
    # Serialize against plan edits and other bulk confirmations.
    await db_session.execute(
        select(InstallmentPlan)
        .where(
            InstallmentPlan.id.in_({item.installment_plan_id for item in payload.items})
        )
        .order_by(InstallmentPlan.id)
        .with_for_update()
    )
    suggestions = await load_installment_suggestion_candidates(db_session)
    valid = {
        (item.transaction.id, item.plan.id, item.installment_number)
        for item in suggestions
        if item.confidence == "high" and item.conflict_reason is None
    }
    if any(
        (item.transaction_id, item.installment_plan_id, item.installment_number)
        not in valid
        for item in payload.items
    ):
        raise HTTPException(
            status_code=409,
            detail="추천이 변경되었거나 일괄 수락할 수 없습니다. 새로고침하세요.",
        )
    try:
        for item in payload.items:
            db_session.add(
                InstallmentTransactionLink(
                    transaction_id=item.transaction_id,
                    installment_plan_id=item.installment_plan_id,
                    installment_number=item.installment_number,
                    source="manual",
                )
            )
        await db_session.commit()
    except IntegrityError as exc:
        await db_session.rollback()
        raise HTTPException(
            status_code=409, detail="연결이 변경되었습니다. 새로고침하세요."
        ) from exc
    return InstallmentTransactionLinkBulkUpsertResponse(updated=len(ids))
