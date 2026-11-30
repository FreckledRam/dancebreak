"""What the Explore and profile pages need to filter battles and work out statistics in the browser.

facts()   a few small numbers per battle, added to its row in battles.json (loaded on every page)
scores()  every judge's scores, one file per judging system (loaded only when those statistics are shown)

How things are counted:
  input set   one judge's decision on one round (a tiebreaker vote is one more)
  input       one category score in an input set. A system without categories (votes, a single slider) has one
              per set. The overall score of a system with categories is their sum, so it is not counted again.
  round       not known for Traditional judging, where judges vote once at the end: null, not 1
"""
from __future__ import annotations

import re
from collections import defaultdict

from . import analytics

CELL = re.compile(r"^(tie)?(?:r(\d+))?j(\d+)([a-z]+)$")
OVERALL = ("over", "vote")
# Break Konnect's "over" is blue points minus red points: worked out from the two inputs, like any overall
CATEGORIES = {
    "Threefold": ["phys", "arti", "inte"],
    "PseudoThreefold": ["tech", "vari", "perf"],
    "Trivium": ["tech", "vari", "perf", "musi", "crea", "pers"],
    "WDSFSystem": ["tech", "voca", "orig", "exec", "musi"],
    "PointsPerRound": ["redp", "blup"],
}


def number(value) -> float | None:
    """A score as a number. A vote is -1 for red, 1 for blue and 0 for a tie, the same signs scores use."""
    if value in ("red", "blue", "tie"):
        return {"red": -1, "blue": 1, "tie": 0}[value]
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return int(n) if n == int(n) else n


def input_sets(b: dict) -> list[list]:
    """[seat, overall, category, ...] for every input set, in round order; a score not recorded is None."""
    sets = defaultdict(dict)
    for k, v in b["cells"].items():
        m = CELL.match(k)
        if m and v != "":
            rnd = 99 if m[1] else int(m[2] or 1)
            sets[rnd, int(m[3])]["over" if m[4] in OVERALL else m[4]] = number(v)
    cats = CATEGORIES.get(b["system"], [])
    out = [[seat, s.get("over"), *(s.get(c) for c in cats)] for (_, seat), s in sorted(sets.items())]
    return [s for s in out if any(v is not None for v in s[1:])]


def round_count(b: dict) -> int | None:
    n = str(b["cells"].get("battle rounds", ""))
    return int(n) if b["system"] != "Traditional" and n.isdigit() else None


def decided_early(b: dict) -> bool | None:
    """Had one side already won more rounds than the other could still reach, before the last round?
    None when it cannot be told: no rounds, or a round with no scores."""
    n = round_count(b)
    if not n:
        return None
    tally = defaultdict(float)
    for rnd, _, side in analytics.votes(b):
        if b["system"] != "PointsPerRound":
            tally[rnd] += {"red": -1, "blue": 1}.get(side, 0)
    if b["system"] == "PointsPerRound":         # a round goes to whoever has more points from the panel
        for k, v in b["cells"].items():
            m = re.match(r"^r(\d+)j\d+over$", k)
            if m and number(v) is not None:
                tally[m[1]] += number(v)
    if any(str(r) not in tally for r in range(1, n + 1)):
        return None
    lead = 0
    for r in range(1, n):
        lead += (tally[str(r)] > 0) - (tally[str(r)] < 0)
        if abs(lead) > n - r:
            return True
    return False


def bracket(stage: str) -> str:
    """The bracket or phase a battle belongs to. This is the size of the whole bracket ('Top 8' holds its
    quarter-finals, semi-finals and final): the sources do not say which round of it a battle was."""
    s = stage.lower()
    if re.search(r"round\s*robin", s):
        return "Round robin"
    if re.search(r"pre-?\s?qualif", s):
        return "Prequalifier"
    m = re.search(r"top\s*(\d+)", s)
    if m:
        size = next((x for x in (4, 8, 16, 32, 64, 128) if int(m[1]) <= x), None)
        return f"Top {size}" if size else "Other"
    return "Final only" if re.search(r"\bfinal\b", s) else "Other"


COLS = ["rounds", "early", "sets", "inputs", "seats", "bracket", "rc", "bc"]


def facts(b: dict) -> list:
    """This battle's values for COLS. seats is blank when every judge gave the same number of inputs, and
    otherwise [sets, inputs] for each seat in turn."""
    sets, per = input_sets(b), defaultdict(lambda: [0, 0])
    for seat, over, *cats in sets:
        per[seat][0] += 1
        per[seat][1] += sum(c is not None for c in cats) if cats else 1
    each = [per[s] for s in range(1, len(b["judges"]) + 1)]
    early = decided_early(b)
    return [round_count(b), None if early is None else int(early), len(sets), sum(p[1] for p in per.values()),
            "" if all(p == each[0] for p in each) else each, bracket(b["stage"]),
            b.get("red_country"), b.get("blue_country")]


def scores(rows: list[tuple[int, dict]]) -> dict[str, dict]:
    """rows: (position in battles.json, battle). Per system: its categories, and [position, input sets laid
    end to end] for each battle, every set being [seat, overall, category, ...]."""
    out = {}
    for n, b in rows:
        system = out.setdefault(b["system"], {"cats": CATEGORIES.get(b["system"], []), "battles": []})
        system["battles"].append([n, [v for s in input_sets(b) for v in s]])
    return out
