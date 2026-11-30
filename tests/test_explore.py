"""The numbers behind the Explore filters and statistics."""
import pytest

from pipeline import explore, store


def battle(rounds, system="RoundByRound", judges=3):
    """rounds: one string per round, a letter per judge: r, b or t."""
    word = {"r": "red", "b": "blue", "t": "tie"}
    cells = {"battle rounds": str(len(rounds))}
    cells.update({f"r{n}j{j}over": word[v] for n, r in enumerate(rounds, 1) for j, v in enumerate(r, 1)})
    return {"system": system, "judges": ["A", "B", "C"][:judges], "stage": "", "cells": cells}


@pytest.mark.parametrize("rounds, early", [
    (["rrb", "rrr", "bbb"], True),                          # the first two of three
    (["rrb", "bbr", "rrr"], False),
    (["rrr", "rrr", "rrr", "bbb", "bbb"], True),            # three of five
    (["rrr", "rrr", "bbb", "rrr", "bbb"], True),            # settled in the fourth
    (["rrr", "bbb", "rrr", "bbb", "rrr"], False),
    (["rrr", "rbt", "rrr"], False),                         # 1-0 with one to go could still be tied
    (["rrr"], False), (["rrr", "rrr"], False),              # two rounds can still be split
])
def test_decided_early(rounds, early):
    assert explore.decided_early(battle(rounds)) is early


def test_early_is_unknown_without_rounds_or_scores():
    assert explore.decided_early({**battle(["rrr"]), "system": "Traditional"}) is None
    missing = battle(["rrr", "rrr", "bbb"])
    missing["cells"] = {k: v for k, v in missing["cells"].items() if not k.startswith("r2")}
    assert explore.decided_early(missing) is None


def test_inputs_are_sets_times_categories():
    cells = {"battle rounds": "1"}
    for j in (1, 2, 3):
        cells.update({f"r1j{j}over": "6", f"r1j{j}phys": "1", f"r1j{j}arti": "2", f"r1j{j}inte": "3"})
    b = {"system": "Threefold", "judges": ["A", "B", "C"], "stage": "Top 8", "cells": cells}
    assert explore.input_sets(b)[0] == [1, 6, 1, 2, 3]
    f = dict(zip(explore.COLS, explore.facts(b)))
    assert (f["sets"], f["inputs"], f["seats"]) == (3, 9, "")
    del cells["r1j3inte"]
    f = dict(zip(explore.COLS, explore.facts(b)))
    assert (f["inputs"], f["seats"]) == (8, [[1, 3], [1, 3], [1, 2]])


@pytest.mark.parametrize("stage, name", [
    ("1vs1 B-Girl Top 8 Knock-Out", "Top 8"), ("1vs1 Top 22 KnockOut", "Top 32"), ("Top16", "Top 16"),
    ("B-Boys Top 16 RoundRobin Group B", "Round robin"), ("1vs1 B-Boys Adult PreQualifier", "Prequalifier"),
    ("1vs1 BGirl Final KnockOut", "Final only"), ("B-Boys Tie Breaker", "Other"),
])
def test_bracket(stage, name):
    assert explore.bracket(stage) == name


def test_every_category_in_the_data_is_known():
    unknown = set()
    for b in store.confirmed_battles():
        for k, v in b["cells"].items():
            m = explore.CELL.match(k)
            if m and v != "" and m[4] not in (*explore.OVERALL, *explore.CATEGORIES.get(b["system"], [])):
                unknown.add((b["system"], m[4]))
    assert not unknown
