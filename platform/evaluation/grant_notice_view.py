"""Record the grant notice reference replay for the funding page (#1567). Invented notices only; not an issuer feed.

Runs the unchanged `apply_refresh`, `source_date` and `application_source_state` from `grant_notice_reference.py` on
ordered steps built from the two committed fixtures, and keeps each exact input with the notice history, freshness
answer or refusal it gives. Regenerate from `platform/`:
  python evaluation/grant_notice_view.py --output apps/web/src/lib/m8/grant-notice-observed.json
"""
import copy
from datetime import timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/grant-notice-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/grant-notice-observed.json"
sys.path.insert(0, str(PLATFORM / "evaluation"))

from grant_notice_reference import Catalog, NoticeError, application_source_state, apply_refresh, source_date  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def pinned(file):
    """The code and fixtures that run must be the files named in the plan; otherwise the page would cite other content."""
    if sha256((PLATFORM / file["path"]).read_bytes()).hexdigest() != file["sha256"]:
        raise ValueError(f"{file['path']} changed. Update its sha256 (and sourceRevision) in the plan together.")
    return file


def put(row, path, value):
    """Set one existing key of a fixture row. Anything else is a mistake in the plan."""
    *parents, last = path
    target = row
    for step in parents:
        target = target[step]
    if last not in target:
        raise ValueError(f"Unknown notice field {path}")
    target[last] = value


def instant_text(value):
    """A UTC instant as text, kept apart from the issuer's own wording."""
    return None if value is None else value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def date_record(value):
    return {"text": value.text, "zone": value.zone, "instantUtc": instant_text(value.instant), "uncertainty": value.uncertainty}


def notice_record(notice):
    """Explicit serialiser: every field of the reference's Notice, with tuples as lists and instants as UTC text."""
    listed = lambda values: None if values is None else list(values)  # noqa: E731
    return {
        "source": notice.source, "noticeId": notice.notice_id, "revision": notice.revision,
        "revisedAtUtc": instant_text(notice.revised_at), "canonicalUrl": notice.canonical_url, "sponsor": notice.sponsor,
        "opportunity": notice.opportunity, "instrument": notice.instrument, "status": notice.status,
        "geography": listed(notice.geography), "applicantTypes": listed(notice.applicant_types),
        "matchingBps": notice.matching_bps,
        "award": {"currency": notice.award.currency, "minorDigits": notice.award.minor_digits,
                  "minimumMinor": notice.award.minimum_minor, "maximumMinor": notice.award.maximum_minor},
        "opens": date_record(notice.opens), "closes": date_record(notice.closes),
    }


def fixtures(plan):
    return {file["source"]: json.loads((PLATFORM / pinned({"path": file["path"], "sha256": file["sha256"]})["path"]).read_text())
            for file in plan["fixtures"]}


def refresh_pages(refresh, rows):
    """One page of fixture rows with the plan's changes applied."""
    page = []
    for entry in refresh["rows"]:
        row = copy.deepcopy(rows[refresh["source"]]["notice"])
        for path, value in entry["changes"]:
            put(row, path, copy.deepcopy(value))
        page.append(row)
    return [page]


def replay(plan):
    """Yield (step, exact input, refusal code or None, catalog after the step) in plan order."""
    rows = fixtures(plan)
    catalog = Catalog()
    for step in plan["steps"]:
        given = {"asOf": step["asOf"], "maximumAgeSeconds": plan["settings"]["maximumAgeSeconds"], "refresh": None}
        code = None
        if step.get("refresh"):
            refresh = step["refresh"]
            pages = refresh_pages(refresh, rows)
            given["refresh"] = {"source": refresh["source"], "attemptedAt": refresh["attemptedAt"],
                                "complete": refresh["complete"], "pages": pages}
            try:
                # A refused refresh leaves the catalog exactly as it was.
                catalog = apply_refresh(catalog, refresh["source"], refresh["attemptedAt"], pages, complete=refresh["complete"])
            except NoticeError as error:
                code = str(error)
        yield step, given, code, catalog


def state_of(catalog, plan, as_of):
    age = timedelta(seconds=plan["settings"]["maximumAgeSeconds"])
    notices = []
    for (source, notice_id), history in sorted(catalog.history.items()):
        checked = catalog.checked.get((source, notice_id))
        notices.append({
            "source": source, "noticeId": notice_id,
            "state": application_source_state(catalog, source, notice_id, as_of, maximum_age=age),
            "lastCheckedUtc": instant_text(checked), "revisions": [notice_record(notice) for notice in history],
        })
    refreshes = [{"source": source, "attemptedAtUtc": instant_text(feed.attempted_at),
                  "lastSuccessUtc": instant_text(feed.last_success), "complete": feed.complete}
                 for source, feed in sorted(catalog.refreshes.items())]
    return {"notices": notices, "refreshes": refreshes}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    steps = []
    for step, given, code, catalog in replay(plan):
        outcome = {"status": "refused" if code else "applied" if given["refresh"] else "assessed", "code": code,
                   **state_of(catalog, plan, step["asOf"])}
        steps.append({"id": step["id"], "label": step["label"], "input": blob(given), "outcome": blob(outcome)})
    dates = [{"id": case["id"], "label": case["label"], "input": blob({"text": case["text"], "zone": case["zone"]}),
              "outcome": blob(date_record(source_date(case["text"], case["zone"])))} for case in plan["dates"]]
    return {
        "schema": "gefi.grant-notice-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "fixtures": [{**pinned({"path": file["path"], "sha256": file["sha256"]}), "source": file["source"],
                      "fixture": json.loads((PLATFORM / file["path"]).read_text())["fixture"]} for file in plan["fixtures"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        "settings": plan["settings"], "steps": steps, "dates": dates,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
