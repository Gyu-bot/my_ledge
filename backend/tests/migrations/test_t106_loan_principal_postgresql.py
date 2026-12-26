"""A 0053 round trip preserves stored purposes and guards both write paths."""

import asyncio
import subprocess

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.transfer_purpose import TransferPurposeOverride, TransferPurposeRule

scratch_url = helpers.scratch_url
BEFORE = "20261225_0052"
AFTER = "20261226_0053"
STORED = (
    "SELECT 'rule', merchant, purpose FROM transfer_purpose_rules "
    "UNION ALL SELECT 'override', transaction_id::text, purpose "
    "FROM transfer_purpose_overrides ORDER BY 1, 2"
)


def test_loan_principal_round_trip(scratch_url):
    async def exercise(step):
        engine = create_async_engine(scratch_url)
        try:
            async with AsyncSession(engine) as db:
                if step == "seed":
                    db.add_all(
                        [
                            helpers._tx(
                                "cash-out", -100, helpers.JAN, id=1, type="이체"
                            ),
                            helpers._tx("loan-in", 100, helpers.JAN, id=2, type="이체"),
                            helpers._tx("card-co", -40, helpers.JAN, id=3, type="이체"),
                            TransferPurposeRule(
                                match_scope="merchant",
                                merchant="card-co",
                                purpose="card_payment",
                            ),
                        ]
                    )
                elif step == "rule":
                    db.add(
                        TransferPurposeRule(
                            match_scope="merchant",
                            merchant="loan-in",
                            purpose="loan_principal",
                        )
                    )
                elif step == "override":
                    await db.execute(
                        text(
                            "DELETE FROM transfer_purpose_rules "
                            "WHERE purpose='loan_principal'"
                        )
                    )
                    db.add(
                        TransferPurposeOverride(
                            transaction_id=1, purpose="loan_principal"
                        )
                    )
                elif step == "both":
                    db.add(
                        TransferPurposeOverride(
                            transaction_id=2, purpose="loan_principal"
                        )
                    )
                elif step == "clear":
                    await db.execute(
                        text(
                            "DELETE FROM transfer_purpose_overrides "
                            "WHERE purpose='loan_principal'"
                        )
                    )
                await db.commit()
                row = (
                    (await db.execute(text("SELECT * FROM vw_monthly_flow_summary")))
                    .mappings()
                    .one()
                )
                stored = (await db.execute(text(STORED))).all()
                assert ("rule", "card-co", "card_payment") in stored
                assert row["transfer_net"] == -40
                assert row["transfer_card_payment_net"] == -40
                if step in {"seed", "downgraded"}:
                    assert "transfer_loan_principal_amount" not in row
                    return stored
                expected = {
                    "upgraded": (0, 0, 0, 0),
                    "rule": (100, 0, 100, 100),
                    "override": (-100, 100, 0, 100),
                    "both": (0, 100, 100, 100),
                    "clear": (0, 0, 0, 0),
                }[step]
                assert (
                    row["transfer_loan_principal_net"],
                    row["transfer_loan_principal_sent_total"],
                    row["transfer_loan_principal_received_total"],
                    row["transfer_loan_principal_amount"],
                ) == expected
                assert row["transfer_net"] == (
                    row["transfer_card_payment_net"]
                    + row["transfer_loan_principal_net"]
                    + row["transfer_undecided_net"]
                )
                return stored
        finally:
            await engine.dispose()

    helpers._alembic(scratch_url, "upgrade", BEFORE)
    seeded = asyncio.run(exercise("seed"))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    assert asyncio.run(exercise("upgraded")) == seeded
    for step in ("rule", "override", "both"):
        asyncio.run(exercise(step))
        with pytest.raises(subprocess.CalledProcessError) as error:
            helpers._alembic(scratch_url, "downgrade", BEFORE)
        assert b"Change loan_principal purposes" in error.value.stderr
    asyncio.run(exercise("clear"))
    helpers._alembic(scratch_url, "downgrade", BEFORE)
    assert asyncio.run(exercise("downgraded")) == seeded
    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise("upgraded"))
