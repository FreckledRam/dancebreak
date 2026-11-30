"""Where each event was held, and which country each breaker competed for.

    uv run python -m pipeline.places            # look up every event not looked up yet

Every event file gets "city" and "country", and every battle "red_country" and "blue_country".
Null means the source does not say: nothing here is guessed, and an event's country is never used as a
breaker's. "place_url" is the page that was read; an event without one has not been looked up (the original
collection has no links until a scraper matches an event), and is tried again once it has a "url".

Breaker countries are the codes WDSF prints after a name ("JPN"). No source publishes judges' countries.
"""
from __future__ import annotations

import json
import re

import httpx

from sources import breakkonnect, wdsf

from . import analytics, http, news, store

FIELDS = ("city", "country", "place_url")
COUNTRIES = {"united states": "USA", "united states of america": "USA", "us": "USA", "united kingdom": "UK",
             "great britain": "UK", "the netherlands": "Netherlands", "czechia": "Czech Republic",
             "korea, republic of": "South Korea", "republic of korea": "South Korea"}


def country_name(text: str | None) -> str | None:
    """One spelling per country, so a filter lists it once."""
    text = (text or "").strip()
    return COUNTRIES.get(text.lower(), text) or None


def split_address(address: str) -> tuple[str | None, str | None]:
    """'325 Riverfront Dr, Lansing, MI 48912, USA' -> ('Lansing, MI', 'USA'). (None, None) if it is not that clear."""
    parts = [p.strip() for p in (address or "").split(",") if p.strip()]
    if len(parts) < 2 or re.search(r"\d", parts[-1]):
        return None, None
    country = country_name(parts[-1])
    if country in ("USA", "Canada"):
        m = re.match(r"([A-Z]{2})\b", parts[-2])
        if not m:
            return None, country
        return (f"{parts[-3]}, {m.group(1)}" if len(parts) > 2 and not re.match(r"\d", parts[-3]) else None), country
    return (None if re.search(r"\d", parts[-2]) else parts[-2]), country


def copy_countries(read: list[dict], kept: list[dict]) -> int:
    """Give stored battles the breaker countries read for the same two people. Returns how many were filled."""
    codes = {}
    for b in read:
        pair = frozenset((analytics.key(b["red"]), analytics.key(b["blue"])))
        for side in ("red", "blue"):
            if b.get(f"{side}_country"):
                codes[pair, analytics.key(b[side])] = b[f"{side}_country"]
    filled = 0
    for b in kept:
        pair = frozenset((analytics.key(b["red"]), analytics.key(b["blue"])))
        for side in ("red", "blue"):
            code = codes.get((pair, analytics.key(b[side])))
            if code and not b.get(f"{side}_country"):
                b[f"{side}_country"] = code
                filled += 1
    return filled


def look_up(fetch, ev: dict) -> dict:
    """{"city", "country", "place_url"} read from the event's own site. Fills breaker countries too, for WDSF."""
    url, event_id = ev["url"], ev["url"].rstrip("/").rsplit("/", 1)[-1]
    if "and8.dance" in url:
        page = f"https://and8.dance/en/e/{event_id}"
        city, _, country = news.read_and8_event(ev["event"], fetch.get(page))["place"].rpartition(", ")
        return {"city": city or None, "country": country_name(country), "place_url": page}
    if "breakkonnect.com" in url:
        data = json.loads(fetch.get(f"{breakkonnect.API}/events/{event_id}"))
        city, country = split_address(data.get("locationAddress"))
        return {"city": city, "country": country, "place_url": url}
    if "worlddancesport.org" in url:
        seen = {"id": event_id.rsplit("-", 1)[-1], "url": url, "date": ev["date"], "name": ev["event"]}
        battles, _ = wdsf.collect(fetch, seen)
        copy_countries(battles, ev["battles"])
        return {"city": seen.get("city"), "country": country_name(seen.get("country")),
                "place_url": seen.get("place_url") or url}
    return {"city": None, "country": None, "place_url": url}


def fill(fetch, ev: dict) -> bool:
    """Bring one event up to date. Returns whether anything changed. Never replaces a value already there."""
    before = json.dumps(ev)
    if ev.get("url") and not ev.get("place_url"):
        try:
            found = look_up(fetch, ev)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code not in (404, 410):
                raise
            found = {"place_url": ev["url"]}        # the site has no page for it, so it cannot say
        for field in FIELDS:
            ev[field] = ev.get(field) or found.get(field)
    ev["country"] = country_name(ev.get("country"))
    ev.setdefault("city", None)
    for b in ev["battles"]:
        b.setdefault("red_country", None)
        b.setdefault("blue_country", None)
    battles = ev.pop("battles")                     # keep the long list last, so the facts are easy to find
    ev["battles"] = battles
    return json.dumps(ev) != before


def main() -> None:
    fetch, changed, failed = http.Fetcher(), 0, 0
    files = store.event_files()
    for path in files:
        ev = json.loads(path.read_text(encoding="utf-8"))
        try:
            dirty = fill(fetch, ev)
        except Exception as exc:                    # left as it was; tried again next run
            failed += 1
            print(f"{path.name}: {type(exc).__name__}: {exc}")
            continue
        if dirty:
            store.write_json(path, ev)
            changed += 1
    print(f"places: {changed} of {len(files)} event files updated, {failed} failed, {fetch.requests} requests")


if __name__ == "__main__":
    main()
