"""Write the data files the static site reads (site/data/).

    uv run python -m pipeline.build_site
"""
from __future__ import annotations

import json
import re
import shutil
from datetime import datetime, timedelta, timezone

from . import analytics, explore, state, store

OUT = store.ROOT / "site" / "data"


def last_run_added(activity: list) -> dict:
    """Events and battles the most recent run added, summed over its per-source log entries."""
    checks = [a for a in activity if a["kind"] == "check"]
    if not checks:
        return {"events": 0, "battles": 0}
    newest = checks[0]
    if newest.get("run"):
        mine = [a for a in checks if a.get("run") == newest["run"]]
    else:       # entries written before runs were numbered: group by time
        t0 = datetime.fromisoformat(newest["time"].replace("Z", "+00:00"))
        mine = [a for a in checks
                if t0 - datetime.fromisoformat(a["time"].replace("Z", "+00:00")) < timedelta(hours=2, minutes=30)
                and not a.get("run")]
    events = 0
    for a in mine:
        m = re.search(r"from (\d+) events", a["text"])
        events += a["events"] if "events" in a else int(m.group(1)) if m else 0
    return {"events": events, "battles": sum(a.get("battles", 0) for a in mine)}


# Things worth a look in the data itself: code -> (what is missing, how it gets fixed)
QUALITY = {
    "i": ("System uncertain",
          "Only votes were visible, so the system cannot be read from the page.",
          "Held out of the dataset until someone confirms the system."),
    "g": ("Judge score missing",
          "A judge has no score in a round that was fought.",
          "Collect it again, or confirm the source never published one."),
    "j": ("No judges",
          "Recorded without any judge names.",
          "Check the source page."),
    "w": ("No winner",
          "The winner field is empty.",
          "Check the source page."),
    "n": ("Breaker name blank",
          "The red or blue side has no name.",
          "Check the source page."),
}
UNCERTAIN = "Uncertain"     # the System value shown for battles whose system is not confirmed
SYSCOL = 9
QCOL = 14                  # position of the quality codes in a site row
NEEDS_REVIEW = "gjwni"      # counted in the Null total; the rest are for information


def quality_codes(b: dict, ev: dict) -> str:
    c, codes = b["cells"], ""
    rounds = c.get("battle rounds", "")
    if rounds.isdigit() and any(f"r{r}j{j}over" not in c
                                for r in range(1, int(rounds) + 1) for j in range(1, len(b["judges"]) + 1)):
        codes += "g"
    if not b["judges"]:
        codes += "j"
    if not b["winner"]:
        codes += "w"
    if not b["red"].strip() or not b["blue"].strip():
        codes += "n"
    if store.system_uncertain({**b, "source": ev["source"]}):
        codes += "i"
    return codes


def event_errors() -> dict:
    """(source, event name) -> the last technical error, for log entries from before they carried their own."""
    out = {}
    for path in (store.DATA / "sources").glob("*.json"):
        for e in json.loads(path.read_text(encoding="utf-8")).values():
            if e.get("error"):
                out[path.stem, e["name"]] = e["error"]
    return out


def add_error(run: dict, name: str, a: dict, known: dict) -> None:
    """List a failed entry under its run. An event retried in the same run is one line with a count of tries."""
    event = a.get("failed_event") or ""
    error = a.get("error") or known.get((a["source"], event)) or a["text"]
    aside = bool(a.get("set_aside")) or "set aside" in a["text"]
    for e in run["errors"]:
        if event and (e["scraper"], e["event"]) == (name, event):
            e["tries"] += 1
            e["set_aside"] = e["set_aside"] or aside
            return
    run["errors"].append({"scraper": name, "event": event, "tries": 1, "set_aside": aside, "error": error})


def runs(activity: list) -> list:
    """One row per run, newest first, from the per-source log entries. Each run's "errors" has the detail."""
    out, known = [], event_errors()
    for a in activity:
        if a["kind"] != "check":
            continue
        t = datetime.fromisoformat(a["time"].replace("Z", "+00:00"))
        last = out[-1] if out else None
        same = last and (a.get("run") == last["run"] if a.get("run") or last["run"]
                         else last["_t"] - t < timedelta(minutes=20))
        if not same:
            last = {"time": a["time"], "run": a.get("run"), "_t": t, "events": 0, "battles": 0, "ok": True, "note": "",
                    "errors": [], "_down": set(), "_failed": {}, "_notes": [], "_cancelled": {}}
            out.append(last)
        m = re.search(r"from (\d+) events", a["text"])
        last["events"] += a["events"] if "events" in a else int(m.group(1)) if m else 0
        last["battles"] += a.get("battles", 0)
        last["_t"] = t
        name = state.SOURCES.get(a["source"], {}).get("name", a["source"])
        old = re.search(r"(\d+) failed to parse", a["text"])
        failed = a.get("failed") or (int(old.group(1)) if old else 0)
        if a.get("skipped") or a.get("cancelled") or a.get("listing_failed") or "Could not" in a["text"] or failed:
            add_error(last, name, a, known)
        if a.get("skipped"):
            last["_notes"].append(f"{name} did not run: its pre-scrape check failed.")
        elif a.get("cancelled"):
            # counted once per event below, however many times it was tried
            last["_cancelled"].setdefault(name, set()).add(a.get("failed_event") or "")
        elif a.get("listing_failed") or "Could not" in a["text"]:
            last["_down"].add(name)
        elif failed:
            count, event = last["_failed"].get(name, (0, None))
            last["_failed"][name] = (count + failed, event or a.get("failed_event"))
    for r in out:       # one short sentence per scraper that had trouble
        notes = r["_notes"] + [f"Could not reach {name}." for name in sorted(r["_down"])]
        for name, events in r["_cancelled"].items():
            notes.append(f"{name}: {len(events)} event{'' if len(events) == 1 else 's'} could not be scraped.")
        for name, (count, event) in r["_failed"].items():
            which = f": {event}" if event and count == 1 else ""
            notes.append(f"Error scraping {count} {name} event{'' if count == 1 else 's'}{which}.")
        r["ok"], r["note"] = not notes, " ".join(notes)
    return [{k: v for k, v in r.items() if not k.startswith("_")} for r in out[:12]]


def news_state() -> dict | None:
    """When the News tab was last refreshed, and which of its sources failed that time."""
    path = store.DATA / "news.json"
    if not path.exists():
        return None
    news = json.loads(path.read_text(encoding="utf-8"))
    return {"updated": news.get("updated"), "errors": sorted(news.get("errors") or {})}


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    files, places, rows, scored, per_source = [], [], [], [], {}
    for path in store.event_files():
        ev = json.loads(path.read_text(encoding="utf-8"))
        rel = f"{path.parent.name}/{path.name}"
        files.append(rel)
        places.append([ev.get("city"), ev.get("country")])
        dest = OUT / "events" / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(ev, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        for i, b in enumerate(ev["battles"]):
            unsure = store.system_uncertain({**b, "source": ev["source"]})
            if not unsure:
                per_source[ev["source"]] = per_source.get(ev["source"], 0) + 1
                scored.append((len(rows), b))
            # uncertain battles are listed under their own System value, never under the scraper's guess
            rows.append([len(files) - 1, i, ev.get("year"), ev.get("date"), ev["event"], b["stage"],
                         b["red"], b["blue"], b["winner"], UNCERTAIN if unsure else b["system"], len(b["judges"]),
                         ev["source"], b.get("url") or ev.get("url"), ", ".join(b["judges"]),
                         quality_codes(b, ev), analytics.key(b["red"]), analytics.key(b["blue"]), b.get("video") or "",
                         *explore.facts(b)])

    cols = ["file", "idx", "year", "date", "event", "stage", "red", "blue", "winner",
            "system", "judges", "source", "url", "judge_names", "q", "rk", "bk", "video", *explore.COLS]
    (OUT / "battles.json").write_text(
        json.dumps({"cols": cols, "files": files, "places": places, "rows": rows}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    (OUT / "scores").mkdir()
    for system, data in explore.scores(scored).items():
        (OUT / "scores" / f"{system}.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")

    activity = json.loads(state.ACTIVITY.read_text(encoding="utf-8")) if state.ACTIVITY.exists() else []
    review_path = store.DATA / "review.json"
    review = json.loads(review_path.read_text(encoding="utf-8")) if review_path.exists() else []
    (OUT / "review.json").write_text(json.dumps(review, ensure_ascii=False), encoding="utf-8")
    stats = analytics.build(store.confirmed_battles())
    confirmed = [r for r in rows if r[SYSCOL] != UNCERTAIN]
    (OUT / "analytics.json").write_text(json.dumps(stats, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    recent = [r for r in runs(activity) if datetime.fromisoformat(r["time"].replace("Z", "+00:00")) > week_ago]
    years = [r[2] for r in rows if r[2]]
    st = state.load()
    status = {
        "totals": {
            "breakers": len(stats["breakers"]), "judges": len(stats["judges"]), "decisions": stats["decisions"],
            "week_battles": sum(r["battles"] for r in recent), "week_events": sum(r["events"] for r in recent),
            "first_year": min(years, default=None), "last_year": max(years, default=None),
            "newest_date": max((r[3] for r in rows if r[3]), default=None),
        },
        "built": state.now(),
        "battles": len(confirmed),
        "uncertain": len(rows) - len(confirmed),
        "events": len(files),
        "battles_by_source": per_source,
        "last_run": next((a["time"] for a in activity if a["kind"] == "check"), None),
        "sources": st["sources"],
        "review": len(review),
        "quality": [{"code": code, "label": label, "why": why, "fix": fix, "action": code in NEEDS_REVIEW,
                     "count": sum(code in r[QCOL] for r in rows)}
                    for code, (label, why, fix) in QUALITY.items()],
        "need_review": len(review) + sum(any(c in r[QCOL] for c in NEEDS_REVIEW) for r in rows),
        "runs": runs(activity),
        # pace of the scheduled run (check.yml: once a day at 10:17 UTC, 10 events per source)
        "events_per_run": 10,
        "hours_between_runs": 24,
        "run_hour": 10,
        "run_minute": 17,
        "last_run_added": last_run_added(activity),
        "queue": state.queue(),
        "news": news_state(),
    }
    (OUT / "status.json").write_text(json.dumps(status, ensure_ascii=False), encoding="utf-8")


    store.export_tsvs()
    shutil.copytree(store.EXPORT, OUT / "export")
    news = store.DATA / "news.json"         # written by pipeline.news; the site shows an empty tab without it
    if news.exists():
        shutil.copy(news, OUT / "news.json")
    print(f"site data: {len(rows)} battles, {len(files)} events")


if __name__ == "__main__":
    main()
