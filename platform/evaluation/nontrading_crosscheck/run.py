"""Driver for the S09-T18 cross-check: runs each pinned producer on its pinned fixtures, compares the outputs with
the independent recomputation in ``reference.py`` and probes as-of / time-ordering handling.

Only this driver imports ``gefi_quant`` (to obtain the producer outputs under test). Usage:

    python platform/evaluation/nontrading_crosscheck/run.py [report.json]
"""
from __future__ import annotations

import copy
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[1]
ENGINE = PLATFORM / "services/quant-engine"
for path in (str(ENGINE), str(PLATFORM / "evaluation"), str(HERE.parent)):
    if path not in sys.path:
        sys.path.insert(0, path)

from nontrading_crosscheck import reference as ref  # noqa: E402
import securitization_reference  # noqa: E402  (independent evaluation reference, imports nothing from gefi_quant)

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.deposit_behavior import deposit_behavior  # noqa: E402
from gefi_quant.infrastructure import infrastructure  # noqa: E402
from gefi_quant.lease_buy import lease_vs_buy  # noqa: E402
from gefi_quant.project_finance import project_finance  # noqa: E402
from gefi_quant.re_development import re_development  # noqa: E402
from gefi_quant.real_estate import underwrite_acquisition  # noqa: E402
from gefi_quant.renewable import renewable  # noqa: E402
from gefi_quant.securitization import model_securitization  # noqa: E402

TESTS = ENGINE / "tests"


def _cases(name):
    return json.loads((TESTS / name).read_text())["cases"]


def _sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _refused(fn, cfg):
    try:
        fn(cfg)
    except NumericalError as error:
        return error.args[0] if error.args else "NumericalError"
    return None


PRODUCTS = [
    # issue, model, producer, module file, fixture file, checker
    (154, "GF-M42", project_finance, "project_finance.py", "project-finance-fixtures.json",
     lambda c, o: ref.check_project_finance(c, o)),
    (155, "GF-M43", infrastructure, "infrastructure.py", "infrastructure-fixtures.json", ref.check_infrastructure),
    (156, "GF-M44", renewable, "renewable.py", "renewable-fixtures.json", ref.check_renewable),
    (157, "GF-M45", re_development, "re_development.py", "re-development-fixtures.json", ref.check_re_development),
    (158, "GF-M46", underwrite_acquisition, "real_estate.py", "real-estate-fixtures.json", ref.check_real_estate),
    (159, "GF-M47", lease_vs_buy, "lease_buy.py", "lease-buy-fixtures.json", ref.check_lease_buy),
    (162, "GF-M50", model_securitization, "securitization.py", "securitization-fixtures.json",
     lambda c, o: ref.check_securitization(c, o, securitization_reference.waterfall)),
    (195, "GF-M83", deposit_behavior, "deposit_behavior.py", "deposit-behavior-fixtures.json", ref.check_deposit),
]


# ---------------------------------------------------------------- as-of and time-ordering probes

def _probe_project_finance():
    cfg = _cases("project-finance-fixtures.json")[0]["input"]
    bad = copy.deepcopy(cfg)
    bad["periods"][0], bad["periods"][1] = bad["periods"][1], bad["periods"][0]
    code = _refused(project_finance, bad)
    return {"asOfInput": None, "kind": "time_ordering",
            "probe": "swap the first two periods (later period before earlier)", "expected": "refused",
            "observed": code, "agree": code is not None}


def _probe_infrastructure():
    case = next(c for c in _cases("infrastructure-fixtures.json") if c["input"]["terminationDate"] is not None)
    cfg = case["input"]
    base = infrastructure(cfg)
    end = date.fromisoformat(cfg["terminationDate"])
    late = copy.deepcopy(cfg)
    template = copy.deepcopy(late["project"]["periods"][-1])
    span = (date.fromisoformat(template["endExclusive"]) - date.fromisoformat(template["startDate"])).days
    start = max(end, date.fromisoformat(template["endExclusive"]))
    template.update(startDate=start.isoformat(), endExclusive=(start + timedelta(days=span)).isoformat())
    late["project"]["periods"].append(template)
    late["operatingDrivers"].append(copy.deepcopy(late["operatingDrivers"][-1]))
    moved = infrastructure(late)
    same = moved == base
    return {"asOfInput": "terminationDate (end of the concession horizon)", "kind": "ignored_after_horizon",
            "probe": f"append a period starting {start.isoformat()} at or after the termination date", "expected": "output unchanged",
            "observed": "unchanged" if same else "changed", "agree": same}


def _probe_renewable():
    cfg = copy.deepcopy(_cases("renewable-fixtures.json")[0]["input"])
    first = cfg["project"]["periods"][0]
    cfg["commercialOperationDate"] = first["endExclusive"]
    cfg["intervals"][0]["outageHours"] = 0  # no operating hours, so no outage can be declared
    cfg["intervals"][0]["realizedCreditCashMinor"] = "0"
    out = renewable(cfg)
    g = out["generation"][0]
    ok = g["activeHours"] == 0 and g["generationMwh"]["numerator"] == "0"
    return {"asOfInput": "commercialOperationDate", "kind": "no_generation_before_operation",
            "probe": "move COD to the end of the first interval", "expected": "first interval 0 hours, 0 MWh",
            "observed": f"{g['activeHours']} hours, {g['generationMwh']['numerator']}/{g['generationMwh']['denominator']} MWh",
            "agree": ok}


def _probe_re_development():
    cfg = copy.deepcopy(_cases("re-development-fixtures.json")[0]["input"])
    phase = cfg["phases"][0]
    # Move the first phase's completion after the month of its first contract.
    for period, month in zip(cfg["debt"]["periods"], cfg["months"]):
        if any(z["phaseId"] == phase["id"] for z in month["contracts"]):
            phase["completionDate"] = (date.fromisoformat(period["startDate"]) + timedelta(days=1)).isoformat()
            break
    code = _refused(re_development, cfg)
    return {"asOfInput": "phase completionDate", "kind": "time_ordering",
            "probe": "sign a contract in a month that starts before the phase completes", "expected": "refused",
            "observed": code, "agree": code is not None}


def _probe_real_estate():
    cfg = copy.deepcopy(_cases("real-estate-fixtures.json")[0]["input"])
    cfg["acquisitionDate"] = (date.fromisoformat(cfg["acquisitionDate"]) + timedelta(days=1)).isoformat()
    code = _refused(underwrite_acquisition, cfg)
    return {"asOfInput": "acquisitionDate", "kind": "time_ordering",
            "probe": "first period starts one day before the acquisition date", "expected": "refused",
            "observed": code, "agree": code is not None}


def _probe_lease_buy():
    cfg = copy.deepcopy(_cases("lease-buy-fixtures.json")[0]["input"])
    cfg["valuationDate"] = cfg["periods"][0]["date"]
    code = _refused(lease_vs_buy, cfg)
    return {"asOfInput": "valuationDate", "kind": "time_ordering",
            "probe": "valuation date moved onto the first cash-flow date", "expected": "refused",
            "observed": code, "agree": code is not None}


def _probe_securitization():
    case = next(c for c in _cases("securitization-fixtures.json") if "investorPricing" in c["input"])
    cfg = copy.deepcopy(case["input"])
    cfg["investorPricing"]["settlementDate"] = cfg["pool"]["periods"][0]["date"]
    settle = _refused(model_securitization, cfg)
    cfg = copy.deepcopy(_cases("securitization-fixtures.json")[0]["input"])
    cfg["pool"]["periods"][0]["recoveries"].append({"defaultPeriodIndex": 0, "amountMinor": "1"})
    early = _refused(model_securitization, cfg)
    return {"asOfInput": "investorPricing.settlementDate", "kind": "time_ordering",
            "probe": "tranche cash on the settlement date; a recovery booked in its own default period",
            "expected": "both refused", "observed": [settle, early], "agree": settle is not None and early is not None}


def _probe_deposit():
    cfg = _cases("deposit-behavior-fixtures.json")[0]["input"]
    base = deposit_behavior(cfg)
    cutoff = date.fromisoformat(cfg["informationCutoff"])
    after = (cutoff + timedelta(days=1)).isoformat()
    late = copy.deepcopy(cfg)
    seg = late["segments"][0]
    late["rateObservations"].append({"segment": seg, "date": after, "depositRatePpm": 1, "policyRatePpm": 400_000})
    late["accounts"].append({"id": "after-cutoff", "segment": seg, "openDate": after, "exit": None,
                             "snapshots": [{"date": after, "balanceMinor": "999999", "surgeMinor": "0"}]})
    for a in late["accounts"]:
        if a["exit"] is None and a["id"] != "after-cutoff":
            a["exit"] = {"date": after, "kind": "customer_closure"}
            a["snapshots"].append({"date": after, "balanceMinor": "1", "surgeMinor": "0"})
            break
    moved = deposit_behavior(late)
    same = moved["segments"] == base["segments"]
    # Related time-ordering observation (not an as-of case): a snapshot dated before its account opened.
    reference_day = date.fromisoformat(cfg["balanceReferenceDate"])
    opened, before = reference_day + timedelta(days=15), reference_day - timedelta(days=29)
    early = copy.deepcopy(cfg)
    early["accounts"].append({"id": "pre-open-probe", "segment": seg, "openDate": opened.isoformat(), "exit": None,
                              "snapshots": [{"date": before.isoformat(), "balanceMinor": "777", "surgeMinor": "0"}]})
    pre_open = _refused(deposit_behavior, early)
    if pre_open is None:
        shift = (int(deposit_behavior(early)["segments"][0]["balances"]["allBalancesMinor"]["reference"])
                 - int(base["segments"][0]["balances"]["allBalancesMinor"]["reference"]))
        pre_open = f"accepted; reference-date balance moved by {shift} minor units"
    counts = moved["excludedAfterCutoff"]
    delta = {k: counts[k] - base["excludedAfterCutoff"][k] for k in counts}
    expected = {"rateObservations": 1, "accountEvents": 1, "balanceSnapshots": 1, "accountsOpenedAfterCutoff": 1}
    return {"asOfInput": "informationCutoff", "kind": "ignored_after_as_of",
            "probe": "add a rate observation, an exit, a snapshot and a new account dated the day after the cutoff",
            "expected": {"segments": "unchanged", "excludedDelta": expected},
            "observed": {"segments": "unchanged" if same else "changed", "excludedDelta": delta},
            "agree": same and delta == expected,
            "relatedTimeOrdering": {"probe": f"new account opened {opened.isoformat()} with a 777 snapshot dated {before.isoformat()}",
                                    "observed": pre_open,
                                    "note": "Known #195 finding (13 Dec): deposit-behavior-1.0.0 does not refuse pre-opening snapshots; "
                                            "a new version is an owner decision. Not part of the as-of verdict."}}


PROBES = {"GF-M42": _probe_project_finance, "GF-M43": _probe_infrastructure, "GF-M44": _probe_renewable,
          "GF-M45": _probe_re_development, "GF-M46": _probe_real_estate, "GF-M47": _probe_lease_buy,
          "GF-M50": _probe_securitization, "GF-M83": _probe_deposit}


# Additional pinned inputs: the registered GF-M83 reference study (refusal and blocked cases are recorded, not checked).
EXTRA = {"GF-M83": "reference_studies/deposit-behavior-2026-12-04-inputs.json"}


def run_all() -> dict:
    products = []
    for issue, model, producer, module, fixture, check in PRODUCTS:
        cases = []
        pinned = [(fixture, c) for c in _cases(fixture)] + [(EXTRA[model], c) for c in _cases(EXTRA[model])] if model in EXTRA \
            else [(fixture, c) for c in _cases(fixture)]
        for source, case in pinned:
            try:
                out = producer(case["input"])
            except NumericalError as error:
                cases.append({"id": case["id"], "source": source, "status": f"refused:{error.args[0]}", "checks": 0,
                              "disagreements": [], "basis": []})
                continue
            if out.get("computationStatus") == "blocked":
                cases.append({"id": case["id"], "source": source, "status": "blocked", "checks": 0, "disagreements": [], "basis": []})
                continue
            rows = check(case["input"], out)
            cases.append({"id": case["id"], "source": source, "status": out.get("computationStatus"), "checks": len(rows),
                          "disagreements": [r for r in rows if not r["agree"]],
                          "basis": sorted({r["basis"] for r in rows})})
        probe = PROBES[model]()
        n = sum(c["checks"] for c in cases)
        bad = sum(len(c["disagreements"]) for c in cases)
        products.append({
            "issue": issue, "model": model, "producerModule": f"services/quant-engine/gefi_quant/{module}",
            "producerSha256": _sha(ENGINE / "gefi_quant" / module), "fixtures": sorted({f"services/quant-engine/tests/{src}" for src, _ in pinned}),
            "fixtureSha256": {f: _sha(TESTS / f) for f in sorted({src for src, _ in pinned})}, "cases": cases, "checks": n, "disagreements": bad,
            "asOf": probe,
            "verdict": "agree" if not bad and probe["agree"] else "disagree"})
    return {"study": "S09-T18 independent high-precision and as-of cross-check of eight non-trading products",
            "referenceModule": "evaluation/nontrading_crosscheck/reference.py",
            "referenceSha256": _sha(HERE / "reference.py"),
            "securitizationReferenceSha256": _sha(PLATFORM / "evaluation/securitization_reference.py"),
            "moneyTolerance": "0 minor units (exact rationals)",
            "irrTolerance": "reference root inside the producer bracket widened by 1e-12 and within 1e-9 relative of its float",
            "limitations": [
                "Synthetic hand-solvable fixtures only; no empirical or predictive accuracy is assessed.",
                "The shared debt engine is not re-implemented: 'reported_debt' rows check the product arithmetic given the reported facility rows.",
                "GF-M50 allocations are recomputed by the existing independent evaluation reference (securitization_reference.waterfall) on an explicit pool path built here.",
                "Only GF-M83 has an information-cutoff input; for the others the probe checks the time-ordering boundary each model enforces instead.",
            ],
            "products": products}


def main(argv):
    report = run_all()
    text = json.dumps(report, indent=1, sort_keys=True) + "\n"
    if len(argv) > 1:
        Path(argv[1]).write_text(text)
    for p in report["products"]:
        print(f"{p['model']} #{p['issue']}: {p['verdict']} ({p['checks']} checks, {p['disagreements']} disagreements; "
              f"as-of {p['asOf']['kind']}: {'agree' if p['asOf']['agree'] else 'DISAGREE'})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
