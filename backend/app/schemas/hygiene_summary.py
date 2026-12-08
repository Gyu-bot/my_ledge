"""Read-only counts for the home cleanup checklist."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.read_surface import ReadEnvelope

HygieneItemKey = Literal[
    "adjustability_undecided",
    "uncategorized_major",
    "installment_link_unconfirmed",
    "recurring_confirmation_pending",
    "transfer_purpose_undecided",
    "loan_repayment_metadata_missing",
    "asset_liquidity_metadata_missing",
]
HygieneItemUnit = Literal["transaction", "commitment", "loan", "asset"]


class HygieneItem(BaseModel):
    key: HygieneItemKey
    label: str
    unit: HygieneItemUnit
    unit_label: str
    count: int = Field(ge=0)
    amount: int | None = Field(default=None, description="amount_basis 기준 원화 금액.")
    gross_amount: int | None = Field(
        default=None, ge=0, description="해당 지출 줄의 원화 절댓값 합."
    )
    amount_basis: str | None = None
    as_of: date | None
    route: str
    description: str


class ReadHygieneSummaryData(BaseModel):
    items: list[HygieneItem]


class ReadHygieneSummaryResponse(ReadEnvelope):
    data: ReadHygieneSummaryData
