"""Shared contract for explicit transaction-level classification edits."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class BulkTransactionEditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transaction_ids: list[Annotated[int, Field(strict=True, gt=0)]] = Field(
        min_length=1,
        max_length=200,
        description="Unique positive transaction IDs. Duplicates are rejected.",
    )

    @field_validator("transaction_ids")
    @classmethod
    def validate_unique_ids(cls, ids: list[int]) -> list[int]:
        if len(set(ids)) != len(ids):
            raise ValueError("transaction_ids must be unique")
        return ids


BulkTransactionEditReason = Literal[
    "not_found",
    "inactive",
    "not_krw",
    "wrong_type",
    "loan_linked",
    "installment_linked",
    "fully_allocated_refund",
]


class BulkTransactionEditRejection(BaseModel):
    transaction_id: int
    reason_code: BulkTransactionEditReason
    detail: str


class BulkTransactionEditErrorDetail(BaseModel):
    code: Literal["bulk_transaction_edit_rejected"] = "bulk_transaction_edit_rejected"
    rejections: list[BulkTransactionEditRejection]


class BulkTransactionEditValidationIssue(BaseModel):
    loc: list[str | int]
    msg: str
    type: str


class BulkTransactionEditErrorResponse(BaseModel):
    detail: BulkTransactionEditErrorDetail | list[BulkTransactionEditValidationIssue]


class BulkTransactionEditResponse(BaseModel):
    transaction_ids: list[int]
    changed_count: int = Field(description="Rows inserted, updated, or deleted.")
