"""Round-trip the 0048 review table without changing existing nature views."""

import asyncio

from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine

import test_nature_axes_migration_postgresql as helpers

scratch_url = helpers.scratch_url
BEFORE = "20261208_0047"
AFTER = "20261208_0048"
TABLE = "recurring_candidate_reviews"


def test_t069_rename_review_round_trip(scratch_url: str) -> None:
    helpers._alembic(scratch_url, "upgrade", BEFORE)

    async def inspect_revision(*, exists, seed=False, exercise=False):
        engine = create_async_engine(scratch_url)
        try:
            async with engine.begin() as conn:
                if seed:
                    await conn.execute(
                        text("""
                        INSERT INTO recurring_commitments
                            (id, match_scope, merchant, category_major, origin)
                        VALUES (1, 'merchant', 'synthetic-old', 'synthetic-category', 'user'),
                               (2, 'merchant', 'synthetic-unrelated', 'synthetic-category', 'user')
                    """)
                    )

                def check_schema(sync_conn):
                    schema = inspect(sync_conn)
                    assert schema.has_table(TABLE) is exists
                    if not exists:
                        return
                    assert schema.get_pk_constraint(TABLE)["constrained_columns"] == [
                        "candidate_key"
                    ]
                    [index] = schema.get_indexes(TABLE)
                    assert index["column_names"] == ["commitment_id"]
                    [fk] = schema.get_foreign_keys(TABLE)
                    assert fk["referred_table"] == "recurring_commitments"
                    assert fk["options"]["ondelete"] == "CASCADE"
                    columns = {item["name"]: item for item in schema.get_columns(TABLE)}
                    assert columns["candidate_key"]["type"].length == 64
                    assert columns["review_status"]["type"].length == 20
                    assert not any(item["nullable"] for item in columns.values())
                    assert all(
                        columns[field]["type"].timezone and columns[field]["default"]
                        for field in ("created_at", "updated_at")
                    )

                await conn.run_sync(check_schema)
                if exists:
                    assert await conn.scalar(text(f"SELECT count(*) FROM {TABLE}")) == 0
                if exercise:
                    await conn.execute(
                        text(f"""
                            INSERT INTO {TABLE} (candidate_key, commitment_id, review_status)
                            VALUES (:key, 1, 'dismissed')
                        """),
                        {"key": "a" * 64},
                    )
                    assert await conn.scalar(text(f"SELECT count(*) FROM {TABLE}")) == 1
                    await conn.execute(
                        text("DELETE FROM recurring_commitments WHERE id=1")
                    )
                    assert await conn.scalar(text(f"SELECT count(*) FROM {TABLE}")) == 0
                    await conn.execute(
                        text(f"""
                        INSERT INTO {TABLE} (candidate_key, commitment_id, review_status)
                        VALUES (repeat('b', 64), 2, 'dismissed')
                    """)
                    )
                assert (
                    await conn.scalar(
                        text("SELECT merchant FROM recurring_commitments WHERE id=2")
                    )
                    == "synthetic-unrelated"
                )
                return await conn.scalar(
                    text("SELECT pg_get_viewdef('vw_transaction_nature'::regclass)")
                )
        finally:
            await engine.dispose()

    view = asyncio.run(inspect_revision(exists=False, seed=True))
    helpers._alembic(scratch_url, "upgrade", AFTER)
    assert asyncio.run(inspect_revision(exists=True, exercise=True)) == view
    helpers._alembic(scratch_url, "downgrade", BEFORE)
    assert asyncio.run(inspect_revision(exists=False)) == view
    helpers._alembic(scratch_url, "upgrade", AFTER)
    assert asyncio.run(inspect_revision(exists=True)) == view
