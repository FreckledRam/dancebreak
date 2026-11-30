"""Locations and countries: read from the source or left null, never guessed."""
import pytest

from pipeline import places
from sources import wdsf


@pytest.mark.parametrize("address, expected", [
    ("325 Riverfront Dr, Lansing, MI 48912, USA", ("Lansing, MI", "USA")),
    ("Chicago, IL, USA", ("Chicago, IL", "USA")),
    ("Santa Barbara, CA 93106, USA", ("Santa Barbara, CA", "USA")),
    ("300 Borough Dr, Scarborough, ON M1P 4P5, Canada", ("Scarborough, ON", "Canada")),
    ("Houston Hall, 3417 Spruce St, Philadelphia, PA 19104, United States", ("Philadelphia, PA", "USA")),
    ("Incheon, South Korea", ("Incheon", "South Korea")),
    ("12 Rue X, 34000 Montpellier, France", (None, "France")),      # the city is not clear, the country is
    ("", (None, None)),
    ("Somewhere", (None, None)),
])
def test_addresses(address, expected):
    assert places.split_address(address) == expected


def test_wdsf_country_codes():
    assert wdsf.split_country("Ayumi (JPN)") == ("Ayumi", "JPN")
    assert wdsf.split_country("Ayumi") == ("Ayumi", None)


def test_countries_are_copied_by_name_even_when_sides_are_swapped():
    read = [{"red": "Ayumi", "blue": "Stefani", "red_country": "JPN", "blue_country": "UKR"}]
    kept = [{"red": "STEFANI", "blue": "Ayumi"}, {"red": "Ayumi", "blue": "Someone Else"}]
    assert places.copy_countries(read, kept) == 2
    assert kept[0] == {"red": "STEFANI", "blue": "Ayumi", "red_country": "UKR", "blue_country": "JPN"}
    assert "red_country" not in kept[1]         # only the battles that were read


def test_unlinked_event_is_null_and_hand_edits_are_kept():
    ev = {"event": "Old Jam", "battles": [{"red": "A", "blue": "B"}]}
    assert places.fill(None, ev)
    assert ev["city"] is ev["country"] is None and "place_url" not in ev
    assert ev["battles"][0]["red_country"] is None
    assert not places.fill(None, ev)            # nothing left to do, so the file is not rewritten
    ev["country"] = "France"
    places.fill(None, ev)
    assert ev["country"] == "France"
