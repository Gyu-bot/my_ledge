"""The resolved category donor is observable without changing membership."""

from adjustability_inheritance_ledger import (
    DONOR_ID,
    EXPECTED,
    EXPLICIT_DONOR_ID,
    MERCHANT_ID,
    seed,
)
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.metric_views import TRANSACTION_NATURE_VIEW


async def test_sql_precedence_and_scope(db_session: AsyncSession) -> None:
    ids = await seed(db_session)
    nature = TRANSACTION_NATURE_VIEW
    actual = {
        row[0]: tuple(row[1:])
        for row in await db_session.execute(
            select(
                nature.c.transaction_id,
                nature.c.recurring_commitment_id,
                nature.c.commitment_match,
                nature.c.adjustability,
                nature.c.adjustability_source,
            )
        )
    }
    assert actual == {ids[key]: fields for key, fields in EXPECTED.items()}


async def test_transaction_explanation_and_membership_keep_donor_separate(
    db_session: AsyncSession, async_client: AsyncClient, api_headers: dict[str, str]
) -> None:
    ids = await seed(db_session)

    async def get(path: str) -> dict:
        response = await async_client.get(f"/api/v1{path}", headers=api_headers)
        assert response.status_code == 200, response.text
        return response.json()

    for key, donor_id, fallback in (
        ("start", DONOR_ID, "protected"),
        ("explicit", EXPLICIT_DONOR_ID, "adjustable"),
        ("override", DONOR_ID, "protected"),
        ("own", None, None),
        ("no_donor", None, None),
        ("excluded", None, None),
        ("category_member", None, None),
        ("ad_hoc", None, None),
    ):
        data = await get(f"/nature/transactions/{ids[key]}")
        member_id, match, value, source = EXPECTED[key]
        assert (data["adjustability"], data["adjustability_source"]) == (value, source)
        assert data["outside_period"] is (key == "explicit")
        assert data["levels"]["category_commitment"] == fallback
        donor = data["inherited_category_commitment"]
        if donor_id is None:
            assert donor is None
        else:
            assert donor["id"] == donor_id
            assert donor["match_scope"] == "category"
            assert data["levels"]["commitment"] is None
        if member_id is None:
            assert data["commitment"] is None
        else:
            assert (data["commitment"]["id"], data["commitment"]["match"]) == (
                member_id,
                match,
            )

    tx = await get(f"/transactions/{ids['explicit']}")
    assert tx["payment_form_source"] == "transaction"
    assert tx["adjustability_source"] == "category_commitment"
    members = await get(f"/nature/recurring-commitments/{MERCHANT_ID}/members")
    member = next(
        row for row in members["members"] if row["transaction_id"] == ids["explicit"]
    )
    assert member["outside_period"] is True
    assert member["adjustability"] == "adjustable"
    assert member["adjustability_source"] == "category_commitment"


async def test_agent_and_metrics_surfaces_report_inherited_sources(
    db_session: AsyncSession, async_client: AsyncClient, api_headers: dict[str, str]
) -> None:
    await seed(db_session)

    async def get(path: str) -> dict:
        response = await async_client.get(f"/api/v1{path}", headers=api_headers)
        assert response.status_code == 200, response.text
        return response.json()

    for prefix in ("/metrics", "/read"):
        flow_payload = await get(f"{prefix}/monthly-flow")
        (flow,) = flow_payload.get("data", flow_payload)["items"]
        assert flow["adjustability_source_totals"] == {
            "category_commitment": 51,
            "category_default": 51,
            "commitment": 17,
            "none": 17,
            "transaction": 17,
        }
        assert (
            sum(flow["adjustability_source_totals"].values()) == flow["total_outflow"]
        )
        assert flow["protected_spend"] == 34
        assert flow["adjustability_undecided_total"] == 17
        cube_payload = await get(
            f"{prefix}/spend-cube?group_by=adjustability,adjustability_source"
            "&adjustability_source=category_commitment"
        )
        cube = cube_payload.get("data", cube_payload)
        assert cube["total_amount"] == 51
        assert [
            (row["adjustability"], row["adjustability_source"], row["amount"])
            for row in cube["rows"]
        ] == [
            ("protected", "category_commitment", 34),
            ("adjustable", "category_commitment", 17),
        ]

    for view, field in (("detail", "items"), ("summary", "item_summaries")):
        read = await get(f"/read/commitments?view={view}")
        item = next(
            row
            for row in read["data"][field]
            if row["commitment_key"] == f"recurring:{MERCHANT_ID}"
        )
        assert item["adjustability"] == "undecided"  # recorded bundle attribute
        assert item["category_commitment_member_counts"] == {
            "protected": 3,
            "adjustable": 1,
        }
        assert (
            read["labels"]["adjustability_source.category_commitment"]
            == "카테고리 묶음에서 상속"
        )
        if view == "detail":
            assert "카테고리 묶음 상속" in item["adjustability_basis"]
    index = await get("/read/index")
    spend_entry = next(row for row in index["entries"] if row["key"] == "spend_cube")
    assert "adjustability_source" in spend_entry["parameters"]
    schema = await get("/schema")
    nature = next(
        row for row in schema["views"] if row["name"] == "vw_transaction_nature"
    )
    assert "category_commitment" in nature["description"]
