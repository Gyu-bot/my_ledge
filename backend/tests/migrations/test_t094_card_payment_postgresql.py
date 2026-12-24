"""A 0051 round trip preserves 0050 purposes and guards both write paths."""

import asyncio
import subprocess

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.transfer_purpose import TransferPurposeOverride, TransferPurposeRule

scratch_url = helpers.scratch_url
BEFORE = "20261212_0050"
AFTER = "20261224_0051"


def test_card_payment_round_trip(scratch_url):
    async def exercise(step):
        engine = create_async_engine(scratch_url)
        try:
            async with AsyncSession(engine) as db:
                if step == "seed":
                    db.add_all(
                        [
                            helpers._tx("source", -130, helpers.JAN, id=1, type="이체"),
                            helpers._tx(
                                "destination", 30, helpers.JAN, id=2, type="이체"
                            ),
                            TransferPurposeRule(
                                match_scope="merchant",
                                merchant="destination",
                                purpose="savings",
                            ),
                        ]
                    )
                elif step == "rule":
                    db.add(
                        TransferPurposeRule(
                            match_scope="merchant",
                            merchant="source",
                            purpose="card_payment",
                        )
                    )
                elif step == "override":
                    await db.execute(
                        text(
                            "DELETE FROM transfer_purpose_rules WHERE purpose='card_payment'"
                        )
                    )
                    db.add(
                        TransferPurposeOverride(
                            transaction_id=1, purpose="card_payment"
                        )
                    )
                elif step == "clear":
                    await db.execute(
                        text(
                            "DELETE FROM transfer_purpose_overrides WHERE purpose='card_payment'"
                        )
                    )
                await db.commit()
                row = (
                    (await db.execute(text("SELECT * FROM vw_monthly_flow_summary")))
                    .mappings()
                    .one()
                )
                assert row["transfer_net"] == -100
                assert row["transfer_savings_net"] == 30
                if step in {"seed", "downgraded"}:
                    assert "transfer_card_payment_net" not in row
                else:
                    assert row["transfer_card_payment_net"] == (
                        -130 if step in {"rule", "override", "guarded"} else 0
                    )
                assert row["transfer_net"] == row["transfer_savings_net"] + row[
                    "transfer_undecided_net"
                ] + row.get("transfer_card_payment_net", 0)
        finally:
            await engine.dispose()

    helpers._alembic(scratch_url, "upgrade", BEFORE)
    asyncio.run(exercise("seed"))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise("upgraded"))
    for step in ("rule", "override"):
        asyncio.run(exercise(step))
        with pytest.raises(subprocess.CalledProcessError) as error:
            helpers._alembic(scratch_url, "downgrade", BEFORE)
        assert b"Change card_payment purposes" in error.value.stderr
        asyncio.run(exercise("guarded"))
    asyncio.run(exercise("clear"))
    helpers._alembic(scratch_url, "downgrade", BEFORE)
    asyncio.run(exercise("downgraded"))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise("upgraded"))
