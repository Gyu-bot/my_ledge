"""0047 replaces only the nature definition and round-trips on PostgreSQL."""

import asyncio

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from adjustability_inheritance_ledger import EXPECTED, MERCHANT_ID, seed
import test_net_worth_migration_postgresql as helpers
from app.models.installment_completion_review import InstallmentCompletionReview
from app.services.metric_views import (
    FLOW_LINES_VIEW,
    TRANSACTION_NATURE_DEFINITION,
    TRANSACTION_NATURE_VIEW,
)

scratch_url = helpers.scratch_url
BEFORE = "20261125_0046"
AFTER = "20261208_0047"


def test_t069_nature_inheritance_round_trip(scratch_url: str) -> None:
    helpers._alembic(scratch_url, "upgrade", BEFORE)
    before = helpers._catalog(scratch_url)

    async def read(
        *, seed_rows: bool = False, upgraded: bool = False
    ) -> tuple[dict, dict, set, list]:
        engine = create_async_engine(scratch_url)
        make_session = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with make_session() as db:
                if seed_rows:
                    ids.update(await seed(db))
                nature = TRANSACTION_NATURE_VIEW
                rows = (
                    await db.execute(select(nature).order_by(nature.c.transaction_id))
                ).all()
                if upgraded:
                    # The current expression also consults 0049. Keep the empty
                    # adapter inside this session's rollback, outside catalog checks.
                    conn = await db.connection()
                    await conn.run_sync(InstallmentCompletionReview.__table__.create)
                    runtime = TRANSACTION_NATURE_DEFINITION.subquery()
                    assert (
                        rows
                        == (
                            await db.execute(
                                select(runtime).order_by(runtime.c.transaction_id)
                            )
                        ).all()
                    )
                by_id = {row.transaction_id: row for row in rows}
                values = {
                    key: (
                        by_id[id_].recurring_commitment_id,
                        by_id[id_].commitment_match,
                        by_id[id_].adjustability,
                        by_id[id_].adjustability_source,
                    )
                    for key, id_ in ids.items()
                }
                lines = FLOW_LINES_VIEW
                inherited_on_flow_lines = dict(
                    (
                        await db.execute(
                            select(lines.c.transaction_id, lines.c.adjustability).where(
                                lines.c.adjustability_source == "category_commitment"
                            )
                        )
                    ).all()
                )
                queue = set(
                    await db.scalars(
                        text(
                            "SELECT transaction_id FROM vw_unclassified_work_queue WHERE needs_adjustability"
                        )
                    )
                )
                columns = (
                    await db.execute(
                        text(
                            "SELECT column_name, data_type FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'vw_transaction_nature' "
                            "ORDER BY ordinal_position"
                        )
                    )
                ).all()
                return values, inherited_on_flow_lines, queue, columns
        finally:
            await engine.dispose()

    ids: dict[str, int] = {}
    original = asyncio.run(read(seed_rows=True))
    assert original[0]["start"] == (
        MERCHANT_ID,
        "rule",
        "adjustable",
        "category_default",
    )
    assert original[0]["explicit"] == (MERCHANT_ID, "explicit", "undecided", "none")
    assert not original[1]
    assert ids["explicit"] in original[2]

    helpers._alembic(scratch_url, "upgrade", AFTER)
    after = helpers._catalog(scratch_url)
    assert after[1] == before[1]
    assert after[0].keys() == before[0].keys()
    assert {name for name in before[0] if before[0][name] != after[0][name]} == {
        "vw_transaction_nature"
    }
    updated = asyncio.run(read(upgraded=True))
    assert updated[0] == EXPECTED
    assert updated[1] == {
        ids["start"]: "protected",
        ids["end"]: "protected",
        ids["explicit"]: "adjustable",
    }
    assert ids["no_donor"] in updated[2]
    assert updated[2] == original[2] - {ids["explicit"]}
    assert updated[3] == original[3]

    helpers._alembic(scratch_url, "downgrade", BEFORE)
    assert helpers._catalog(scratch_url) == before
    assert asyncio.run(read()) == original

    helpers._alembic(scratch_url, "upgrade", AFTER)
    assert helpers._catalog(scratch_url) == after
    assert asyncio.run(read(upgraded=True)) == updated
