"""And8 parsers against saved pages. Expected output lives next to each page as .json;
the Threefold, Round-by-Round, Traditional and round robin pages were also checked cell for cell
against the original hand-collected dataset."""
import json
from pathlib import Path

import pytest

from sources import and8

FIX = Path(__file__).parent / "fixtures" / "and8"
BATTLES = ["threefold", "roundbyround", "singleslider", "traditional", "roundrobin_page"]


def parsed(name):
    battle = and8.parse_battle((FIX / f"{name}.html").read_text(encoding="utf-8"))
    return and8.settle_system([battle])[0]


@pytest.mark.parametrize("name", BATTLES)
def test_battle(name):
    assert parsed(name) == json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))


def test_listing():
    events = and8.parse_listing((FIX / "listing_2019.html").read_text(encoding="utf-8"))
    assert len(events) == 35
    assert all(e["id"].isdigit() and len(e["date"]) == 10 for e in events)
    assert any(c["stages"] for e in events for c in e["categories"])


def test_classify():
    assert and8.classify("1vs1 Breaking OPEN B-Boy") == "solo_breaking"
    assert and8.classify("2vs2 Breaking Adults") == "skip"
    assert and8.classify("1vs1 Hip Hop") == "skip"
    assert and8.classify("1vs1 Kids") == "unsure"


def test_no_battle():
    assert and8.parse_battle("<div id='ok'>click on a battle</div>") is None


if __name__ == "__main__":      # regenerate expected output after a deliberate parser change
    for name in BATTLES:
        (FIX / f"{name}.json").write_text(json.dumps(parsed(name), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


class Clicks:
    """A fake fetcher for one Final bracket: the first click is a battle, the second fails, the rest are empty."""
    def __init__(self, broken):
        self.broken, self.battle = broken, (FIX / "threefold.html").read_text(encoding="utf-8")

    def get(self, url):
        if "data=1" not in url:
            return "<html>stage</html>"
        if self.broken == "all":
            raise RuntimeError("failed after 3 tries (HTTP 500): GET " + url)
        if "x=980&y=400" in url:
            return self.battle
        if self.broken == "one" and "x=615&y=280" in url:
            raise RuntimeError("failed after 3 tries (HTTP 500): GET " + url)
        return ""


def test_broken_click_skips_one_battle():
    found, problems = and8.scrape_stage(Clicks("one"), "https://x/en/stats/reports/1/2/r/", "Final KnockOut")
    assert len(found) == 1
    assert len(problems) == 1 and "could not be loaded" in problems[0] and "x=615&y=280" in problems[0]


def test_nothing_loaded_still_fails():
    with pytest.raises(RuntimeError):
        and8.scrape_stage(Clicks("all"), "https://x/en/stats/reports/1/2/r/", "Final KnockOut")


def test_failed_and_empty_clicks_are_flagged_not_fatal():
    class EmptyAndBroken(Clicks):
        def get(self, url):
            if "x=980&y=400" in url:
                raise RuntimeError("failed after 3 tries (HTTP 500): GET " + url)
            return "<html>stage</html>" if "data=1" not in url else ""
    found, problems = and8.scrape_stage(EmptyAndBroken("one"), "https://x/en/stats/reports/1/2/r/", "Final KnockOut")
    assert found == [] and any("could not be loaded" in p for p in problems)


def test_multi_day_event_is_one_event():
    day = lambda d, cat, url: {"id": "5378", "name": "Dubai Open Breaking 2026", "date": d, "url": "u",
                               "categories": [{"name": cat, "id": "1", "stages": [{"label": "Top 8", "url": url}]}]}
    out = and8.merge_days([day("2026-12-20", "1vs1 Men", "a"), day("2026-12-19", "1vs1 Men", "b"),
                           day("2026-12-18", "1vs1 Junior", "c")])
    assert len(out) == 1
    assert out[0]["date"] == "2026-12-18"
    assert [len(c["stages"]) for c in out[0]["categories"]] == [2, 1]
