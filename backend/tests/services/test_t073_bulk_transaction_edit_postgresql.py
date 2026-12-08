"""Real PostgreSQL bulk-edit locks and whole-ledger rollback fingerprint."""

import asyncio
from datetime import date, time

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.models.transaction import Transaction
from app.models.transfer_purpose import TransferPurposeOverride
from app.schemas.nature_axes import BulkTransactionAdjustabilityRequest
from app.schemas.transfer_purpose import BulkTransferPurposeRequest
from app.services import bulk_transaction_edit_service
from app.services.nature_axes_service import (
    bulk_set_transaction_adjustability,
    delete_commitment,
)
from app.services.recurring_configuration_lock import _RECURRING_CONFIGURATION_LOCK
from app.services.transfer_purpose_service import bulk_set_transfer_purpose
from app.services.upload_rollback_service import LOCK_KEY, fingerprint
from test_metric_views_postgresql import migrated_url, pg_session  # noqa: F401


@pytest.mark.parametrize(
    ("kind", "bulk_write", "payload_type", "field", "value", "model"),
    [
        (
            "지출",
            bulk_set_transaction_adjustability,
            BulkTransactionAdjustabilityRequest,
            "adjustability",
            "adjustable",
            TransactionNatureOverride,
        ),
        (
            "이체",
            bulk_set_transfer_purpose,
            BulkTransferPurposeRequest,
            "purpose",
            "savings",
            TransferPurposeOverride,
        ),
    ],
)
async def test_bulk_write_holds_upload_and_target_locks_and_noop_keeps_fingerprint(
    pg_session: AsyncSession,  # noqa: F811
    monkeypatch,
    kind,
    bulk_write,
    payload_type,
    field,
    value,
    model,
) -> None:
    tx = Transaction(
        date=date(2026, 3, 8),
        time=time(12),
        type=kind,
        amount=-1000,
        currency="KRW",
        category_major="테스트",
        description="",
        merchant="판매자",
    )
    pg_session.add(tx)
    await pg_session.commit()
    tx_id = tx.id
    bind = pg_session.bind
    verify_calls = 0
    real_validate = bulk_transaction_edit_service._validate_transactions

    async def inspect_locks(db, ids, required_type):
        nonlocal verify_calls
        await real_validate(db, ids, required_type)
        async with bind.connect() as competitor:
            assert (
                await competitor.scalar(
                    text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": LOCK_KEY}
                )
                is False
            )
            with pytest.raises(DBAPIError) as locked:
                await competitor.execute(
                    text(
                        "SELECT id FROM transactions WHERE id = :id FOR UPDATE NOWAIT"
                    ),
                    {"id": tx_id},
                )
            assert locked.value.orig.sqlstate == "55P03"
        verify_calls += 1

    monkeypatch.setattr(
        bulk_transaction_edit_service, "_validate_transactions", inspect_locks
    )

    before = await fingerprint(pg_session)
    update = payload_type(transaction_ids=[tx_id], **{field: value})
    clear = payload_type(transaction_ids=[tx_id], **{field: None})
    timestamp = select(model.updated_at).where(model.transaction_id == tx_id)

    ineligible = payload_type(transaction_ids=[tx_id, 9999], **{field: value})
    with pytest.raises(HTTPException) as rejected:
        await bulk_write(pg_session, ineligible)
    assert rejected.value.status_code == 422
    assert rejected.value.detail["rejections"][0]["reason_code"] == "not_found"
    assert await fingerprint(pg_session) == before

    assert (await bulk_write(pg_session, update)).changed_count == 1
    set_fingerprint = await fingerprint(pg_session)
    set_timestamp = await pg_session.scalar(timestamp)
    assert set_fingerprint != before
    assert set_timestamp is not None
    assert (await bulk_write(pg_session, update)).changed_count == 0
    assert await fingerprint(pg_session) == set_fingerprint
    assert await pg_session.scalar(timestamp) == set_timestamp

    assert (await bulk_write(pg_session, clear)).changed_count == 1
    assert await fingerprint(pg_session) == before
    assert await pg_session.scalar(timestamp) is None
    assert (await bulk_write(pg_session, clear)).changed_count == 0
    assert await fingerprint(pg_session) == before
    assert verify_calls == 4
    async with bind.connect() as competitor:
        assert (
            await competitor.scalar(
                text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": LOCK_KEY}
            )
            is True
        )


async def test_bulk_adjustability_serializes_with_commitment_delete(
    pg_session: AsyncSession,  # noqa: F811
) -> None:
    tx = Transaction(
        date=date(2026, 3, 8),
        time=time(12),
        type="지출",
        amount=-1000,
        currency="KRW",
        category_major="테스트",
        description="",
        merchant="판매자",
    )
    commitment = RecurringCommitment(
        match_scope="merchant",
        merchant="판매자",
        category_major="테스트",
        origin="user",
    )
    pg_session.add_all([tx, commitment])
    await pg_session.flush()
    pg_session.add(
        TransactionNatureOverride(
            transaction_id=tx.id,
            commitment_id=commitment.id,
            source="user",
        )
    )
    await pg_session.commit()
    tx_id = tx.id
    commitment_id = commitment.id

    session_factory = async_sessionmaker(pg_session.bind, expire_on_commit=False)

    async with (
        session_factory() as deleter_session,
        session_factory() as writer_session,
    ):
        # Hold the recurring configuration lock in deleter_session before bulk
        # adjustability starts so writer_session must wait on the shared lock
        # order (upload -> recurring_configuration -> transaction rows).
        await deleter_session.execute(
            text("SELECT pg_advisory_xact_lock(:key)"),
            {"key": _RECURRING_CONFIGURATION_LOCK},
        )
        writer_task = asyncio.create_task(
            bulk_set_transaction_adjustability(
                writer_session,
                BulkTransactionAdjustabilityRequest(
                    transaction_ids=[tx_id], adjustability="adjustable"
                ),
            )
        )
        await asyncio.sleep(0.15)
        assert not writer_task.done()

        await delete_commitment(deleter_session, commitment_id)
        result = await asyncio.wait_for(writer_task, timeout=5)
        assert result.changed_count == 1

    pg_session.expire_all()
    stored = await pg_session.get(TransactionNatureOverride, tx_id)
    assert stored is not None
    assert stored.commitment_id is None
    assert stored.adjustability == "adjustable"
