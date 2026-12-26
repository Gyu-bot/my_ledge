import calendar
from datetime import UTC, date, datetime
from decimal import Decimal
from statistics import median
from typing import TypedDict, assert_never

from fastapi import HTTPException, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from app.models.auto_classification import LoanMerchantRule
from app.models.installment_transaction_link import InstallmentTransactionLink
from app.models.loan import Loan
from app.models.loan_account import LoanAccount
from app.models.loan_candidate_review import LoanCandidateReview
from app.models.loan_transaction_link import LoanTransactionLink
from app.models.transaction import Transaction
from app.schemas.loan_mapping import (
    LoanSuggestionAcceptRequest,
    LoanAccountCandidateResponse,
    LoanAccountMetadataUpdateRequest,
    LoanAccountsResponse,
    LoanEstimateRecalculateRequest,
    LoanEstimateRecalculateResponse,
    LoanEstimateRecalculationItem,
    LoanCandidateReviewFilter,
    LoanCandidateReviewPatchRequest,
    LoanCandidateReviewResponse,
    LoanLinkStateFilter,
    LoanTransactionLinkBulkUpsertRequest,
    LoanTransactionLinkBulkUpsertResponse,
    LoanTransactionLinkItem,
    LoanTransactionMappingItem,
    LoanTransactionMappingListResponse,
    LoanTransactionLinkUpsertRequest,
    TransactionLoanLinkResponse,
)
from app.services.metric_views import loan_repayment_total, repayment_flow_lines
from app.services.settings_service import get_analytics_settings


class LoanSnapshotRecord(TypedDict):
    lender: str
    product_name: str
    latest_snapshot_date: date
    latest_principal: Decimal | None
    latest_balance: Decimal | None
    latest_interest_rate: Decimal | None
    loan_start_date: date | None
    loan_maturity_date: date | None


class LinkedRepaymentObservations(TypedDict, total=False):
    monthly_totals: list[Decimal]
    monthly_types: list[set[str]]
    observation_months: list[str]
    # T085: closed month holding the loan's first instalment (the earliest
    # month with a positive net repayment in the start month or the next),
    # found over the whole history, not only the estimate window.
    first_installment_period: str | None


async def list_loan_accounts(
    db_session: AsyncSession,
    *,
    include_hidden: bool = False,
) -> LoanAccountsResponse:
    accounts = await _load_persisted_accounts(db_session)
    latest_snapshots = await _load_latest_loan_snapshots(db_session)
    as_of_date = await db_session.scalar(select(func.max(Loan.snapshot_date)))

    account_by_key = {
        _account_key(account.lender, account.product_name): account
        for account in accounts
    }
    snapshot_by_key = {
        _account_key(snapshot["lender"], snapshot["product_name"]): snapshot
        for snapshot in latest_snapshots
    }
    all_keys = sorted(
        set(account_by_key) | set(snapshot_by_key),
        key=lambda key: (key[0], key[1]),
    )
    if not include_hidden:
        all_keys = [
            key
            for key in all_keys
            if not (
                account_by_key.get(key) is not None and account_by_key[key].is_hidden
            )
        ]

    return LoanAccountsResponse(
        items=[
            _build_account_candidate(
                account=account_by_key.get(key),
                snapshot=snapshot_by_key.get(key),
                lender=key[0],
                product_name=key[1],
                as_of_date=as_of_date,
            )
            for key in all_keys
        ]
    )


async def update_loan_account_metadata(
    db_session: AsyncSession,
    payload: LoanAccountMetadataUpdateRequest,
) -> LoanAccountCandidateResponse:
    account = await _resolve_metadata_account(db_session, payload)
    if "display_name_user" in payload.model_fields_set:
        account.display_name_user = _normalize_optional_text(payload.display_name_user)
    if payload.loan_kind is not None:
        account.loan_kind = (
            None if payload.loan_kind == "unknown" else payload.loan_kind
        )
    if payload.is_hidden is not None:
        account.is_hidden = payload.is_hidden
    if "loan_kind" in payload.model_fields_set:
        await db_session.flush()
        await apply_loan_repayment_estimates_for_latest_snapshots(
            db_session, loan_keys=[_account_key(account.lender, account.product_name)]
        )
    await db_session.commit()
    await db_session.refresh(account)
    snapshot = await _load_latest_loan_snapshot_for_key(
        db_session,
        account.lender,
        account.product_name,
    )
    return _build_account_candidate(
        account=account,
        snapshot=snapshot,
        lender=account.lender,
        product_name=account.product_name,
        as_of_date=await db_session.scalar(select(func.max(Loan.snapshot_date))),
    )


async def get_transaction_loan_link(
    db_session: AsyncSession,
    transaction_id: int,
) -> TransactionLoanLinkResponse:
    await _get_transaction_or_404(db_session, transaction_id)
    link = await _load_link_item(db_session, transaction_id)
    return TransactionLoanLinkResponse(link=link)


async def list_loan_transaction_mappings(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None,
    linked: LoanLinkStateFilter,
    loan_account_id: int | None,
    repayment_type: str | None,
    page: int,
    per_page: int,
    review_status: LoanCandidateReviewFilter = "pending",
) -> LoanTransactionMappingListResponse:
    from app.services.loan_account_suggestion_service import load_history_suggestions

    history = await load_history_suggestions(db_session)
    base_query = _build_loan_transaction_mapping_query(
        start_date=start_date,
        end_date=end_date,
        search=search,
        linked=linked,
        loan_account_id=loan_account_id,
        repayment_type=repayment_type,
        review_status=review_status,
        history_candidate_ids=set(history),
    )
    total = (
        await db_session.scalar(select(func.count()).select_from(base_query.subquery()))
        or 0
    )
    result = await db_session.execute(
        base_query.order_by(
            Transaction.date.desc(), Transaction.time.desc(), Transaction.id.desc()
        )
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    items = [_serialize_mapping_row(row) for row in result.mappings().all()]
    for item in items:
        if item.suggestion_basis == "rule":
            item.suggestion_confidence = "high"
            item.suggestion_reasons = ["registered_rule"]
        elif item.link is None and item.transaction_id in history:
            for key, value in history[item.transaction_id].items():
                setattr(item, key, value)
    return LoanTransactionMappingListResponse(
        total=total,
        page=page,
        per_page=per_page,
        items=items,
    )


async def upsert_transaction_loan_link(
    db_session: AsyncSession,
    transaction_id: int,
    payload: LoanTransactionLinkUpsertRequest,
) -> LoanTransactionLinkItem:
    await db_session.execute(
        select(Transaction).where(Transaction.id == transaction_id).with_for_update()
    )
    await _get_transaction_or_404(db_session, transaction_id)
    account = await _resolve_account(db_session, payload)
    link = await db_session.scalar(
        select(LoanTransactionLink).where(
            LoanTransactionLink.transaction_id == transaction_id,
        )
    )
    if link is None:
        link = LoanTransactionLink(
            transaction_id=transaction_id,
            loan_account_id=account.id,
        )
        db_session.add(link)
        loan_keys = [_account_key(account.lender, account.product_name)]
    else:
        loan_keys = [_account_key(account.lender, account.product_name)]
        if link.loan_account_id != account.id:
            old_account = await db_session.get(LoanAccount, link.loan_account_id)
            if old_account is not None:
                loan_keys.append(
                    _account_key(old_account.lender, old_account.product_name)
                )
        link.loan_account_id = account.id

    link.repayment_type = payload.repayment_type
    link.source = "manual"
    link.memo = payload.memo
    await _restore_dismissed_loan_candidate_reviews(db_session, [transaction_id])
    await db_session.flush()
    await apply_loan_repayment_estimates_for_latest_snapshots(
        db_session,
        loan_keys=loan_keys,
    )
    await db_session.commit()
    return await _load_link_item_or_500(db_session, transaction_id)


async def bulk_upsert_transaction_loan_links(
    db_session: AsyncSession,
    payload: LoanTransactionLinkBulkUpsertRequest,
) -> LoanTransactionLinkBulkUpsertResponse:
    transactions = await _load_transactions_by_ids_or_404(
        db_session,
        payload.transaction_ids,
    )
    account = await _resolve_account(db_session, payload)
    existing_result = await db_session.execute(
        select(LoanTransactionLink).where(
            LoanTransactionLink.transaction_id.in_(payload.transaction_ids),
        )
    )
    existing_links = {
        link.transaction_id: link for link in existing_result.scalars().all()
    }
    old_account_ids = {
        link.loan_account_id
        for link in existing_links.values()
        if link.loan_account_id != account.id
    }
    loan_keys = [_account_key(account.lender, account.product_name)]
    loan_keys.extend(
        await _load_account_keys_for_ids(db_session, account_ids=old_account_ids)
    )

    for transaction in transactions:
        link = existing_links.get(transaction.id)
        if link is None:
            link = LoanTransactionLink(
                transaction_id=transaction.id,
                loan_account_id=account.id,
            )
            db_session.add(link)
        else:
            link.loan_account_id = account.id
        link.repayment_type = payload.repayment_type
        link.source = "manual"
        link.memo = payload.memo

    await _restore_dismissed_loan_candidate_reviews(db_session, payload.transaction_ids)
    await db_session.flush()
    await apply_loan_repayment_estimates_for_latest_snapshots(
        db_session,
        loan_keys=loan_keys,
    )
    await db_session.commit()
    return LoanTransactionLinkBulkUpsertResponse(updated=len(transactions))


async def update_loan_candidate_review(
    db_session: AsyncSession,
    transaction_id: int,
    payload: LoanCandidateReviewPatchRequest,
) -> LoanCandidateReviewResponse:
    await _get_transaction_or_404(db_session, transaction_id)
    link = await db_session.scalar(
        select(LoanTransactionLink).where(
            LoanTransactionLink.transaction_id == transaction_id,
        )
    )
    match payload.review_status:
        case "not_candidate":
            if link is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Linked loan transaction cannot be dismissed.",
                )
        case "pending":
            pass
        case _ as unreachable:
            assert_never(unreachable)

    candidate_key = _loan_transaction_candidate_key(transaction_id)
    review = await db_session.scalar(
        select(LoanCandidateReview).where(
            LoanCandidateReview.candidate_key == candidate_key,
        )
    )
    if review is None:
        review = LoanCandidateReview(
            candidate_key=candidate_key,
            candidate_type="loan_transaction",
            transaction_id=transaction_id,
            review_status=payload.review_status,
        )
        db_session.add(review)
    else:
        review.transaction_id = transaction_id
        review.review_status = payload.review_status
    review.memo = _normalize_optional_text(payload.memo)
    review.reviewed_at = datetime.now(UTC)
    await db_session.commit()
    await db_session.refresh(review)
    return _serialize_loan_candidate_review(review)


async def _restore_dismissed_loan_candidate_reviews(
    db_session: AsyncSession,
    transaction_ids: list[int],
) -> None:
    result = await db_session.execute(
        select(LoanCandidateReview).where(
            LoanCandidateReview.transaction_id.in_(transaction_ids),
            LoanCandidateReview.review_status == "not_candidate",
        )
    )
    reviewed_at = datetime.now(UTC)
    for review in result.scalars().all():
        review.review_status = "pending"
        review.memo = None
        review.reviewed_at = reviewed_at


async def delete_transaction_loan_link(
    db_session: AsyncSession,
    transaction_id: int,
) -> bool:
    await _get_transaction_or_404(db_session, transaction_id)
    link = await db_session.scalar(
        select(LoanTransactionLink).where(
            LoanTransactionLink.transaction_id == transaction_id,
        )
    )
    if link is None:
        return False
    account = await db_session.get(LoanAccount, link.loan_account_id)
    await db_session.delete(link)
    await db_session.flush()
    if account is not None:
        await apply_loan_repayment_estimates_for_latest_snapshots(
            db_session,
            loan_keys=[_account_key(account.lender, account.product_name)],
        )
    await db_session.commit()
    return True


async def apply_loan_repayment_estimates_for_latest_snapshots(
    db_session: AsyncSession,
    *,
    loan_keys: list[tuple[str, str]],
) -> None:
    unique_keys = list(dict.fromkeys(loan_keys))
    if not unique_keys:
        return

    settings = await get_analytics_settings(db_session)
    effective = settings.effective.asset_liability_health

    for lender, product_name in unique_keys:
        latest_loan = await _load_latest_loan_model_for_key(
            db_session,
            lender=lender,
            product_name=product_name,
        )
        if latest_loan is None:
            continue

        observations = await _load_linked_repayment_observations(
            db_session,
            lender=lender,
            product_name=product_name,
            reference_date=latest_loan.snapshot_date,
            lookback_months=effective.monthly_payment_estimate_lookback_months,
            start_date=latest_loan.start_date,
        )
        loan_kind = await _load_loan_kind_for_key(
            db_session,
            lender=lender,
            product_name=product_name,
        )

        values = loan_repayment_estimate_values(
            {
                field: getattr(latest_loan, field)
                for field in (*LOAN_REPAYMENT_FIELDS, *LOAN_TERM_FIELDS)
            },
            observations,
            min_observations=effective.monthly_payment_min_observations,
            loan_kind=loan_kind,
        )
        for field, value in values.items():
            setattr(latest_loan, field, value)

    await db_session.flush()


LOAN_REPAYMENT_FIELDS = (
    "monthly_payment",
    "repayment_method",
    "monthly_payment_source",
    "repayment_method_source",
)
# Snapshot fields read (never written) by the annuity fallback (T085).
LOAN_TERM_FIELDS = (
    "principal",
    "interest_rate",
    "start_date",
    "maturity_date",
    "balance",
    "snapshot_date",
)
ESTIMATED_FROM_LINKED = "estimated_from_linked_transactions"
CALCULATED_FROM_TERMS = "calculated_from_loan_terms"
AUTOMATIC_MONTHLY_PAYMENT_SOURCES = frozenset(
    {ESTIMATED_FROM_LINKED, CALCULATED_FROM_TERMS}
)


def _month_index(value: date) -> int:
    return value.year * 12 + value.month - 1


def _period_of_index(index: int) -> str:
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def first_installment_periods(start_date: date | None) -> set[str]:
    """Months that can hold a loan's first instalment.

    The first instalment carries interest for the short stretch between the
    loan start and the first due date, so it is smaller (or larger) than the
    regular payment. It falls in the start month or the month after.
    """
    if not isinstance(start_date, date):
        return set()
    index = _month_index(start_date)
    return {_period_of_index(index), _period_of_index(index + 1)}


def _without_first_installment(observations):
    """Drop the first-instalment month from the amount observations.

    The month comes from the whole history (``first_installment_period``), so
    a later regular payment is never taken for the first one when the window
    moves. Repayment types are left whole: only the amount is irregular.
    """
    first = observations.get("first_installment_period")
    months = observations["observation_months"]
    if first is None or first not in months:
        return observations
    keep = [index for index, month in enumerate(months) if month != first]
    return {
        **observations,
        "monthly_totals": [observations["monthly_totals"][i] for i in keep],
        "observation_months": [months[i] for i in keep],
    }


def terms_monthly_payment(current) -> Decimal | None:
    """Annuity for a loan still being repaid on its terms (T085).

    A paid-off loan (balance 0 or unknown) or one past maturity at the
    snapshot date gets no terms value.
    """
    balance = current.get("balance")
    maturity = current.get("maturity_date")
    snapshot = current.get("snapshot_date")
    if balance is None or Decimal(str(balance)) <= 0:
        return None
    if (
        isinstance(snapshot, date)
        and isinstance(maturity, date)
        and maturity <= snapshot
    ):
        return None
    return annuity_monthly_payment(
        current.get("principal"),
        current.get("interest_rate"),
        current.get("start_date"),
        maturity,
    )


def annuity_monthly_payment(
    principal, interest_rate, start_date, maturity_date
) -> Decimal | None:
    """Level payment of an equal principal-and-interest loan from its terms.

    ``interest_rate`` is the annual percentage rate. The term is the whole
    number of months nearest to start → maturity (a due date a few days
    before the start-day anniversary still counts as that month).
    """
    if (
        principal is None
        or interest_rate is None
        or not isinstance(start_date, date)
        or not isinstance(maturity_date, date)
    ):
        return None
    principal = Decimal(str(principal))
    rate = Decimal(str(interest_rate))
    months = round((maturity_date - start_date).days * 12 / 365.25)
    if principal <= 0 or rate < 0 or months <= 0:
        return None
    monthly_rate = rate / Decimal(1200)
    if monthly_rate == 0:
        payment = principal / months
    else:
        payment = principal * monthly_rate / (1 - (1 + monthly_rate) ** -months)
    return payment.quantize(Decimal("0.01"))


def loan_repayment_estimate_values(
    current, observations, *, min_observations, loan_kind
):
    """Pure estimate/ownership rules shared by apply and read-only review.

    Order: a person's value > closed-month linked repayments (median, first
    instalment left out) > annuity from the snapshot terms for an equal
    principal-and-interest loan (T085).
    """
    values = {field: current.get(field) for field in LOAN_REPAYMENT_FIELDS}
    amounts = _without_first_installment(observations)
    monthly_payment = _estimate_monthly_payment(
        amounts["monthly_totals"],
        min_observations=min_observations,
        loan_kind=loan_kind,
    )
    source = ESTIMATED_FROM_LINKED
    if monthly_payment is None and loan_kind == "equal_principal_interest":
        monthly_payment = terms_monthly_payment(current)
        source = CALCULATED_FROM_TERMS
    if monthly_payment is not None and _is_estimate_overwritable(
        values["monthly_payment_source"]
    ):
        values["monthly_payment"] = monthly_payment
        values["monthly_payment_source"] = source
    elif values["monthly_payment_source"] in AUTOMATIC_MONTHLY_PAYMENT_SOURCES:
        values["monthly_payment"] = None
        values["monthly_payment_source"] = None

    repayment_method = _infer_repayment_method(observations["monthly_types"])
    if repayment_method is not None and _is_estimate_overwritable(
        values["repayment_method_source"]
    ):
        values["repayment_method"] = repayment_method
        values["repayment_method_source"] = "estimated_from_linked_transactions"
    elif values["repayment_method_source"] == "estimated_from_linked_transactions":
        values["repayment_method"] = None
        values["repayment_method_source"] = None
    elif values["repayment_method"] is None and _is_estimate_overwritable(
        values["repayment_method_source"]
    ):
        values["repayment_method"] = "unknown"
    return values


async def project_loan_repayment_estimates(
    db_session,
    loans,
    *,
    transaction_overrides=None,
    transaction_additions=(),
    apply_loan_rules=False,
):
    """Read-only loan estimate after approved transactions and registered rules."""
    if not loans:
        return []
    effective = (
        await get_analytics_settings(db_session)
    ).effective.asset_liability_health
    result = []
    for row in loans:
        observations = await _load_linked_repayment_observations(
            db_session,
            lender=row["lender"],
            product_name=row["product_name"],
            reference_date=row["snapshot_date"],
            lookback_months=effective.monthly_payment_estimate_lookback_months,
            transaction_overrides=transaction_overrides,
            transaction_additions=transaction_additions,
            apply_loan_rules=apply_loan_rules,
            start_date=row.get("start_date"),
        )
        values = loan_repayment_estimate_values(
            row,
            observations,
            min_observations=effective.monthly_payment_min_observations,
            loan_kind=await _load_loan_kind_for_key(
                db_session, lender=row["lender"], product_name=row["product_name"]
            ),
        )
        result.append({**row, **values})
    return result


async def apply_loan_repayment_estimates_for_accounts(
    db_session: AsyncSession,
    *,
    account_ids: set[int],
) -> None:
    """Refresh both previous and new link targets within the caller's transaction."""
    await db_session.flush()
    await apply_loan_repayment_estimates_for_latest_snapshots(
        db_session,
        loan_keys=await _load_account_keys_for_ids(db_session, account_ids=account_ids),
    )


async def get_loan_repayment_estimate_metadata(
    db_session: AsyncSession,
    loan: Loan,
) -> dict[str, object]:
    settings = (
        await get_analytics_settings(db_session)
    ).effective.asset_liability_health
    observations = await _load_linked_repayment_observations(
        db_session,
        lender=loan.lender,
        product_name=loan.product_name,
        reference_date=loan.snapshot_date,
        lookback_months=settings.monthly_payment_estimate_lookback_months,
        start_date=loan.start_date,
    )
    raw_months = observations["observation_months"]
    observations = _without_first_installment(observations)
    kind = await _load_loan_kind_for_key(
        db_session, lender=loan.lender, product_name=loan.product_name
    )
    window_start = _month_window_start(
        loan.snapshot_date, settings.monthly_payment_estimate_lookback_months
    )
    window_end = _complete_month_window_end(loan.snapshot_date)
    missing_reason = None
    if loan.monthly_payment is None:
        if loan.monthly_payment_source == "manual":
            missing_reason = "manual_value_missing"
        elif (
            len(observations["monthly_totals"])
            >= settings.monthly_payment_min_observations
        ):
            missing_reason = "recalculation_required"
        elif observations["monthly_totals"]:
            missing_reason = "insufficient_observations"
        else:
            lines = repayment_flow_lines()
            dates = list(
                (
                    await db_session.scalars(
                        select(lines.c.date)
                        .join(LoanAccount, LoanAccount.id == lines.c.loan_account_id)
                        .where(LoanAccount.lender == loan.lender)
                        .where(LoanAccount.product_name == loan.product_name)
                        .where(lines.c.flow_row == "committed_loan")
                    )
                ).all()
            )
            if not dates:
                missing_reason = "no_linked_transactions"
            elif any(window_end < value <= loan.snapshot_date for value in dates):
                missing_reason = "current_month_excluded"
            else:
                missing_reason = "no_observations_in_window"
    return {
        "monthly_payment_missing_reason": missing_reason,
        "monthly_payment_estimate_basis": (
            "annuity_from_loan_terms"
            if loan.monthly_payment_source == CALCULATED_FROM_TERMS
            else "mean_recent_three_closed_month_linked_repayments"
            if kind == "overdraft"
            else "median_closed_month_linked_repayments"
        ),
        "monthly_payment_observation_months": observations["observation_months"],
        "monthly_payment_first_installment_period": (
            observations.get("first_installment_period")
            if raw_months != observations["observation_months"]
            else None
        ),
        "monthly_payment_estimate_window_start": window_start,
        "monthly_payment_estimate_window_end": window_end,
        "monthly_payment_min_observations": settings.monthly_payment_min_observations,
    }


async def recalculate_loan_repayment_estimates(
    db_session: AsyncSession,
    payload: LoanEstimateRecalculateRequest,
) -> LoanEstimateRecalculateResponse:
    account_ids = list(dict.fromkeys(payload.loan_account_ids))
    accounts = list(
        (
            await db_session.scalars(
                select(LoanAccount).where(LoanAccount.id.in_(account_ids))
            )
        ).all()
    )
    if len(accounts) != len(account_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Loan account not found."
        )
    targets: list[tuple[LoanAccount, Loan]] = []
    for account in accounts:
        loan = await _load_latest_loan_model_for_key(
            db_session, lender=account.lender, product_name=account.product_name
        )
        if loan is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Loan account has no snapshot to recalculate.",
            )
        targets.append((account, loan))
    # Validate the complete request before clearing any selected manual-null state.
    for _account, loan in targets:
        if (
            payload.reset_invalid_manual_null
            and loan.monthly_payment_source == "manual"
            and loan.monthly_payment is None
        ):
            loan.monthly_payment_source = None
    await apply_loan_repayment_estimates_for_accounts(
        db_session, account_ids=set(account_ids)
    )
    await db_session.commit()
    return LoanEstimateRecalculateResponse(
        items=[
            LoanEstimateRecalculationItem(
                loan_account_id=account.id,
                loan_id=loan.id,
                snapshot_date=loan.snapshot_date,
                monthly_payment=loan.monthly_payment,
                monthly_payment_source=loan.monthly_payment_source,
                **await get_loan_repayment_estimate_metadata(db_session, loan),
            )
            for account, loan in targets
        ]
    )


async def _load_persisted_accounts(db_session: AsyncSession) -> list[LoanAccount]:
    result = await db_session.execute(
        select(LoanAccount).order_by(LoanAccount.lender, LoanAccount.product_name)
    )
    return list(result.scalars().all())


async def _load_latest_loan_snapshots(
    db_session: AsyncSession,
) -> list[LoanSnapshotRecord]:
    latest_date_subquery = (
        select(
            Loan.lender.label("lender"),
            Loan.product_name.label("product_name"),
            func.max(Loan.snapshot_date).label("latest_snapshot_date"),
        )
        .group_by(Loan.lender, Loan.product_name)
        .subquery()
    )
    result = await db_session.execute(
        select(
            Loan.lender,
            Loan.product_name,
            Loan.snapshot_date,
            Loan.principal,
            Loan.balance,
            Loan.interest_rate,
            Loan.start_date,
            Loan.maturity_date,
        )
        .join(
            latest_date_subquery,
            (Loan.lender == latest_date_subquery.c.lender)
            & (Loan.product_name == latest_date_subquery.c.product_name)
            & (Loan.snapshot_date == latest_date_subquery.c.latest_snapshot_date),
        )
        .order_by(Loan.lender, Loan.product_name)
    )
    return [
        {
            "lender": lender,
            "product_name": product_name,
            "latest_snapshot_date": snapshot_date,
            "latest_principal": principal,
            "latest_balance": balance,
            "latest_interest_rate": interest_rate,
            "loan_start_date": start_date,
            "loan_maturity_date": maturity_date,
        }
        for (
            lender,
            product_name,
            snapshot_date,
            principal,
            balance,
            interest_rate,
            start_date,
            maturity_date,
        ) in result.all()
    ]


async def _load_latest_loan_snapshot_for_key(
    db_session: AsyncSession,
    lender: str,
    product_name: str,
) -> LoanSnapshotRecord | None:
    result = await db_session.execute(
        select(
            Loan.lender,
            Loan.product_name,
            Loan.snapshot_date,
            Loan.principal,
            Loan.balance,
            Loan.interest_rate,
            Loan.start_date,
            Loan.maturity_date,
        )
        .where(Loan.lender == lender)
        .where(Loan.product_name == product_name)
        .order_by(Loan.snapshot_date.desc())
        .limit(1)
    )
    row = result.one_or_none()
    if row is None:
        return None
    (
        snapshot_lender,
        snapshot_product_name,
        snapshot_date,
        principal,
        balance,
        interest_rate,
        start_date,
        maturity_date,
    ) = row
    return {
        "lender": snapshot_lender,
        "product_name": snapshot_product_name,
        "latest_snapshot_date": snapshot_date,
        "latest_principal": principal,
        "latest_balance": balance,
        "latest_interest_rate": interest_rate,
        "loan_start_date": start_date,
        "loan_maturity_date": maturity_date,
    }


def _build_loan_transaction_mapping_query(
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None,
    linked: LoanLinkStateFilter,
    loan_account_id: int | None,
    repayment_type: str | None,
    review_status: LoanCandidateReviewFilter,
    history_candidate_ids: set[int] | None = None,
):
    effective_category_major = func.coalesce(
        Transaction.category_major_user,
        Transaction.category_major,
    ).label("effective_category_major")
    effective_category_minor = func.coalesce(
        Transaction.category_minor_user,
        Transaction.category_minor,
    ).label("effective_category_minor")
    # Same precedence as rule application: merchant before description. Reading
    # this suggestion does not depend on the upload toggle and never writes links.
    rule_account_id = (
        select(LoanMerchantRule.loan_account_id)
        .where(
            or_(
                (LoanMerchantRule.match_field == "merchant")
                & (LoanMerchantRule.merchant == Transaction.merchant),
                (LoanMerchantRule.match_field == "description")
                & (LoanMerchantRule.merchant == Transaction.description),
            )
        )
        .order_by(case((LoanMerchantRule.match_field == "merchant", 0), else_=1))
        .limit(1)
        .correlate(Transaction)
        .scalar_subquery()
    )
    suggested_account_id = case(
        (LoanTransactionLink.transaction_id.is_(None), rule_account_id),
        else_=None,
    ).label("suggested_loan_account_id")
    candidate_patterns = ["대출", "상환", "이자", "원리금", "원금·이자", "원금 이자"]
    text_columns = (
        effective_category_major,
        effective_category_minor,
        Transaction.description,
        Transaction.merchant,
        Transaction.payment_method,
    )
    candidate_conditions = [
        Transaction.id.in_(history_candidate_ids or set()),
        LoanTransactionLink.transaction_id.is_not(None),
        effective_category_major == "금융",
        rule_account_id.is_not(None),
    ]
    for pattern in candidate_patterns:
        like_pattern = f"%{pattern}%"
        candidate_conditions.extend(
            column.ilike(like_pattern) for column in text_columns
        )

    query = (
        select(
            Transaction.id.label("transaction_id"),
            Transaction.date,
            Transaction.time,
            Transaction.effective_type.label("type"),
            effective_category_major,
            effective_category_minor,
            Transaction.description,
            Transaction.merchant,
            Transaction.amount,
            Transaction.currency,
            Transaction.payment_method,
            Transaction.memo.label("transaction_memo"),
            LoanTransactionLink.loan_account_id,
            LoanTransactionLink.repayment_type,
            LoanTransactionLink.source.label("link_source"),
            LoanTransactionLink.memo.label("link_memo"),
            LoanTransactionLink.created_at.label("link_created_at"),
            LoanTransactionLink.updated_at.label("link_updated_at"),
            LoanAccount.lender,
            LoanAccount.product_name,
            LoanAccount.display_name_user,
            LoanAccount.loan_kind,
            suggested_account_id,
        )
        .select_from(Transaction)
        .outerjoin(
            LoanTransactionLink,
            LoanTransactionLink.transaction_id == Transaction.id,
        )
        .outerjoin(
            LoanAccount,
            LoanAccount.id == LoanTransactionLink.loan_account_id,
        )
        .outerjoin(
            LoanCandidateReview,
            LoanCandidateReview.transaction_id == Transaction.id,
        )
        .where(Transaction.effective_type == "지출")
        .where(Transaction.is_deleted.is_(False))
        .where(Transaction.merged_into_id.is_(None))
        .where(or_(*candidate_conditions))
    )
    if start_date is not None:
        query = query.where(Transaction.date >= start_date)
    if end_date is not None:
        query = query.where(Transaction.date <= end_date)
    if linked == "linked":
        query = query.where(LoanTransactionLink.transaction_id.is_not(None))
    elif linked == "unlinked":
        query = query.where(LoanTransactionLink.transaction_id.is_(None))
    if loan_account_id is not None:
        query = query.where(LoanTransactionLink.loan_account_id == loan_account_id)
    if repayment_type is not None:
        query = query.where(LoanTransactionLink.repayment_type == repayment_type)
    match review_status:
        case "pending":
            query = query.where(
                or_(
                    LoanCandidateReview.id.is_(None),
                    LoanCandidateReview.review_status == "pending",
                )
            )
        case "not_candidate":
            query = query.where(LoanCandidateReview.review_status == "not_candidate")
        case "all":
            pass
        case _ as unreachable:
            assert_never(unreachable)
    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                Transaction.description.ilike(pattern),
                Transaction.merchant.ilike(pattern),
                Transaction.memo.ilike(pattern),
                Transaction.payment_method.ilike(pattern),
                LoanAccount.lender.ilike(pattern),
                LoanAccount.product_name.ilike(pattern),
                LoanAccount.display_name_user.ilike(pattern),
            )
        )
    return query


def _serialize_mapping_row(row) -> LoanTransactionMappingItem:
    link = None
    if row["loan_account_id"] is not None:
        link = LoanTransactionLinkItem(
            transaction_id=row["transaction_id"],
            loan_account_id=row["loan_account_id"],
            lender=row["lender"],
            product_name=row["product_name"],
            display_name_user=row["display_name_user"],
            display_name=_display_name(
                row["lender"],
                row["product_name"],
                row["display_name_user"],
            ),
            loan_kind=row["loan_kind"] or "unknown",
            repayment_type=row["repayment_type"],
            source=row["link_source"],
            memo=row["link_memo"],
            created_at=row["link_created_at"],
            updated_at=row["link_updated_at"],
        )
    return LoanTransactionMappingItem(
        transaction_id=row["transaction_id"],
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
        memo=row["transaction_memo"],
        link=link,
        suggested_loan_account_id=row["suggested_loan_account_id"],
        suggestion_basis="rule"
        if row["suggested_loan_account_id"] is not None
        else None,
    )


async def _resolve_account(
    db_session: AsyncSession,
    payload: LoanTransactionLinkUpsertRequest,
) -> LoanAccount:
    if payload.loan_account_id is not None:
        account = await db_session.get(LoanAccount, payload.loan_account_id)
        if account is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Loan account not found.",
            )
        return account

    lender = _normalize_required_text(payload.lender)
    product_name = _normalize_required_text(payload.product_name)
    account = await db_session.scalar(
        select(LoanAccount).where(
            LoanAccount.lender == lender,
            LoanAccount.product_name == product_name,
        )
    )
    if account is not None:
        return account

    account = LoanAccount(
        lender=lender,
        product_name=product_name,
    )
    db_session.add(account)
    await db_session.flush()
    return account


async def _resolve_metadata_account(
    db_session: AsyncSession,
    payload: LoanAccountMetadataUpdateRequest,
) -> LoanAccount:
    if payload.loan_account_id is not None:
        account = await db_session.get(LoanAccount, payload.loan_account_id)
        if account is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Loan account not found.",
            )
        return account

    lender = _normalize_required_text(payload.lender)
    product_name = _normalize_required_text(payload.product_name)
    account = await db_session.scalar(
        select(LoanAccount).where(
            LoanAccount.lender == lender,
            LoanAccount.product_name == product_name,
        )
    )
    if account is not None:
        return account

    account = LoanAccount(lender=lender, product_name=product_name)
    db_session.add(account)
    await db_session.flush()
    return account


async def _get_transaction_or_404(
    db_session: AsyncSession,
    transaction_id: int,
) -> Transaction:
    transaction = await db_session.get(Transaction, transaction_id)
    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )
    return transaction


async def _load_transactions_by_ids_or_404(
    db_session: AsyncSession,
    transaction_ids: list[int],
) -> list[Transaction]:
    unique_ids = list(dict.fromkeys(transaction_ids))
    result = await db_session.execute(
        select(Transaction)
        .where(Transaction.id.in_(unique_ids))
        .order_by(Transaction.id)
        .with_for_update()
    )
    transactions = list(result.scalars().all())
    found_ids = {transaction.id for transaction in transactions}
    missing_ids = [
        transaction_id
        for transaction_id in unique_ids
        if transaction_id not in found_ids
    ]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transactions not found: {missing_ids}",
        )
    return transactions


async def _load_link_item_or_500(
    db_session: AsyncSession,
    transaction_id: int,
) -> LoanTransactionLinkItem:
    link = await _load_link_item(db_session, transaction_id)
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Loan transaction link was not persisted.",
        )
    return link


async def _load_link_item(
    db_session: AsyncSession,
    transaction_id: int,
) -> LoanTransactionLinkItem | None:
    result = await db_session.execute(
        select(LoanTransactionLink, LoanAccount)
        .join(LoanAccount, LoanTransactionLink.loan_account_id == LoanAccount.id)
        .where(LoanTransactionLink.transaction_id == transaction_id)
    )
    row = result.first()
    if row is None:
        return None
    link, account = row
    return LoanTransactionLinkItem(
        transaction_id=link.transaction_id,
        loan_account_id=account.id,
        lender=account.lender,
        product_name=account.product_name,
        display_name_user=account.display_name_user,
        display_name=_display_name(
            account.lender,
            account.product_name,
            account.display_name_user,
        ),
        loan_kind=account.loan_kind or "unknown",
        repayment_type=link.repayment_type,
        source=link.source,
        memo=link.memo,
        created_at=link.created_at,
        updated_at=link.updated_at,
    )


async def _load_latest_loan_model_for_key(
    db_session: AsyncSession,
    *,
    lender: str,
    product_name: str,
) -> Loan | None:
    return await db_session.scalar(
        select(Loan)
        .where(Loan.lender == lender)
        .where(Loan.product_name == product_name)
        .order_by(Loan.snapshot_date.desc(), Loan.id.desc())
        .limit(1)
    )


async def _load_loan_kind_for_key(
    db_session: AsyncSession,
    *,
    lender: str,
    product_name: str,
) -> str | None:
    return await db_session.scalar(
        select(LoanAccount.loan_kind)
        .where(LoanAccount.lender == lender)
        .where(LoanAccount.product_name == product_name)
        .limit(1)
    )


async def _load_account_keys_for_ids(
    db_session: AsyncSession,
    *,
    account_ids: set[int],
) -> list[tuple[str, str]]:
    if not account_ids:
        return []
    result = await db_session.execute(
        select(LoanAccount.lender, LoanAccount.product_name).where(
            LoanAccount.id.in_(account_ids)
        )
    )
    return [_account_key(lender, product_name) for lender, product_name in result.all()]


async def _load_linked_repayment_observations(
    db_session: AsyncSession,
    *,
    lender: str,
    product_name: str,
    reference_date: date,
    lookback_months: int,
    transaction_overrides: dict[int, dict] | None = None,
    transaction_additions=(),
    apply_loan_rules=False,
    start_date: date | None = None,
) -> LinkedRepaymentObservations:
    window_start = _month_window_start(reference_date, lookback_months)
    window_end = _complete_month_window_end(reference_date)
    if window_end < window_start:
        empty: LinkedRepaymentObservations = {
            "monthly_totals": [],
            "monthly_types": [],
            "observation_months": [],
        }
        if start_date is not None:
            empty["first_installment_period"] = None
        return empty

    lines, loan_links = repayment_flow_lines(
        transaction_overrides,
        transaction_additions=transaction_additions,
        apply_loan_rules=apply_loan_rules,
        include_links=True,
    )
    scope = (
        select(lines)
        .join(LoanAccount, LoanAccount.id == lines.c.loan_account_id)
        .where(LoanAccount.lender == lender)
        .where(LoanAccount.product_name == product_name)
        .where(lines.c.flow_row == "committed_loan")
        .where(lines.c.date.between(window_start, window_end))
        .subquery("loan_observations")
    )
    # One read of the view for both answers. Repayment type follows the attributed
    # purchase, including allocated refunds: evidence for the estimator, not another
    # amount. A transaction has at most one link, so the join never repeats a line
    # and the per-type sums add up to the month.
    rows = await db_session.execute(
        select(scope.c.period, loan_links.c.repayment_type, loan_repayment_total(scope))
        .outerjoin(
            loan_links,
            loan_links.c.transaction_id == scope.c.attributed_transaction_id,
        )
        .group_by(scope.c.period, loan_links.c.repayment_type)
        .order_by(scope.c.period)
    )
    monthly_totals: dict[str, Decimal] = {}
    monthly_types: dict[str, set[str]] = {}
    for period, repayment_type, total in rows:
        monthly_totals[period] = monthly_totals.get(period, Decimal(0)) + Decimal(
            str(total)
        )
        monthly_types.setdefault(period, set()).add(repayment_type or "unknown")

    first_installment_period = None
    candidates = sorted(first_installment_periods(start_date))
    if candidates and candidates[0] <= _period_of_index(_month_index(window_end)):
        first_scope = (
            select(lines)
            .join(LoanAccount, LoanAccount.id == lines.c.loan_account_id)
            .where(LoanAccount.lender == lender)
            .where(LoanAccount.product_name == product_name)
            .where(lines.c.flow_row == "committed_loan")
            .where(lines.c.period.in_(candidates))
            .where(lines.c.date <= window_end)
            .subquery("loan_first_installment")
        )
        for period, total in (
            await db_session.execute(
                select(first_scope.c.period, loan_repayment_total(first_scope))
                .group_by(first_scope.c.period)
                .order_by(first_scope.c.period)
            )
        ).all():
            if total is not None and Decimal(str(total)) > 0:
                first_installment_period = period
                break
    observed: LinkedRepaymentObservations = {
        "monthly_totals": [
            total.quantize(Decimal("0.01")) for total in monthly_totals.values()
        ],
        "monthly_types": [monthly_types[period] for period in monthly_totals],
        "observation_months": list(monthly_totals),
    }
    if start_date is not None:
        observed["first_installment_period"] = first_installment_period
    return observed


def _month_window_start(reference_date: date, lookback_months: int) -> date:
    month_index = (reference_date.year * 12 + reference_date.month - 1) - (
        lookback_months - 1
    )
    year = month_index // 12
    month = month_index % 12 + 1
    return date(year, month, 1)


def _complete_month_window_end(reference_date: date) -> date:
    if (
        reference_date.day
        == calendar.monthrange(
            reference_date.year,
            reference_date.month,
        )[1]
    ):
        return reference_date
    previous_month_index = reference_date.year * 12 + reference_date.month - 2
    year = previous_month_index // 12
    month = previous_month_index % 12 + 1
    return date(year, month, calendar.monthrange(year, month)[1])


def _estimate_monthly_payment(
    monthly_totals: list[Decimal],
    *,
    min_observations: int,
    loan_kind: str | None,
) -> Decimal | None:
    if len(monthly_totals) < min_observations:
        return None
    if loan_kind == "overdraft":
        recent_totals = monthly_totals[-3:]
        return max(
            sum(recent_totals, Decimal("0")) / len(recent_totals), Decimal("0")
        ).quantize(Decimal("0.01"))
    return max(Decimal(median(monthly_totals)), Decimal("0")).quantize(Decimal("0.01"))


def _infer_repayment_method(monthly_type_sets: list[set[str]]) -> str | None:
    if monthly_type_sets and all(
        type_set == {"mixed"} for type_set in monthly_type_sets
    ):
        return "principal_interest"
    return None


def _is_estimate_overwritable(source: str | None) -> bool:
    return source in {None, "", *AUTOMATIC_MONTHLY_PAYMENT_SOURCES}


def _build_account_candidate(
    *,
    account: LoanAccount | None,
    snapshot: LoanSnapshotRecord | None,
    lender: str,
    product_name: str,
    as_of_date: date | None,
) -> LoanAccountCandidateResponse:
    latest_snapshot_date = None
    latest_principal = None
    latest_balance = None
    latest_interest_rate = None
    loan_start_date = None
    loan_maturity_date = None
    if snapshot is not None:
        latest_snapshot_date = snapshot["latest_snapshot_date"]
        latest_principal = snapshot["latest_principal"]
        latest_balance = snapshot["latest_balance"]
        latest_interest_rate = snapshot["latest_interest_rate"]
        loan_start_date = snapshot["loan_start_date"]
        loan_maturity_date = snapshot["loan_maturity_date"]

    resolved_latest_snapshot_date = (
        latest_snapshot_date if isinstance(latest_snapshot_date, date) else None
    )
    resolved_maturity_date = (
        loan_maturity_date if isinstance(loan_maturity_date, date) else None
    )
    observed_balance = latest_balance if isinstance(latest_balance, Decimal) else None
    observed_principal = (
        latest_principal if isinstance(latest_principal, Decimal) else None
    )
    is_hidden = bool(account is not None and account.is_hidden)
    is_stale = (
        as_of_date is not None
        and resolved_latest_snapshot_date is not None
        and resolved_latest_snapshot_date < as_of_date
    )
    is_matured = (
        as_of_date is not None
        and resolved_maturity_date is not None
        and resolved_maturity_date < as_of_date
    )
    has_observed_debt = (observed_balance or Decimal("0")) > 0 or (
        observed_principal or Decimal("0")
    ) > 0
    if is_hidden:
        lifecycle_status = "user_hidden"
    elif is_matured and is_stale and has_observed_debt:
        lifecycle_status = "past_maturity_with_last_observed_balance"
    elif is_matured and is_stale:
        lifecycle_status = "matured_and_missing_from_latest_snapshot"
    elif is_matured:
        lifecycle_status = "matured"
    elif is_stale:
        lifecycle_status = "stale_missing_from_latest_snapshot"
    elif resolved_latest_snapshot_date is not None:
        lifecycle_status = "active"
    else:
        lifecycle_status = "metadata_only_no_snapshot"
    is_active = lifecycle_status == "active"
    excluded_reason = None
    if is_hidden:
        excluded_reason = "user_hidden"
    elif not is_active:
        excluded_reason = (
            "matured_missing_from_latest_snapshot"
            if is_matured and is_stale
            else "not_in_latest_snapshot"
        )

    return LoanAccountCandidateResponse(
        loan_account_id=account.id if account is not None else None,
        lender=lender,
        product_name=product_name,
        display_name_user=account.display_name_user if account is not None else None,
        display_name=_display_name(
            lender,
            product_name,
            account.display_name_user if account is not None else None,
        ),
        loan_kind=account.loan_kind
        if account is not None and account.loan_kind
        else "unknown",
        loan_start_date=loan_start_date if isinstance(loan_start_date, date) else None,
        loan_maturity_date=loan_maturity_date
        if isinstance(loan_maturity_date, date)
        else None,
        as_of_date=as_of_date,
        latest_snapshot_date=resolved_latest_snapshot_date,
        is_active=is_active,
        is_hidden=is_hidden,
        is_matured=is_matured,
        is_stale=is_stale,
        lifecycle_status=lifecycle_status,
        latest_balance=observed_balance,
        last_observed_balance=observed_balance,
        last_observed_principal=observed_principal,
        last_observed_snapshot_date=resolved_latest_snapshot_date,
        included_in_active_summary=is_active,
        excluded_from_summary_reason=excluded_reason,
        stable_identity_status="stable_lender_product",
        stable_identity_reason=None,
        latest_interest_rate=latest_interest_rate
        if isinstance(latest_interest_rate, Decimal)
        else None,
    )


def _account_key(lender: str, product_name: str) -> tuple[str, str]:
    return (lender, product_name)


def _loan_transaction_candidate_key(transaction_id: int) -> str:
    return f"loan_transaction:{transaction_id}"


def _serialize_loan_candidate_review(
    review: LoanCandidateReview,
) -> LoanCandidateReviewResponse:
    return LoanCandidateReviewResponse(
        candidate_key=review.candidate_key,
        candidate_type="loan_transaction",
        transaction_id=review.transaction_id,
        review_status=review.review_status,
        memo=review.memo,
        reviewed_at=review.reviewed_at,
    )


def _display_name(
    lender: str,
    product_name: str,
    display_name_user: str | None = None,
) -> str:
    if display_name_user:
        return display_name_user
    return f"{lender} {product_name}"


def _normalize_required_text(value: str | None) -> str:
    normalized = (value or "").strip()
    if not normalized:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="lender and product_name must not be blank.",
        )
    return normalized


def _normalize_optional_text(value: str | None) -> str | None:
    normalized = (value or "").strip()
    return normalized or None


async def accept_loan_suggestions(
    db_session: AsyncSession, payload: LoanSuggestionAcceptRequest
) -> LoanTransactionLinkBulkUpsertResponse:
    """Recheck each human-confirmed target and commit all links atomically."""
    ids = [item.transaction_id for item in payload.items]
    if len(set(ids)) != len(ids):
        raise HTTPException(status_code=422, detail="transaction_ids must be unique")
    # Lock in stable order before checking fresh links/suggestions.
    await db_session.execute(
        select(Transaction)
        .where(Transaction.id.in_(ids))
        .order_by(Transaction.id)
        .with_for_update()
    )
    if (
        await db_session.scalar(
            select(InstallmentTransactionLink.id)
            .where(InstallmentTransactionLink.transaction_id.in_(ids))
            .limit(1)
        )
        is not None
    ):
        raise HTTPException(
            status_code=409,
            detail="할부 연결이 있는 거래는 대출 추천으로 연결할 수 없습니다.",
        )
    mappings = await list_loan_transaction_mappings(
        db_session,
        start_date=None,
        end_date=None,
        search=None,
        linked="unlinked",
        loan_account_id=None,
        repayment_type=None,
        page=1,
        per_page=2**31 - 1,
    )
    by_id = {item.transaction_id: item for item in mappings.items}
    loan_keys = []
    for requested in payload.items:
        item = by_id.get(requested.transaction_id)
        if (
            item is None
            or item.suggestion_ambiguous
            or item.suggested_loan_account_id != requested.loan_account_id
        ):
            raise HTTPException(
                status_code=409,
                detail="추천이 변경되었습니다. 새로고침 후 다시 확인하세요.",
            )
        account = await db_session.get(LoanAccount, requested.loan_account_id)
        if account is None:
            raise HTTPException(status_code=409, detail="대출 계좌가 변경되었습니다.")
        loan_keys.append(_account_key(account.lender, account.product_name))
    for requested in payload.items:
        db_session.add(
            LoanTransactionLink(
                transaction_id=requested.transaction_id,
                loan_account_id=requested.loan_account_id,
                repayment_type="unknown",
                source="manual",
            )
        )
    try:
        await db_session.flush()
        await apply_loan_repayment_estimates_for_latest_snapshots(
            db_session, loan_keys=loan_keys
        )
        await db_session.commit()
    except IntegrityError as exc:
        await db_session.rollback()
        raise HTTPException(
            status_code=409, detail="연결이 변경되었습니다. 새로고침하세요."
        ) from exc
    return LoanTransactionLinkBulkUpsertResponse(updated=len(ids))
