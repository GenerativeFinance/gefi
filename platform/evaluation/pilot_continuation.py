#!/usr/bin/env python3
"""#1516: apply the continuation rules in docs/commercial/continuation-comparison.md to retained pilot records.

    python3 evaluation/pilot_continuation.py RECORDS.json     # print counts; exit 2 if a record is invalid

The output holds counts only: no session, amount, price or partner detail. It says what the written rules suggest and
never records a decision. Participant records stay outside this repository; the tests use synthetic ones.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from statistics import median

SESSIONS = 5
MIN_PAIRS = 4
WORKFLOWS = ("venture_round_pack", "recurring_cash_review")
ARMS = ("status_quo", "pack")
OUTCOMES = ("correct", "incorrect", "abandoned", "not_run")
BLOCKERS = ("security_review", "data_terms", "budget_cycle", "legal_entity", "integration", "other")
OFFERS = ("workspace_allowance", "capped_run_quote")
COSTS = ("onboarding", "data_rights", "compute", "reviewer", "support")
STAGES = ("quoted", "accepted", "paid", "repeated")
FLAGS = ("missedFundingGap", "wrongResultApproved", "disclosedOutsideScope")
OBSERVATION = {"session", "workflow", "arm", "outcome", "minutes", "reviewMinutes", "materialErrors", "reason", *FLAGS}


class RecordError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise RecordError(f"{where}: {text}")


def _whole(value: object, least: int = 0) -> bool:
    return type(value) is int and value >= least


def assignment() -> list[dict]:
    """Fixed before the first session. Workflow order alternates, and the two workflows start with opposite arms.
    Five sessions cannot balance exactly: each order is used three times or twice, and the report says so."""
    plan = []
    for index in range(SESSIONS):
        workflows = WORKFLOWS if index % 2 == 0 else WORKFLOWS[::-1]
        # The first workflow's arm order alternates every two sessions, so it is not tied to the workflow order.
        first = ARMS if index % 4 < 2 else ARMS[::-1]
        plan.append({"session": f"S-{index + 1:03d}", "order": [[workflows[0], *first], [workflows[1], *first[::-1]]]})
    return plan


def validate(records: object) -> dict:
    _need(isinstance(records, dict) and set(records) == {"origin", "approval", "observations", "sessions", "offers"}, "records",
          "must have exactly origin, approval, observations, sessions and offers")
    _need(records["origin"] in ("synthetic", "participant"), "origin", "must be synthetic or participant")
    approval = records["approval"]
    _need(approval is None or (isinstance(approval, dict) and set(approval) == {"date", "planRevision"} and isinstance(approval["date"], str)
          and re.fullmatch(r"\d{4}-\d\d-\d\d", approval["date"]) and isinstance(approval["planRevision"], str)
          and re.fullmatch(r"[0-9a-f]{40}", approval["planRevision"])), "approval", "must be null, or a date and the approved plan's commit")
    _need(records["origin"] == "synthetic" or approval is not None, "approval", "participant records need the owner's approval of the plan")

    names = [row["session"] for row in assignment()]
    seen = set()
    for index, o in enumerate(records["observations"]):
        at = f"observation {index}"
        _need(isinstance(o, dict) and set(o) == OBSERVATION, at, "must have exactly the plan's fields")
        _need(o["session"] in names and o["workflow"] in WORKFLOWS and o["arm"] in ARMS and o["outcome"] in OUTCOMES, at, "unknown session, workflow, arm or outcome")
        _need(all(type(o[f]) is bool for f in FLAGS), at, "each critical flag must be true or false")
        key = (o["session"], o["workflow"], o["arm"])
        _need(key not in seen, at, "this session already has this arm")
        seen.add(key)
        reason = isinstance(o["reason"], str) and bool(o["reason"].strip())
        if o["outcome"] == "not_run":
            _need(reason, at, "an arm that was not run needs a reason")
            _need(o["minutes"] is None and o["reviewMinutes"] is None and o["materialErrors"] is None and not any(o[f] for f in FLAGS), at, "an arm that was not run observed nothing")
            continue
        _need(_whole(o["minutes"], 1) and _whole(o["materialErrors"]), at, "minutes and materialErrors must be whole numbers")
        _need(o["reviewMinutes"] is None or _whole(o["reviewMinutes"], 1), at, "reviewMinutes must be a whole number, or null when nobody reviewed")
        _need(o["outcome"] != "abandoned" or reason, at, "an abandoned arm needs a reason")
        _need(o["outcome"] != "correct" or not (o["materialErrors"] or o["missedFundingGap"] or o["wrongResultApproved"]), at, "a correct decision has no material error")
        _need(not o["wrongResultApproved"] or o["reviewMinutes"] is not None, at, "an approval needs a review")
    _need(len(seen) == SESSIONS * len(WORKFLOWS) * len(ARMS), "observations", "every planned arm needs a row; record a missing one as not_run with its reason")

    _need(isinstance(records["sessions"], list) and [s.get("session") for s in records["sessions"]] == names, "sessions", "one row per planned session, in order")
    for s in records["sessions"]:
        _need(set(s) == {"session", "repeatIntent", "procurementBlockers", "blockersAsked"}, s["session"], "must have exactly the plan's fields")
        _need(s["repeatIntent"] is None or (_whole(s["repeatIntent"], 1) and s["repeatIntent"] <= 5), s["session"], "repeatIntent must be 1 to 5, or null if not given")
        blockers = s["procurementBlockers"]
        _need(isinstance(blockers, list) and all(isinstance(b, str) and b in BLOCKERS for b in blockers) and len(set(blockers)) == len(blockers), s["session"], "unknown or repeated blocker")
        _need(type(s["blockersAsked"]) is bool and (s["blockersAsked"] or not blockers), s["session"], "blockers need blockersAsked")

    _need(isinstance(records["offers"], list) and [o.get("kind") for o in records["offers"]] == list(OFFERS), "offers", "both offers, in order")
    for o in records["offers"]:
        _need(set(o) == {"kind", "costs", *STAGES}, o["kind"], "must have exactly the plan's fields")
        _need(isinstance(o["costs"], dict) and set(o["costs"]) == set(COSTS), o["kind"], "each cost line is separate")
        for name, basis in o["costs"].items():
            _need(basis in ("observed", "estimated", "unknown"), o["kind"], f"{name} must be observed, estimated or unknown; the amount stays in the private store")
        counts = [o[stage] for stage in STAGES]
        _need(all(_whole(c) for c in counts) and counts == sorted(counts, reverse=True), o["kind"], "quoted, accepted, paid and repeated are counts, and none exceeds the one before")
    return records


def workflow(rows: list[dict], sessions: list[dict], offers: list[dict]) -> dict:
    ran = [o for o in rows if o["outcome"] != "not_run"]
    by = {(o["session"], o["arm"]): o for o in rows}
    # A pair needs a correct and reviewed decision in both arms. A fast wrong answer is never a time saving.
    def usable(o: dict) -> bool:
        return o["outcome"] == "correct" and o["reviewMinutes"] is not None

    pairs = [(by[s["session"], "status_quo"], by[s["session"], "pack"]) for s in sessions]
    saved = [q["minutes"] - p["minutes"] for q, p in pairs if usable(q) and usable(p)]
    improved = median(saved) > 0 if saved else None
    # A gap the usual method missed is a finding about that method. A disclosure stops the work in either arm.
    stops = {"missedFundingGap": sum(o["missedFundingGap"] for o in ran if o["arm"] == "pack"),
             "wrongResultApproved": sum(o["wrongResultApproved"] for o in ran if o["arm"] == "pack"),
             "disclosedOutsideScope": sum(o["disclosedOutsideScope"] for o in ran)}
    unresolved = []
    if any(basis == "unknown" for o in offers for basis in o["costs"].values()):
        unresolved.append("cost_basis_unknown")
    if not all(s["blockersAsked"] for s in sessions) or any(s["procurementBlockers"] for s in sessions):
        unresolved.append("procurement_unresolved")
    narrow = ([] if len(saved) >= MIN_PAIRS else ["too_few_pairs"]) + ([] if improved else ["time_not_improved"]) + unresolved
    suggests = "stop" if any(stops.values()) else "narrow" if narrow else "consider_limited_continuation"
    return {
        "arms": {arm: {**{outcome: sum(o["outcome"] == outcome and o["arm"] == arm for o in rows) for outcome in OUTCOMES}, "planned": SESSIONS,
                       "materialErrors": sum(o["materialErrors"] for o in ran if o["arm"] == arm),
                       "missedFundingGap": sum(o["missedFundingGap"] for o in ran if o["arm"] == arm),
                       "reviewed": sum(o["reviewMinutes"] is not None for o in ran if o["arm"] == arm)} for arm in ARMS},
        "pairs": {"usable": len(saved), "planned": SESSIONS, "medianTimeImproved": improved},
        "stopEvents": stops,
        "rulesSuggest": suggests,
        "reasons": [name for name, count in stops.items() if count] if suggests == "stop" else narrow,
    }


def score(records: object) -> dict:
    r = validate(records)
    return {
        "origin": r["origin"],
        "planApproved": r["approval"] is not None,
        "workflows": {name: workflow([o for o in r["observations"] if o["workflow"] == name], r["sessions"], r["offers"]) for name in WORKFLOWS},
        "repeatIntent": {"answered": sum(s["repeatIntent"] is not None for s in r["sessions"]), "fourOrFive": sum((s["repeatIntent"] or 0) >= 4 for s in r["sessions"]), "planned": SESSIONS},
        # Stated intent and quotes are not revenue: only `paid` and `repeated` count money that moved.
        "offers": {o["kind"]: {**{stage: o[stage] for stage in STAGES}, "costLines": {basis: sum(b == basis for b in o["costs"].values()) for basis in ("observed", "estimated", "unknown")}} for o in r["offers"]},
        "decision": None,
        "decisionNote": "The founder records the next workflow and its exclusions on #1516. This tool does not.",
    }


def main(argv: list[str]) -> int:
    if argv == ["--assignment"]:
        print(json.dumps(assignment(), indent=1))
        return 0
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        result = score(json.loads(Path(argv[0]).read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError, AttributeError) as error:
        print(f"Not scored. {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
