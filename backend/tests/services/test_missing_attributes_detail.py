import pytest

from app.services.read_surface_service import missing_attributes_detail


@pytest.mark.parametrize(
    ("cycle", "adjustability", "expected"),
    [
        (2, 1, "주기 미기록 2건, 조정 가능성 미정 1건"),
        (0, 1, "조정 가능성 미정 1건"),
        (2, 0, "주기 미기록 2건"),
    ],
)
def test_detail_names_only_what_is_missing(
    cycle: int, adjustability: int, expected: str
) -> None:
    assert (
        missing_attributes_detail(cycle=cycle, adjustability=adjustability) == expected
    )
