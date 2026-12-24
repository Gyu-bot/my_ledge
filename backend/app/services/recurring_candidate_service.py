"""Read-only discovery of possible merchant renames on recurring payments."""

import json
import re
import unicodedata
from calendar import monthrange
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
from statistics import median

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.nature_axes import RecurringCommitment
from app.models.recurring_candidate_review import RecurringCandidateReview
from app.models.transaction import Transaction
from app.schemas.nature_axes import (
    RecurringMatchBasis,
    RecurringRenamedCandidate,
    RecurringRenamedCandidateEvidence,
    RecurringRenamedCandidateListResponse,
    RecurringRenamedCandidateReviewRequest,
    RecurringRenamedCandidateReviewResponse,
    RecurringRenamedCandidateTransaction,
)
from app.services.metric_views import (
    EXPENSE,
    METRIC_CURRENCY,
    METRIC_TRANSACTIONS_VIEW,
    TRANSACTION_NATURE_VIEW,
)
from app.services.nature_axes_service import (
    _commitment_or_404,
    _membership_ineligibility,
    _membership_write,
)

_RECENT_PAYMENTS = 6


def _normalize(value: str | None) -> str:
    return " ".join((value or "").casefold().split())


# Name evidence is deliberately separate from the stable dismissal key.
# Strip generic wrappers *before* looking for a shared brand, including
# payment processor tokens with an attached prefix (e.g. a fictional PG).
_COMMON_WORDS = {
    "주식회사",
    "유한회사",
    "법인",
    "결제",
    "결제대행",
    "결제대행사",
    "정기결제",
    "온라인",
    "가맹점",
    "서비스",
    "지점",
    "본점",
    "본사",
    "직영점",
    "페이",
    "카드",
    "페이먼츠",
    "페이먼트",
    "전자결제",
    "정기구독",
    "정기",
    "자동결제",
    "결제서비스",
    "payment",
    "payments",
    "pay",
    "pg",
    "inc",
    "corp",
    "corporation",
    "co",
    "ltd",
    "limited",
    "llc",
    "company",
    "branch",
    "store",
    "online",
    "service",
    "구독",
    "구독료",
    "이용료",
    "멤버십",
    "프리미엄",
    "코리아",
    "스토어",
    "쇼핑",
    "쇼핑몰",
    "마켓",
    "subscription",
    "subscriptions",
    "membership",
    "premium",
    "plus",
    "plan",
    "monthly",
    "billing",
    "invoice",
    "recurring",
    "korea",
    "shop",
    "shopping",
    "market",
    "http",
    "https",
}
# Card descriptors truncate long words ("SUBSCR"), so a cut-off common word
# is still a common word.
_LONG_COMMON_WORDS = tuple(word for word in _COMMON_WORDS if len(word) >= 7)


def _is_common_word(word: str) -> bool:
    return word in _COMMON_WORDS or (
        len(word) >= 5 and any(common.startswith(word) for common in _LONG_COMMON_WORDS)
    )


_MATCH_LABELS: dict[RecurringMatchBasis, str] = {
    "similar_name": "거래처 이름이 이어짐",
    "continued_monthly": "다음 달부터 매월 한 번씩 결제",
}


def _name_parts(name: str) -> tuple[set[str], bool]:
    """Comparable brand words, and whether only a processor name was left."""
    # "_" counts as a word character in regex, so it would hide the boundaries.
    text = unicodedata.normalize("NFKC", name).casefold().replace("_", " ")
    text = re.sub(r"주식회사|유한회사|\(\s*[주유]\s*\)", " ", text)
    # The word before a branch or processor marker names the place or the
    # processor ("강남역 1호점", "가상나루-PG"), so it is not brand evidence.
    bare = re.sub(r"[a-z0-9가-힣]+\s*(?:지점|본점|직영점|branch)\b", " ", text)
    bare = re.sub(r"[a-z0-9가-힣]+\s+\d+\s*호점\b", " ", bare)
    bare, processors = re.subn(
        r"\b[a-z0-9가-힣]+[\s\-./]*(?:결제대행사?|페이먼[츠트]|페이|payments?|pay|pg)\b",
        " ",
        bare,
    )
    words = _brand_words(bare)
    if words:
        # A brand that is too short to compare still counts as the brand: do
        # not fall back to the place or processor it shares with others.
        return _comparable(words), False
    # Nothing else is left, so that word is the only name we have
    # ("별빛나루 결제대행사").
    return _comparable(_brand_words(text)), processors > 0


def _brand_words(text: str) -> list[str]:
    words = [
        word
        for word in re.findall(r"[a-z0-9가-힣]+", text)
        if not _is_common_word(word)
        and not word.endswith(
            (
                "페이",
                "페이먼츠",
                "페이먼트",
                "결제대행",
                "payment",
                "payments",
                "pay",
                "pg",
            )
        )
        and not re.fullmatch(r"\d+(?:호점)?", word)
    ]
    # "서쪽나루점" next to a brand is a branch; alone, "파도상점" is the brand.
    return [word for word in words if not word.endswith("점")] or words


def _comparable(words: list[str]) -> set[str]:
    return {
        word
        for word in [*words, "".join(words)]
        if len(re.findall("[가-힣]", word)) >= 3 or len(re.findall("[a-z]", word)) >= 4
    }


def _similar_name(old: str, new: str) -> bool:
    previous, old_processor = _name_parts(old)
    current, new_processor = _name_parts(new)
    if old_processor and new_processor:
        return False
    return any(a in b or b in a for a in previous for b in current)


def _key(commitment_id: int, payment_method: str, merchant: str) -> str:
    return sha256(
        json.dumps(
            [commitment_id, payment_method, merchant], ensure_ascii=False
        ).encode()
    ).hexdigest()


def _month(day: date) -> tuple[int, int]:
    return day.year, day.month


def _median_day(dates: list[date]) -> float:
    # Unwrap around the most central observed day (latest wins ties), so
    # dates such as the 30th and the 1st do not produce a mid-month reference.
    days = [day.day for day in dates]

    def offset(day: int, anchor: int) -> int:
        return (day - anchor + 15) % 31 - 15

    anchor = min(days, key=lambda item: sum(abs(offset(day, item)) for day in days))
    return 1 + (anchor + median([offset(day, anchor) for day in days]) - 1) % 31


def _day_diff(day: date, reference_day: float) -> float:
    # Consider the nearest actual monthly date, including neighboring months.
    # A 30th/31st anchor clips to the last available day in short months.
    month_start = date(day.year, day.month, 1)
    days = monthrange(day.year, day.month)[1]
    distances = [abs(day.day - min(reference_day, days))]
    if month_start > date.min:
        year, month = (day.year, day.month - 1) if day.month > 1 else (day.year - 1, 12)
        prev_days = monthrange(year, month)[1]
        distances.append(day.day + prev_days - min(reference_day, prev_days))
    if (day.year, day.month) < (9999, 12):
        year, month = (day.year, day.month + 1) if day.month < 12 else (day.year + 1, 1)
        distances.append(
            days - day.day + min(reference_day, monthrange(year, month)[1])
        )
    return min(distances)


@dataclass(frozen=True)
class _Reference:
    commitment: RecurringCommitment
    method_key: str
    payment_method: str
    amount: float
    day: float
    last_date: date
    months: set[tuple[int, int]]


def _reference(
    commitment: RecurringCommitment, rows: list[Transaction]
) -> _Reference | None:
    months = {_month(row.date) for row in rows}
    if commitment.cycle is None and len(months) < 2:
        return None
    usable = [
        (row, method) for row in rows if (method := _normalize(row.payment_method))
    ][:_RECENT_PAYMENTS]
    if len(usable) < 2:
        return None
    # Rows are newest first. Counter preserves that order when counts tie.
    method_key = Counter(method for _, method in usable).most_common(1)[0][0]
    method_name = next(
        (row.payment_method or "").strip()
        for row, method in usable
        if method == method_key
    )
    return _Reference(
        commitment=commitment,
        method_key=method_key,
        payment_method=method_name,
        amount=median([abs(row.amount) for row, _ in usable]),
        day=_median_day([row.date for row, _ in usable]),
        last_date=rows[0].date,
        months=months,
    )


def _already_matches_merchant(
    merchant_key: str, commitment: RecurringCommitment
) -> bool:
    old = _normalize(commitment.merchant)
    if commitment.merchant_match == "prefix":
        return merchant_key.replace(" ", "").startswith(old.replace(" ", ""))
    if commitment.merchant_match == "contains":
        return old.replace(" ", "") in merchant_key.replace(" ", "")
    return merchant_key == old


def _continued_monthly(
    ref: _Reference,
    matches: list[tuple[Transaction, float]],
    expense_count: int,
) -> bool:
    # All effective expenses must be represented, including ones that would
    # have failed the method, date, amount or membership predicates.
    if len(matches) < 2 or expense_count != len(matches):
        return False
    for offset, (row, _) in enumerate(reversed(matches), start=1):
        years = row.date.year - ref.last_date.year
        if years * 12 + row.date.month - ref.last_date.month != offset:
            return False
        if abs(abs(row.amount) - ref.amount) * 20 > ref.amount:
            return False
    return True


def _make_candidate(
    reference: _Reference,
    merchant_key: str,
    matches: list[tuple[Transaction, float]],
    dismissed: set[tuple[int, str]],
    basis: RecurringMatchBasis,
) -> RecurringRenamedCandidate:
    target = reference.commitment
    key = _key(target.id, reference.method_key, merchant_key)
    latest = matches[0][0]
    amount = median([abs(row.amount) for row, _ in matches])
    diff_pct = (amount - reference.amount) * 100 / reference.amount
    max_day_diff = max(diff for _, diff in matches)
    reference_won = f"{reference.amount:,.1f}".removesuffix(".0")
    candidate_won = f"{amount:,.1f}".removesuffix(".0")
    return RecurringRenamedCandidate(
        candidate_key=key,
        commitment_id=target.id,
        commitment_name=target.label or target.merchant or target.category_major,
        merchant=latest.merchant,
        payment_method=(latest.payment_method or "").strip(),
        transaction_ids=[row.id for row, _ in matches],
        transactions=[
            RecurringRenamedCandidateTransaction(
                transaction_id=row.id,
                date=row.date,
                merchant=row.merchant,
                amount=row.amount,
            )
            for row, _ in matches
        ],
        review_status="dismissed" if (target.id, key) in dismissed else "pending",
        evidence=RecurringRenamedCandidateEvidence(
            match_basis=basis,
            match_basis_label=_MATCH_LABELS[basis],
            reference_payment_method=reference.payment_method,
            reference_amount_median=reference.amount,
            candidate_amount_median=amount,
            amount_diff_pct=diff_pct,
            reference_day_of_month=reference.day,
            max_day_diff=max_day_diff,
            last_member_date=reference.last_date,
            observed_count=len(matches),
            summary=(
                f"{_MATCH_LABELS[basis]} · 결제 금액 중앙값 {reference_won}원 → {candidate_won}원 "
                f"({diff_pct:+.1f}%) · 결제일 차이 최대 {max_day_diff:g}일 "
                f"· 후보 거래 {len(matches)}건"
            ),
        ),
    )


async def _discover(
    db: AsyncSession, commitment_id: int | None
) -> list[RecurringRenamedCandidate]:
    nature = TRANSACTION_NATURE_VIEW
    commitment_query = select(RecurringCommitment).where(
        RecurringCommitment.match_scope == "merchant",
        or_(
            RecurringCommitment.cycle == "monthly", RecurringCommitment.cycle.is_(None)
        ),
    )
    commitments = {row.id: row for row in (await db.scalars(commitment_query)).all()}
    if not commitments:
        return []

    expenses = (
        select(Transaction)
        .join(nature, nature.c.transaction_id == Transaction.id)
        .where(
            Transaction.type == EXPENSE,
            func.upper(Transaction.currency) == METRIC_CURRENCY,
            Transaction.amount < 0,
        )
        .order_by(Transaction.date.desc(), Transaction.id.desc())
    )
    histories: dict[int, list[Transaction]] = defaultdict(list)
    for row, target_id in await db.execute(
        expenses.add_columns(nature.c.recurring_commitment_id).where(
            nature.c.recurring_commitment_id.in_(commitments)
        )
    ):
        histories[target_id].append(row)

    references: dict[str, list[_Reference]] = defaultdict(list)
    for target_id, rows in histories.items():
        ref = _reference(commitments[target_id], rows)
        if ref and (
            ref.commitment.end_date is None or ref.last_date < ref.commitment.end_date
        ):
            references[ref.method_key].append(ref)
    if not references:
        return []

    matches: dict[tuple[int, str, str], list[tuple[Transaction, float]]] = defaultdict(
        list
    )
    references_by_id = {
        ref.commitment.id: ref for items in references.values() for ref in items
    }
    unmatched = expenses.where(
        nature.c.recurring_commitment_id.is_(None),
        nature.c.excluded_from_commitments.is_(False),
        _membership_ineligibility().is_(None),
        Transaction.payment_method.is_not(None),
        Transaction.date > min(ref.last_date for ref in references_by_id.values()),
    )
    # Keep the SQL view's effective categories, including explicit overrides.
    categories = {}
    for row, major, minor in await db.execute(
        unmatched.add_columns(
            nature.c.effective_category_major, nature.c.effective_category_minor
        )
    ):
        categories[row.id] = (major, minor)
        payment_method = _normalize(row.payment_method)
        merchant = _normalize(row.merchant)
        if not merchant:
            continue
        for ref in references.get(payment_method, ()):
            target = ref.commitment
            if (
                row.date <= ref.last_date
                or _month(row.date) in ref.months
                or (target.end_date is not None and row.date > target.end_date)
                or _already_matches_merchant(merchant, target)
                or abs(abs(row.amount) - ref.amount) * 10 > ref.amount
            ):
                continue
            day_diff = _day_diff(row.date, ref.day)
            if day_diff <= 5:
                matches[target.id, payment_method, merchant].append((row, day_diff))

    if not matches:
        return []
    review = RecurringCandidateReview
    dismissed = {
        (target_id, key)
        for target_id, key in await db.execute(
            select(review.commitment_id, review.candidate_key).where(
                review.commitment_id.in_(references_by_id),
                review.review_status == "dismissed",
            )
        )
    }
    # Scan just the merchant column of the effective ledger, without any
    # candidate predicates. Whitespace/case variants share a single history.
    tx = METRIC_TRANSACTIONS_VIEW
    expense_counts = Counter(
        _normalize(name)
        for name in await db.scalars(select(tx.c.merchant).where(tx.c.type == EXPENSE))
    )
    best: dict[str, RecurringRenamedCandidate] = {}

    def rank(item: RecurringRenamedCandidate) -> tuple[bool, float, float, int]:
        evidence = item.evidence
        return (
            evidence.match_basis != "similar_name",
            abs(evidence.amount_diff_pct),
            evidence.max_day_diff,
            item.commitment_id,
        )

    for (target_id, _, merchant), rows in matches.items():
        ref = references_by_id[target_id]
        basis: RecurringMatchBasis
        if _similar_name(ref.commitment.merchant or "", merchant):
            basis = "similar_name"
        elif _continued_monthly(ref, rows, expense_counts[merchant]) and all(
            categories[row.id][0] in (None, "", "미분류")
            or categories[row.id]
            == (ref.commitment.category_major, ref.commitment.category_minor)
            for row, _ in rows
        ):
            basis = "continued_monthly"
        else:
            continue
        candidate = _make_candidate(ref, merchant, rows, dismissed, basis)
        if merchant not in best or rank(candidate) < rank(best[merchant]):
            best[merchant] = candidate
    # Filter only after global assignment, even for dismissal validation.
    items = [
        item
        for item in best.values()
        if commitment_id is None or item.commitment_id == commitment_id
    ]
    items.sort(
        key=lambda item: (item.transactions[0].date, item.candidate_key), reverse=True
    )
    return items


async def list_renamed_candidates(
    db: AsyncSession,
    *,
    commitment_id: int | None = None,
    include_dismissed: bool = False,
) -> RecurringRenamedCandidateListResponse:
    with db.no_autoflush:
        candidates = await _discover(db, commitment_id)
    return RecurringRenamedCandidateListResponse(
        items=[
            item
            for item in candidates
            if include_dismissed or item.review_status == "pending"
        ],
        dismissed_count=sum(item.review_status == "dismissed" for item in candidates),
    )


async def review_renamed_candidate(
    db: AsyncSession,
    candidate_key: str,
    payload: RecurringRenamedCandidateReviewRequest,
) -> RecurringRenamedCandidateReviewResponse:
    async with _membership_write(db):
        await _commitment_or_404(db, payload.commitment_id)
        review = await db.get(RecurringCandidateReview, candidate_key)
        if review is not None and review.commitment_id != payload.commitment_id:
            raise HTTPException(404, "이 묶음의 이름 변경 후보를 찾을 수 없습니다.")
        if payload.review_status == "dismissed":
            candidates = await _discover(db, payload.commitment_id)
            if not any(item.candidate_key == candidate_key for item in candidates):
                raise HTTPException(404, "이 묶음의 이름 변경 후보를 찾을 수 없습니다.")
            if review is None:
                db.add(
                    RecurringCandidateReview(
                        candidate_key=candidate_key,
                        commitment_id=payload.commitment_id,
                        review_status="dismissed",
                    )
                )
            else:
                review.review_status = "dismissed"
        elif review is not None:
            await db.delete(review)
    return RecurringRenamedCandidateReviewResponse(
        candidate_key=candidate_key, **payload.model_dump()
    )
