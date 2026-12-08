"""Publication/availability preparation for the unchanged GF-M68 date profile.

Versioned research input adapter only. Supplied timestamps/IDs are assertions,
not authenticated vendor provenance, data rights or authorized ingestion.
"""
from copy import deepcopy
from datetime import datetime
import re

VERSION = "momentum-pit-availability-1.0.0"
FIELDS = {
    "securities": "id sector listedFrom delistDate",
    "prices": "securityId date close",
    "marketPrices": "date close",
    "corporateActions": "securityId exDate splitRatio sourceId",
    "earnings": "securityId fiscalPeriod announcementDate actualEps sourceId",
    "expectations": "securityId fiscalPeriod snapshotDate consensusEps dispersion sourceId",
    "delistings": "securityId delistDate",
}


def instant(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value):
        raise ValueError("A complete UTC availability timestamp is required")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def prepare(collections, cutoff, engine):
    """Return the existing momentum_screener config and explicit source decisions.

    Does not accept the fixture's expected decisions or outcomes, so neither can
    influence selection. The existing one-day lag and date boundaries still apply.
    """
    as_of = instant(cutoff)
    if not isinstance(collections, dict) or set(collections) != set(FIELDS):
        raise ValueError("Unexpected availability collections")
    ids, known, excluded = set(), {}, []
    count = 0
    for kind, rows in collections.items():
        if not isinstance(rows, list):
            raise ValueError("Availability collection must be a list")
        count += len(rows)
        if count > 4096:
            raise ValueError("Availability record bound exceeded")
        known[kind] = []
        for row in rows:
            fields = {"recordId", "publishedAt", "availableAt", "payload"} | ({"announcedAt"} if kind == "earnings" else set())
            if not isinstance(row, dict) or set(row) != fields:
                raise ValueError("Unexpected availability record fields")
            rid = row["recordId"]
            if not isinstance(rid, str) or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", rid) or rid in ids:
                raise ValueError("Invalid or duplicate availability identity")
            ids.add(rid)
            payload = row["payload"]
            if not isinstance(payload, dict) or set(payload) != set(FIELDS[kind].split()):
                raise ValueError("Unexpected source payload fields")
            if "sourceId" in payload and payload["sourceId"] != rid:
                raise ValueError("Source identity differs from record identity")
            published, available = instant(row["publishedAt"]), instant(row["availableAt"])
            if available < published:
                raise ValueError("Availability precedes publication")
            if kind == "earnings":
                announced = instant(row["announcedAt"])
                if announced > published or announced.date().isoformat() != payload["announcementDate"]:
                    raise ValueError("Announcement chronology mismatch")
            event_day = payload.get("snapshotDate") if kind == "expectations" else payload.get("date")
            if event_day is not None:
                event = datetime.strptime(event_day, "%Y-%m-%d").date()
                if event > published.date():
                    raise ValueError("Source observation dated after publication")
            if published > as_of or available > as_of:
                excluded.append({"recordId": rid, "reason": "unavailable_at_cutoff"})
            else:
                known[kind].append(row)
    selected, included = {}, set()

    def latest(kind, key):
        chosen = {}
        for row in sorted(known[kind], key=lambda r: (r["publishedAt"], r["availableAt"], r["recordId"])):
            k = key(row["payload"])
            if k in chosen:
                excluded.append({"recordId": chosen[k]["recordId"], "reason": "superseded_available_revision"})
            chosen[k] = row
        selected[kind] = list(chosen.values())
        included.update(r["recordId"] for r in chosen.values())
        return [deepcopy(r["payload"]) for r in chosen.values()]

    earnings = latest("earnings", lambda r: (r["securityId"], r["fiscalPeriod"], r["announcementDate"]))
    admissible = []
    for row in known["expectations"]:
        p = row["payload"]
        matches = [r for r in selected["earnings"] if (r["payload"]["securityId"], r["payload"]["fiscalPeriod"]) == (p["securityId"], p["fiscalPeriod"])]
        valid = any(p["snapshotDate"] < r["payload"]["announcementDate"] and
                    max(instant(row["publishedAt"]), instant(row["availableAt"])) < instant(r["announcedAt"]) for r in matches)
        if valid:
            admissible.append(row)
        else:
            excluded.append({"recordId": row["recordId"], "reason": "no_available_announcement" if not matches else "not_available_strictly_before_announcement"})
    known["expectations"] = admissible
    expectations = latest("expectations", lambda r: (r["securityId"], r["fiscalPeriod"], r["snapshotDate"]))
    securities = latest("securities", lambda r: r["id"])
    delistings = latest("delistings", lambda r: r["securityId"])
    for sec in securities:
        notice = next((n for n in delistings if n["securityId"] == sec["id"]), None)
        if notice:
            sec["delistDate"] = notice["delistDate"]
    config = {k: engine[k] for k in ("lookbackDays", "skipDays", "priceToleranceDays", "announcementLagDays",
              "maxAnnouncementAgeDays", "surpriseConvention", "topFraction")}
    config.update(asOfDate=as_of.date().isoformat(), securities=securities,
                  prices=latest("prices", lambda r: (r["securityId"], r["date"])),
                  corporateActions=latest("corporateActions", lambda r: r["sourceId"]), earnings=earnings, expectations=expectations,
                  market={"indexId": "synthetic-bear-index", "bearThreshold": engine["marketBearThreshold"],
                          "prices": latest("marketPrices", lambda r: r["date"])}, evaluation=None, requestedAssurance="none")
    return config, {"adapterVersion": VERSION, "cutoff": cutoff, "includedRecordIds": sorted(included),
                    "excluded": sorted(excluded, key=lambda r: r["recordId"]), "profile": "declared_utc_availability_research_only"}
