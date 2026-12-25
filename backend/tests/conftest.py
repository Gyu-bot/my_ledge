from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import date
import sys
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.core.database import get_db_session
from app.core.security import require_login
from app.main import app
from app.models import Base
from app.models.transaction import Transaction
from app.services.metric_views import metric_view_ddl
from legacy_nature_seed import write_through_legacy_classification
from app.services.net_worth_views import net_worth_view_ddl
from app.services.upload_service import import_transactions_from_workbook


def _workbook_path(filename: str) -> Path:
    current = Path(__file__).resolve()
    current_sample = "2025-05-21~2026-05-21.xlsx"
    aliases = {
        "finance_sample.xlsx": [
            "finance_sample.xlsx",
            "fs_260311.xlsx",
            current_sample,
        ],
        "sample_260324.xlsx": ["sample_260324.xlsx", "fs_260324.xlsx", current_sample],
        "sample_260326.xlsx": ["sample_260326.xlsx", "fs_260326.xlsx", current_sample],
        "sample_260407.xlsx": ["sample_260407.xlsx", "fs_260407.xlsx", current_sample],
    }
    names = aliases.get(filename, [filename])
    candidates: list[Path] = []
    for name in names:
        candidates.extend(
            [
                current.parents[2] / "tmp" / name,
                current.parents[4] / "tmp" / name,
            ]
        )
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(f"{filename} fixture not found")


@pytest.fixture
def sample_workbook_bytes() -> bytes:
    try:
        return _workbook_path("finance_sample.xlsx").read_bytes()
    except FileNotFoundError as exc:
        pytest.skip(str(exc))


@pytest.fixture
def rolling_window_workbook_bytes() -> bytes:
    try:
        return _workbook_path("sample_260324.xlsx").read_bytes()
    except FileNotFoundError as exc:
        pytest.skip(str(exc))


@pytest.fixture
def rolling_window_workbook_v2_bytes() -> bytes:
    try:
        return _workbook_path("sample_260326.xlsx").read_bytes()
    except FileNotFoundError as exc:
        pytest.skip(str(exc))


@pytest.fixture
def latest_workbook_bytes() -> bytes:
    try:
        return _workbook_path("sample_260407.xlsx").read_bytes()
    except FileNotFoundError as exc:
        pytest.skip(str(exc))


@pytest.fixture(autouse=True)
def clear_settings_cache() -> AsyncIterator[None]:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def api_headers() -> dict[str, str]:
    return {"X-API-Key": "test-api-key"}


@pytest.fixture
async def async_client(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[AsyncClient]:
    monkeypatch.setenv("API_KEY", "test-api-key")
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+asyncpg://user:pass@localhost:5432/my_ledge",
    )
    get_settings.cache_clear()

    async def override_db_session() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = override_db_session
    # Most read tests predate the router-level login guard (T063) and are about
    # values, not auth. tests/api/test_auth_api.py covers the guard itself.
    app.dependency_overrides[require_login] = lambda: None
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport,
        base_url="http://testserver",
    ) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.fixture
async def db_session(tmp_path: Path) -> AsyncIterator[AsyncSession]:
    db_path = tmp_path / "test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_path}")

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
        # Same view definitions the PostgreSQL migration freezes, compiled for
        # SQLite so services can read the metric views by name in tests.
        for statement in metric_view_ddl(connection.dialect):
            await connection.exec_driver_sql(statement)
        for statement in net_worth_view_ddl(connection.dialect):
            await connection.exec_driver_sql(statement)

    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        yield session

    await engine.dispose()


@pytest.fixture
def sync_legacy_classification(
    db_session: AsyncSession,
) -> Callable[[], Awaitable[None]]:
    """Reflect old classification columns of rows inserted directly into the
    T056 axes using a test-only historical seed adapter. Production no longer
    accepts or mirrors legacy classification inputs.

    Readers decide from ``vw_transaction_nature``; a test that sets
    ``cost_kind``/necessity/``recurring_payment_kind`` on ORM rows calls this
    after the rows (and their loan/installment links) are committed.
    """

    async def sync() -> None:
        ids = (await db_session.scalars(select(Transaction.id))).all()
        await write_through_legacy_classification(db_session, ids)
        await db_session.commit()

    return sync


@pytest.fixture
async def seeded_finance_data(
    db_session: AsyncSession,
    sample_workbook_bytes: bytes,
) -> None:
    await import_transactions_from_workbook(
        db_session=db_session,
        file_bytes=sample_workbook_bytes,
        filename="finance_sample.xlsx",
        snapshot_date=date(2026, 3, 24),
    )
