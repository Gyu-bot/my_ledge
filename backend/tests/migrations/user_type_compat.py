"""Let the current ORM write to revisions older than 0055 (T101 ``type_user``).

The column is only there between Alembic commands: it is taken away before each
one, so every migration still runs on the real old schema, and put back after.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

REAL_COLUMN_VIEW = """
SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'vw_transactions_effective'
      AND column_name = 'type_user'
)
"""


async def set_type_user_column(
    url: str, *, present: bool, schema: str = "public"
) -> None:
    engine = create_async_engine(
        url, connect_args={"server_settings": {"search_path": schema}}
    )
    try:
        async with engine.begin() as connection:
            if (await connection.execute(text(REAL_COLUMN_VIEW))).scalar_one():
                return  # 0055 or later owns the column.
            change = (
                "ADD COLUMN IF NOT EXISTS type_user VARCHAR(10)"
                if present
                else "DROP COLUMN IF EXISTS type_user"
            )
            await connection.execute(
                text(f"ALTER TABLE IF EXISTS transactions {change}")
            )
    finally:
        await engine.dispose()
