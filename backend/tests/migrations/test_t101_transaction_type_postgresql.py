"""0055/0056 on real PostgreSQL: exact round trip, no reader of the source type,
and a planner that knows how many rows have each effective type."""

import asyncio
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import test_net_worth_migration_postgresql as catalogs
import test_nature_axes_migration_postgresql as helpers
from app.core.database import get_db_session
from app.main import app

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services"))
from transaction_type_scenarios import (  # noqa: E402
    HEADERS,
    check_every_read_uses_the_effective_type,
    seed_every_link,
)

scratch_url = helpers.scratch_url
BEFORE = "20261227_0054"
AFTER = "20261227_0055"
STATISTICS = "20261227_0056"
TYPE_VIEWS = {
    "vw_metric_refund_allocations",
    "vw_metric_transactions",
    "vw_transactions_effective",
}
COLUMNS = """
SELECT table_name, column_name, data_type, character_maximum_length
FROM information_schema.columns WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position
"""


def _run(url, function):
    async def go():
        engine = create_async_engine(url)
        try:
            async with AsyncSession(engine, expire_on_commit=False) as db:
                return await function(db)
        finally:
            await engine.dispose()

    return asyncio.run(go())


async def _view_rows(db, *, drop=()) -> dict[str, list[str]]:
    """Every row of every view, as text, without the named columns."""
    names = await db.scalars(
        text("SELECT viewname FROM pg_views WHERE schemaname = 'public' ORDER BY 1")
    )
    removed = "".join(f" - '{column}'" for column in drop)
    return {
        name: list(
            await db.scalars(
                text(f"SELECT (to_jsonb(v){removed})::text FROM {name} v ORDER BY 1")
            )
        )
        for name in list(names)
    }


def test_round_trip_is_exact_and_never_drops_a_corrected_type(scratch_url):
    helpers._alembic(scratch_url, "upgrade", BEFORE)
    changes = _run(scratch_url, seed_every_link)
    # Leave the true old schema behind, without the column the ORM needed.
    asyncio.run(helpers.set_type_user_column(scratch_url, present=False))

    async def snapshot(db):
        columns = [tuple(row) for row in await db.execute(text(COLUMNS))]
        rows = list(
            await db.scalars(
                text(
                    "SELECT (to_jsonb(t) - 'type_user')::text "
                    "FROM transactions t ORDER BY id"
                )
            )
        )
        return columns, rows, await _view_rows(db, drop=("type_original", "type_user"))

    old_catalog = catalogs._catalog(scratch_url)
    old = _run(scratch_url, snapshot)

    helpers.run_alembic(scratch_url, "upgrade", AFTER)
    new_catalog = catalogs._catalog(scratch_url)
    new = _run(scratch_url, snapshot)
    assert new[1:] == old[1:]  # No row and no view value moves.
    assert set(new[0]) - set(old[0]) == {
        ("transactions", "type_user", "character varying", 10),
        ("vw_transactions_effective", "type_original", "character varying", 10),
        ("vw_transactions_effective", "type_user", "character varying", 10),
    }
    assert set(old[0]) <= set(new[0])
    assert new_catalog[0].keys() == old_catalog[0].keys()
    assert {
        name for name, sql in new_catalog[0].items() if sql != old_catalog[0][name]
    } == TYPE_VIEWS

    target, type_ = next(iter(changes.items()))

    async def correct(db, value):
        await db.execute(
            text("UPDATE transactions SET type_user = :value WHERE id = :id"),
            {"value": value, "id": target},
        )
        await db.commit()

    _run(scratch_url, lambda db: correct(db, type_))
    assert _run(scratch_url, snapshot)[2] != old[2]
    with pytest.raises(subprocess.CalledProcessError) as error:
        helpers.run_alembic(scratch_url, "downgrade", BEFORE)
    assert b"Restore corrected transaction types" in error.value.stderr
    assert catalogs._catalog(scratch_url) == new_catalog

    _run(scratch_url, lambda db: correct(db, None))
    helpers.run_alembic(scratch_url, "downgrade", BEFORE)
    assert catalogs._catalog(scratch_url) == old_catalog
    assert _run(scratch_url, snapshot) == old
    helpers.run_alembic(scratch_url, "upgrade", AFTER)
    assert catalogs._catalog(scratch_url) == new_catalog
    assert _run(scratch_url, snapshot) == new


def test_every_view_treats_a_corrected_type_like_a_source_type(scratch_url):
    helpers.run_alembic(scratch_url, "upgrade", "head")

    async def exercise(db):
        changes = await seed_every_link(db)
        before = await _view_rows(db)
        sources = dict(
            (await db.execute(text("SELECT id, type FROM transactions"))).all()
        )
        for id_, type_ in changes.items():
            await db.execute(
                text("UPDATE transactions SET type_user = :t WHERE id = :id"),
                {"t": type_, "id": id_},
            )
        provenance = ("type_original", "type_user")
        corrected = await _view_rows(db, drop=provenance)
        for id_, type_ in changes.items():
            await db.execute(
                text(
                    "UPDATE transactions SET type = :t, type_user = NULL WHERE id = :id"
                ),
                {"t": type_, "id": id_},
            )
        assert corrected == await _view_rows(db, drop=provenance)
        for id_ in changes:
            await db.execute(
                text("UPDATE transactions SET type = :t WHERE id = :id"),
                {"t": sources[id_], "id": id_},
            )
        assert await _view_rows(db) == before

        readers = set(
            await db.scalars(
                text(
                    """
                    SELECT DISTINCT view.relname
                    FROM pg_depend d
                    JOIN pg_rewrite r ON r.oid = d.objid
                    JOIN pg_class view ON view.oid = r.ev_class
                    JOIN pg_attribute a ON a.attrelid = d.refobjid
                        AND a.attnum = d.refobjsubid
                    WHERE d.refobjid = 'transactions'::regclass
                      AND a.attname IN ('type', 'type_user')
                    """
                )
            )
        )
        assert readers == TYPE_VIEWS

    _run(scratch_url, exercise)


def test_every_api_read_uses_the_effective_type(scratch_url):
    helpers.run_alembic(scratch_url, "upgrade", "head")

    async def exercise(db):
        async def override():
            yield db

        app.dependency_overrides[get_db_session] = override
        try:
            async with AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://testserver",
                headers=HEADERS,
            ) as client:
                await check_every_read_uses_the_effective_type(client, db)
                missing = await client.patch(
                    "/api/v1/transactions/999999", json={"type_user": "지출"}
                )
                assert missing.status_code == 404
        finally:
            app.dependency_overrides.pop(get_db_session, None)

    _run(scratch_url, exercise)


def test_planner_knows_how_common_each_effective_type_is(scratch_url):
    """Without 0056 it expects 0.5% of the rows and picks nested loops."""
    helpers.run_alembic(scratch_url, "upgrade", AFTER)

    async def seed(db):
        await db.execute(
            text(
                """
                INSERT INTO transactions
                    (date, time, type, type_user, category_major, description,
                     merchant, amount, currency, source, cost_classification_source,
                     legacy_classification_edited, is_deleted)
                SELECT date '2026-01-01' + n % 300, '10:00',
                       CASE WHEN n % 10 = 0 THEN '이체' ELSE '지출' END,
                       CASE WHEN n % 100 = 0 THEN '지출' END,
                       '식비', 'FIXTURE ' || n, 'FIXTURE ' || n, -1000, 'KRW',
                       'import', 'auto', false, false
                FROM generate_series(1, 2000) n
                """
            )
        )
        await db.execute(text("ANALYZE transactions"))
        await db.commit()

    async def expected_rows(db, source):
        plan = await db.scalar(
            text(f"EXPLAIN (FORMAT JSON) SELECT * FROM {source} = '지출'")
        )
        plan = json.loads(plan) if isinstance(plan, str) else plan
        return plan[0]["Plan"]["Plan Rows"]

    async def estimates(db):
        return [
            await expected_rows(db, source)
            for source in (
                "transactions WHERE coalesce(type_user, type)",
                "vw_metric_transactions WHERE type",
            )
        ]

    _run(scratch_url, seed)
    assert max(_run(scratch_url, estimates)) < 50
    helpers.run_alembic(scratch_url, "upgrade", STATISTICS)
    actual = 1820
    for rows in _run(scratch_url, estimates):
        assert actual * 0.8 < rows < actual * 1.2

    helpers.run_alembic(scratch_url, "downgrade", AFTER)
    assert max(_run(scratch_url, estimates)) < 50


APP = Path(__file__).resolve().parents[2] / "app"
RAW_TYPE = re.compile(
    r"\b(?:Transaction|transaction|tx|stored|existing|transactions\.c)\.type\b"
    r"|\bt\.type\b"
)
# Import identity and workbook parity describe the source, so they read it raw.
SOURCE_READERS = {
    "services/canonical_views.py",
    "services/source_verification.py",
    "services/transaction_source_identity.py",
    "services/transaction_source_lifecycle_service.py",
    "services/transaction_type_service.py",
    "services/transactions_service.py",
    "services/upload_preview_change_builder.py",
    "services/upload_preview_matching.py",
    "tools/nature_axes_migration_report.py",  # Runs on revisions before 0055.
}


def test_no_new_reader_of_the_source_type():
    found = {
        str(path.relative_to(APP))
        for path in APP.rglob("*.py")
        if RAW_TYPE.search(path.read_text())
    }
    assert found == SOURCE_READERS
