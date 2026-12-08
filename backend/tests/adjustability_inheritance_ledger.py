"""Synthetic T069 ledger shared between SQLite and PostgreSQL tests."""

from datetime import date, time

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.nature_axes import (
    CategoryAdjustabilityDefault,
    RecurringCommitment,
    TransactionNatureOverride,
)
from app.models.transaction import Transaction

MERCHANT_ID = 101
OWN_VALUE_ID = 102
NO_DONOR_ID = 103
NULL_CATEGORY_ID = 204
DONOR_ID = 205
EXPLICIT_DONOR_ID = 208
ON_DATE = date(2031, 2, 10)
END_DATE = date(2031, 2, 12)
EARLY_DATE = date(2031, 2, 9)
MAJOR = "synthetic-major"
EXPLICIT_MAJOR = "synthetic-effective-major"
EXPLICIT_MINOR = "synthetic-effective-minor"
NO_VALUE_MAJOR = "synthetic-no-value"
AD_HOC_MAJOR = "synthetic-ad-hoc"
MERCHANT = "Synthetic merchant A"
OWN_VALUE = "Synthetic merchant B"
NO_DONOR = "Synthetic merchant C"

# Expected membership and value, independent of the ORM/view implementation.
EXPECTED = {
    "start": (MERCHANT_ID, "rule", "protected", "category_commitment"),
    "end": (MERCHANT_ID, "rule", "protected", "category_commitment"),
    "foreign": (MERCHANT_ID, "rule", "protected", "category_commitment"),
    "own": (OWN_VALUE_ID, "rule", "adjustable", "commitment"),
    "override": (MERCHANT_ID, "rule", "adjustable", "transaction"),
    "excluded": (None, None, "adjustable", "category_default"),
    "ad_hoc": (None, None, "adjustable", "category_default"),
    "no_donor": (NO_DONOR_ID, "rule", "undecided", "none"),
    "explicit": (MERCHANT_ID, "explicit", "adjustable", "category_commitment"),
    "category_member": (NULL_CATEGORY_ID, "rule", "adjustable", "category_default"),
    "income": (None, None, "not_applicable", "not_applicable"),
}


async def seed(db: AsyncSession) -> dict[str, int]:
    def bundle(
        id_: int,
        value: str | None,
        *,
        major: str = MAJOR,
        minor: str | None = None,
        merchant: str | None = None,
        start: date | None = ON_DATE,
        end: date | None = END_DATE,
    ) -> RecurringCommitment:
        return RecurringCommitment(
            id=id_,
            label=f"Synthetic bundle {id_}",
            match_scope="merchant" if merchant is not None else "category",
            merchant=merchant,
            category_major=major,
            category_minor=minor,
            start_date=start,
            end_date=end,
            adjustability=value,
            cycle="monthly",
            origin="user",
        )

    db.add_all(
        [
            bundle(MERCHANT_ID, None, merchant=MERCHANT),
            bundle(OWN_VALUE_ID, "adjustable", merchant=OWN_VALUE),
            bundle(NO_DONOR_ID, None, major=NO_VALUE_MAJOR, merchant=NO_DONOR),
            bundle(201, "adjustable", end=EARLY_DATE, start=None),
            bundle(202, "adjustable", start=date(2031, 2, 13), end=None),
            bundle(203, "adjustable", minor="synthetic-other-minor"),
            bundle(NULL_CATEGORY_ID, None),
            bundle(DONOR_ID, "protected"),
            bundle(206, "adjustable"),
            bundle(207, "protected", major=EXPLICIT_MAJOR, start=None, end=None),
            bundle(
                EXPLICIT_DONOR_ID,
                "adjustable",
                major=EXPLICIT_MAJOR,
                minor=EXPLICIT_MINOR,
                start=None,
                end=EARLY_DATE,
            ),
            bundle(209, None, major=NO_VALUE_MAJOR),
            bundle(210, "protected", major=NO_VALUE_MAJOR, start=None, end=EARLY_DATE),
            bundle(211, "protected", major=NO_VALUE_MAJOR, start=END_DATE, end=None),
            CategoryAdjustabilityDefault(
                category_major=MAJOR, adjustability="adjustable"
            ),
            CategoryAdjustabilityDefault(
                category_major=AD_HOC_MAJOR, adjustability="adjustable"
            ),
        ]
    )
    await db.flush()

    def transaction(
        name: str,
        *,
        merchant: str = MERCHANT,
        major: str = MAJOR,
        posted: date = ON_DATE,
        currency: str = "KRW",
        type_: str = "지출",
    ) -> Transaction:
        return Transaction(
            date=posted,
            time=time(12),
            type=type_,
            description=f"Synthetic {name}",
            merchant=merchant,
            category_major=major,
            amount=17 if type_ == "수입" else -17,
            currency=currency,
        )

    rows = {
        "start": transaction("start"),
        "end": transaction("end", posted=END_DATE),
        "foreign": transaction("foreign", currency="USD"),
        "own": transaction("own", merchant=OWN_VALUE),
        "override": transaction("override"),
        "excluded": transaction("excluded"),
        "ad_hoc": transaction("ad hoc", major=AD_HOC_MAJOR),
        "no_donor": transaction("no donor", merchant=NO_DONOR, major=NO_VALUE_MAJOR),
        "explicit": transaction(
            "explicit", major="synthetic-import", posted=EARLY_DATE
        ),
        "category_member": transaction("category member", merchant="Synthetic other"),
        "income": transaction("income", type_="수입"),
    }
    rows["explicit"].category_major_user = EXPLICIT_MAJOR
    rows["explicit"].category_minor_user = EXPLICIT_MINOR
    db.add_all(rows.values())
    await db.flush()
    ids = {name: row.id for name, row in rows.items()}
    db.add_all(
        [
            TransactionNatureOverride(
                transaction_id=ids["override"],
                adjustability="adjustable",
                source="user",
            ),
            TransactionNatureOverride(
                transaction_id=ids["excluded"],
                excluded_from_commitments=True,
                source="user",
            ),
            TransactionNatureOverride(
                transaction_id=ids["explicit"], commitment_id=MERCHANT_ID, source="user"
            ),
        ]
    )
    await db.commit()
    return ids
