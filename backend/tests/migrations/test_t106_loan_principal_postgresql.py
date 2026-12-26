"""0053 and 0054 round trips keep stored purposes and refuse lossy downgrades."""

import asyncio
import subprocess

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.transfer_purpose import TransferPurposeOverride

scratch_url = helpers.scratch_url
BEFORE = "20261225_0052"
AFTER = "20261226_0053"
DIRECTION = "20261227_0054"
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
                        ]
                    )
                    await helpers.add_transfer_rule(db, "card-co", "card_payment")
                elif step == "rule":
                    await helpers.add_transfer_rule(db, "loan-in", "loan_principal")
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


RESOLVED = (
    "SELECT transaction_id, purpose, purpose_source, rule_id "
    "FROM vw_transfer_purpose ORDER BY transaction_id"
)


def test_rule_direction_round_trip(scratch_url):
    """0054 keeps every existing rule's result and refuses a lossy downgrade."""

    async def run(*steps, seed=()):
        engine = create_async_engine(scratch_url)
        try:
            async with AsyncSession(engine) as db:
                db.add_all(seed)
                for merchant, purpose, columns in steps:
                    await helpers.add_transfer_rule(db, merchant, purpose, **columns)
                await db.commit()
                return [tuple(row) for row in await db.execute(text(RESOLVED))]
        finally:
            await engine.dispose()

    async def execute(sql):
        engine = create_async_engine(scratch_url)
        try:
            async with engine.begin() as connection:
                result = await connection.execute(text(sql))
                return result.all() if result.returns_rows else None
        finally:
            await engine.dispose()

    helpers._alembic(scratch_url, "upgrade", AFTER)
    before = asyncio.run(
        run(
            ("overdraft", "internal_move", {}),
            seed=[
                helpers._tx("overdraft", -100, helpers.JAN, id=1, type="이체"),
                helpers._tx("overdraft", 200, helpers.JAN, id=2, type="이체"),
                helpers._tx("overdraft", 0, helpers.JAN, id=3, type="이체"),
                helpers._tx("other", -100, helpers.JAN, id=4, type="이체"),
            ],
        )
    )
    assert [row[1] for row in before] == ["internal_move"] * 3 + ["undecided"]

    helpers._alembic(scratch_url, "upgrade", DIRECTION)
    assert asyncio.run(run()) == before
    assert asyncio.run(
        execute("SELECT DISTINCT direction FROM transfer_purpose_rules")
    ) == [("any",)]

    directed = asyncio.run(run(("overdraft", "loan_principal", {"direction": "sent"})))
    assert [row[1] for row in directed] == [
        "loan_principal",
        "internal_move",
        "internal_move",
        "undecided",
    ]
    with pytest.raises(subprocess.CalledProcessError) as error:
        helpers._alembic(scratch_url, "downgrade", AFTER)
    assert b"Change one-direction transfer rules" in error.value.stderr
    assert asyncio.run(run()) == directed

    asyncio.run(execute("DELETE FROM transfer_purpose_rules WHERE direction <> 'any'"))
    helpers._alembic(scratch_url, "downgrade", AFTER)
    assert asyncio.run(run()) == before
    helpers._alembic(scratch_url, "upgrade", DIRECTION)
    assert asyncio.run(run()) == before
