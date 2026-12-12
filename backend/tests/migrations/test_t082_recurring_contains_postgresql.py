"""0050 changes only the rule predicate, priority and merchant_match constraint."""

import asyncio
import subprocess

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_nature_axes_migration_postgresql as helpers
from app.models.nature_axes import RecurringCommitment
from app.services.metric_views import TRANSACTION_NATURE_VIEW
from app.services.nature_axes_service import find_rule_commitment_id

scratch_url = helpers.scratch_url
BEFORE = "20261212_0049"
AFTER = "20261212_0050"


def test_literal_contains_round_trip(scratch_url):
    async def exercise(step):
        engine = create_async_engine(scratch_url)
        try:
            async with AsyncSession(engine, expire_on_commit=False) as db:
                if step == "seed":
                    db.add_all(
                        [
                            helpers._tx("x ab%_z", -30, helpers.JAN, id=1),
                            helpers._tx("x ab00z", -30, helpers.JAN, id=2),
                            helpers._tx("card ab%_z", -30, helpers.JAN, id=3),
                            RecurringCommitment(
                                id=1,
                                category_major="cat-a",
                                match_scope="merchant",
                                merchant="card",
                                merchant_match="prefix",
                                origin="user",
                            ),
                        ]
                    )
                elif step == "create":
                    db.add(
                        RecurringCommitment(
                            id=2,
                            category_major="cat-a",
                            match_scope="merchant",
                            merchant="A B%_",
                            merchant_match="contains",
                            origin="user",
                        )
                    )
                elif step == "edit":
                    await db.execute(
                        text(
                            "UPDATE recurring_commitments SET merchant_match = 'exact' WHERE id = 2"
                        )
                    )
                await db.commit()
                view = TRANSACTION_NATURE_VIEW
                members = (
                    await db.scalars(
                        select(view.c.recurring_commitment_id).order_by(
                            view.c.transaction_id
                        )
                    )
                ).all()
                expected = 2 if step in {"create", "guarded"} else None
                assert members == [expected, None, 1]
                assert (
                    await find_rule_commitment_id(
                        db,
                        merchant="x ab%_z",
                        category_major="cat-a",
                        category_minor=None,
                        on_date=helpers.JAN,
                    )
                    == expected
                )
        finally:
            await engine.dispose()

    helpers._alembic(scratch_url, "upgrade", BEFORE)
    asyncio.run(exercise("seed"))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise("create"))
    with pytest.raises(subprocess.CalledProcessError) as error:
        helpers._alembic(scratch_url, "downgrade", BEFORE)
    assert b"Change contains rules" in error.value.stderr
    asyncio.run(exercise("guarded"))
    asyncio.run(exercise("edit"))
    helpers._alembic(scratch_url, "downgrade", BEFORE)
    asyncio.run(exercise("downgraded"))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    asyncio.run(exercise("upgraded"))
