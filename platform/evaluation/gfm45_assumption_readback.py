"""Project exact GF-M45 result assumptions and one unexecuted horizon edit."""
from copy import deepcopy
from datetime import date
from hashlib import sha256
import json
from subprocess import check_output

ROOT = "platform/services/quant-engine/tests/reference_studies/"
MAIN = "6625746095e8f4ce96f0085d9c2d002ed41f4d4f"
BASELINE = {
    "revision": MAIN,
    "path": ROOT + "re-development-2026-12-04-observed.json",
    "sha256": "2a3b5454308a276f8045fa85e44e0e4f6b783df8d44a617293bc515404b96dd8",
}
STRESS = {
    "revision": MAIN,
    "path": ROOT + "re-development-phase-stress-2026-12-07-observed.json",
    "sha256": "e85dd18f20068afb1efe49714b8442bc7205ed38f6daa5cc2ca581a19f2c5b51",
}
DATED = {
    "revision": "bcde63060d56c71f3f3ba452bc7e61080e9dde1b",
    "path": "platform/evaluation/results/gfm45-result-readback/dated-readback-v1.json",
    "sha256": "d956071e406b75dd24c7d109cf0df4000f8ccf14221cd61c5adb0d02891d3f58",
}


def receipt(source):
    raw = check_output(["git", "show", f"{source['revision']}:{source['path']}"])
    if sha256(raw).hexdigest() != source["sha256"]:
        raise ValueError("GF-M45 receipt bytes differ from the pinned evidence")
    return json.loads(raw)


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def recorded_assumptions(config, stress=None):
    debt = config["debt"]
    periods = debt["periods"]
    phases = [{"id": phase["id"], "completionDate": phase["completionDate"]} for phase in config["phases"]]
    completion_delay = stress["completionDelayMonths"] if stress else 0
    absorption_delay = stress["absorptionDelayMonths"] if stress else 0
    if stress:
        [phase] = [phase for phase in phases if phase["id"] == stress["phaseId"]]
        original = date.fromisoformat(phase["completionDate"])
        # This worked scenario is fixed to month-start completions.
        if original.day != 1:
            raise ValueError("Unexpected completion boundary in the retained fixture")
        year_delta, month = divmod(original.month - 1 + completion_delay, 12)
        phase["completionDate"] = date(original.year + year_delta, month + 1, 1).isoformat()
    contracts = [
        {"id": contract["id"], "baseMonth": period["startDate"], "phaseId": contract["phaseId"]}
        for period, details in zip(periods, config["months"], strict=True)
        for contract in details["contracts"]
    ]
    sales = {
        "policy": config["salesPolicy"], "baseContracts": contracts,
        "shiftedPhase": stress["phaseId"] if stress else None,
        "completionDelayMonths": completion_delay, "absorptionDelayMonths": absorption_delay,
    }
    funding = {
        "waterfall": debt["waterfall"], "sweepPpm": debt["sweepPpm"],
        "facilities": [{key: loan[key] for key in ("id", "drawPolicy", "arrearsPolicy", "maturityDate")}
                       for loan in debt["facilities"]],
    }
    return {
        "phaseSchedule": phases, "phaseRevision": digest(phases),
        "sales": sales, "salesRevision": digest({"sales": sales, "events": [
            {"contracts": line["contracts"], "receipts": line["receipts"]} for line in config["months"]
        ]}),
        "funding": funding, "fundingRevision": digest(debt),
        "forecastStart": periods[0]["startDate"], "forecastEndExclusive": periods[-1]["endExclusive"],
        "assumptionsRevision": digest({"development": config, "stress": stress}),
    }


def retained(source, identity, title, assumptions, output, financing_end):
    return {
        "id": identity, "title": title, **assumptions,
        "result": {"source": source, "sha256": digest(output), "status": output["computationStatus"],
                   "modelVersion": output["modelVersion"], "financingEndExclusive": financing_end},
    }


def build():
    [base] = [case for case in receipt(BASELINE)["cases"] if case["id"] == "reference-three-home-scheme"]
    stress = receipt(STRESS)
    config = stress["input"]
    [scenario] = [row for row in config["scenarios"] if row["id"] == "downside"]
    [observed] = [row for row in stress["observed"]["scenarios"] if row["id"] == "downside"]
    dated = receipt(DATED)["stress"]["downside"]
    if config["development"] != base["input"]:
        raise ValueError("Downside input no longer binds the same recorded baseline")
    initial = recorded_assumptions(base["input"])
    moved = recorded_assumptions(config["development"], scenario)
    if moved["forecastEndExclusive"] != dated["plannedEndExclusive"]:
        raise ValueError("Downside planning horizon disagrees with retained readback")
    draft = deepcopy(moved)
    draft["forecastEndExclusive"] = "2026-05-01"
    draft["assumptionsRevision"] = digest({"parent": moved["assumptionsRevision"],
                                           "proposedEndExclusive": draft["forecastEndExclusive"]})
    return {
        "datedReadback": DATED,
        "scenarios": [
            retained(BASELINE, base["id"], "Original retained scenario", initial, base["observed"],
                     base["observed"]["debtSchedule"]["periods"][-1]["endExclusive"]),
            retained(STRESS, "downside", "Retained completion delay", moved, observed["outcome"],
                     dated["observedPeriods"][-1]["periodEndExclusive"]),
            {"id": "extended-horizon-draft", "title": "Extended horizon draft", **draft, "result": None},
        ],
    }


if __name__ == "__main__":
    print(json.dumps(build(), indent=2))
