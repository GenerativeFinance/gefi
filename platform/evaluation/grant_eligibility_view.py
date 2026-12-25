"""Record the grant eligibility reference replay for the funding page (#1569). Invented notices and profiles only.

Runs the unchanged `assess_eligibility` and `discover_notices` from `grant_eligibility_reference.py` on the notice
catalog that `grant_notice_view.py` builds, with fixture profiles named in the plan, and keeps each exact input with
the assessment it gives. Regenerate from `platform/`:
  python evaluation/grant_eligibility_view.py --output apps/web/src/lib/m8/grant-eligibility-observed.json
"""
import copy
from datetime import timedelta
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/grant-eligibility-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/grant-eligibility-observed.json"
sys.path.insert(0, str(PLATFORM / "evaluation"))

from grant_eligibility_reference import NoticeRef, Profile, assess_eligibility, discover_notices  # noqa: E402
from grant_notice_view import PLAN as NOTICE_PLAN, blob, encode, pinned, replay  # noqa: E402

PROFILE_KEYS = {"projectId": "project_id", "revision": "revision", "geography": "geography",
                "applicantType": "applicant_type", "currency": "currency", "minorDigits": "minor_digits",
                "budgetMinor": "budget_minor", "matchingMinor": "matching_minor"}


def catalogs(notice_plan):
    """The catalog and assessment time after each named step of the notice replay."""
    return {step["id"]: (catalog, step["asOf"]) for step, _, _, catalog in replay(notice_plan)}


def profile_of(values):
    if set(values) != set(PROFILE_KEYS):
        raise ValueError("A fixture profile must name exactly the reference's profile fields.")
    return Profile(**{PROFILE_KEYS[key]: value for key, value in values.items()})


def assessment_record(found):
    return {
        "notice": {"source": found.notice.source, "noticeId": found.notice.notice_id, "revision": found.notice.revision},
        "projectId": found.project_id, "profileRevision": found.profile_revision,
        "sourceState": found.source_state, "outcome": found.outcome,
        "conditions": [{"noticeField": row.notice_field, "profileFields": list(row.profile_fields),
                        "outcome": row.outcome, "reason": row.reason} for row in found.conditions],
    }


def discovery_record(catalog, as_of, age):
    return [{"source": notice.source, "noticeId": notice.notice_id, "revision": notice.revision, "sponsor": notice.sponsor,
             "closesText": notice.closes.text, "closesInstantUtc":
                 None if notice.closes.instant is None else notice.closes.instant.strftime("%Y-%m-%dT%H:%M:%SZ"),
             "state": state} for notice, state in discover_notices(catalog, as_of, maximum_age=age)]


def build(notice_plan=None):
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    notice_raw = NOTICE_PLAN.read_bytes()
    if sha256(notice_raw).hexdigest() != plan["noticePlan"]["sha256"]:
        raise ValueError("The notice plan changed. Update noticePlan.sha256 in the eligibility plan together.")
    notice_plan = notice_plan or json.loads(notice_raw)
    age = timedelta(seconds=notice_plan["settings"]["maximumAgeSeconds"])
    after = catalogs(notice_plan)
    cases = []
    for case in plan["cases"]:
        catalog, as_of = after[case["atStep"]]
        values = copy.deepcopy(plan["profiles"][case["profile"]])
        for key, value in case["changes"]:
            if key not in values:
                raise ValueError(f"Unknown profile field {key}")
            values[key] = value
        ref = NoticeRef(case["notice"]["source"], case["notice"]["noticeId"], case["notice"]["revision"])
        given = {"atStep": case["atStep"], "asOf": as_of, "maximumAgeSeconds": notice_plan["settings"]["maximumAgeSeconds"],
                 "notice": {"source": ref.source, "noticeId": ref.notice_id, "revision": ref.revision}, "profile": values}
        found = assess_eligibility(catalog, ref, profile_of(values), as_of, maximum_age=age)
        cases.append({"id": case["id"], "label": case["label"], "input": blob(given), "outcome": blob(assessment_record(found))})
    discovery = []
    for item in plan["discovery"]:
        catalog, as_of = after[item["atStep"]]
        discovery.append({"id": item["id"], "label": item["label"],
                          "input": blob({"atStep": item["atStep"], "asOf": as_of,
                                         "maximumAgeSeconds": notice_plan["settings"]["maximumAgeSeconds"]}),
                          "outcome": blob(discovery_record(catalog, as_of, age))})
    return {
        "schema": "gefi.grant-eligibility-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        "noticePlan": {"path": str(NOTICE_PLAN.relative_to(PLATFORM)), "sha256": plan["noticePlan"]["sha256"]},
        "settings": notice_plan["settings"], "cases": cases, "discovery": discovery,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
