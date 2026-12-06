"""Reproduce public synthetic producer artifacts for document/service conformance.

This is integration evidence, not a language evaluation or a replacement for the
registered GF-M77..80 experiments. Output contains the actual input, producer
result and source hashes; the TypeScript harness admits the payload through the
existing shared manifest/result validators and authenticated durable routes.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

from .grounding import canonical, fact, money_text, payload
from .lp_report_facts import lp_report_facts
from .disclosure_facts import disclosure_facts
from .credit_memo_thresholds import credit_memo_thresholds
from .scenario_comparison_bound import scenario_comparison_bound

ROOT = Path(__file__).resolve().parents[1]


def json_bytes(value):
    return canonical(value).encode("utf-8")


def source(role, data, **parameters):
    return {"role": role, "payload": data, "parameters": parameters}


def reports():
    frozen_path = ROOT / "tests/reference_studies/lp-report-facts-2026-12-04-inputs.json"
    frozen = json.loads(frozen_path.read_text())
    corrected = deepcopy(next(c["input"] for c in frozen["cases"] if c["id"] == "mark-correction"))
    original = deepcopy(corrected)
    original["markSnapshot"] = {"id": "marks-v1", "supersededId": None,
                                "supersededNetResidualValueMinor": None}
    original["performance"]["net"]["residualValueMinor"] = "85"
    original["investors"][0]["residualValueMinor"] = "51"
    original["investors"][1]["residualValueMinor"] = "34"
    cases = []
    for name, data in [("original-85", original), ("corrected-80", corrected)]:
        result = lp_report_facts(data)
        assert result["computationStatus"] == "computed"
        assert result["reconciliationStatus"] == "engine_reconciled"
        projection = result["groundingPayload"]
        mark = data["markSnapshot"]["id"]
        # Distinct raw evidence roles do not copy the performance projection.
        # Every raw amount below comes from this version's public input snapshot.
        flows = []
        for basis in ("gross", "net"):
            for row in data["performance"][basis]["flows"]:
                for kind in ("contribution", "distribution"):
                    flows.append(fact(f"{basis}-{row['id']}-{kind}", f"cash_flow_{kind}",
                                      money_text(int(row[kind + "Minor"]), data["performance"]["minorDigits"]),
                                      "USD", "USD", "historical",
                                      qualifiers=[basis, "source_input", row["date"].replace("-", "")]))
        marks = [fact(f"source-mark-{basis}-{mark}", f"source_mark_{basis}",
                      money_text(int(data["performance"][basis]["residualValueMinor"]), 2),
                      "USD", "USD", "historical", qualifiers=[basis, mark, "source_input"])
                 for basis in ("gross", "net")]
        limitation = ["Public synthetic input snapshot; role binding is integration evidence, not report-quality evaluation."]
        period = projection["period"]
        shared = {"investorScope": "fund", "markSnapshotId": mark,
                  "commentaryVersion": "public-commentary-v1", "reviewed": True}
        cases.append({"id": name, "input": data, "result": result,
                      "inputSha256": sha256(json_bytes(data)).hexdigest(),
                      "resultSha256": sha256(json_bytes(result)).hexdigest(),
                      "sources": [
                          source("performance", projection, **shared),
                          source("cash_flows", payload(period, flows, [], limitation), **shared),
                          source("marks", payload(period, marks, [], limitation), **shared),
                          source("commentary", payload(period, [], [{"id": "commentary-v1", "text":
                              "Public synthetic board-report exercise. No real fund, investor or investment recommendation."}], limitation), **shared),
                      ]})
    return {"issue": 190, "originalExperiment": {"id": "GF-M78", "study": frozen_path.name,
              "inputsSha256": sha256(frozen_path.read_bytes()).hexdigest(), "modified": False},
            "cases": cases}


def disclosures():
    original = ROOT / "tests/reference_studies/disclosure-facts-2026-12-04-inputs.json"
    study = ROOT / "tests/reference_studies/disclosure-facts-supersession-2026-12-04-inputs.json"
    frozen = json.loads(study.read_text())
    data = deepcopy(frozen["cases"][0]["input"])
    result = disclosure_facts(data)
    assert result["modelVersion"] == "disclosure-facts-1.1.0"
    assert result["priorVersionId"] == "fy2025-v3"
    assert result["restatements"][0]["supersededVersionId"] == "fy2025-v1"
    parameters = {"reviewed": True, "currentVersionId": result["currentVersionId"],
                  "priorVersionId": result["priorVersionId"],
                  "ignoredDraftVersionIds": result["ignoredDraftVersionIds"],
                  "versionChain": [{k: v[k] for k in ("versionId", "status", "supersedes", "period")}
                                   for v in data["financials"]]}
    limitation = ["Public synthetic disclosure workflow fixture; not a legal requirements source or language evaluation."]
    requirements = payload(data["currentPeriod"], [fact("section-results", "results_section_required", "1",
                           "count", None, "requirement")], [], limitation)
    risk = payload(data["currentPeriod"], [fact("risk-review", "fixture_risk_review", "1", "count", None,
                   "historical", qualifiers=["diligence"])], [], limitation)
    errors = []
    from .cash import NumericalError
    broken = next(c for c in frozen["cases"] if c["id"] == "broken-supersession-link")
    try:
        disclosure_facts(broken["input"])
    except NumericalError as error:
        errors.append({"id": broken["id"], "input": broken["input"], "code": error.code,
                       "stage": "Python producer before any artifact or document admission"})
    else:
        raise AssertionError("broken version chain was accepted")
    return {"issue": 192, "originalExperiment": {"id": "GF-M80", "study": original.name,
              "inputsSha256": sha256(original.read_bytes()).hexdigest(), "modified": False},
            "referenceStudy": {"path": str(study.relative_to(ROOT)), "sha256": sha256(study.read_bytes()).hexdigest()},
            "producerErrors": errors,
            "cases": [{"id": "approved-through-draft", "input": data, "result": result,
                       "inputSha256": sha256(json_bytes(data)).hexdigest(), "resultSha256": sha256(json_bytes(result)).hexdigest(),
                       "sources": [source("financials", result["financialsPayload"], **parameters),
                                   source("prior_filing", result["priorFilingPayload"], **parameters),
                                   source("requirements", requirements, reviewed=True, filingType="annual", jurisdiction="CH",
                                          requirementsVersion="public-fixture-v1", effectiveFrom="2026-01-01", effectiveUntil="2027-01-01"),
                                   source("risk", risk, reviewed=True)]}]}


def memos():
    study = ROOT / "tests/reference_studies/credit-memo-facts-2026-12-04-inputs.json"
    frozen = json.loads(study.read_text())
    data = deepcopy(next(c["input"] for c in frozen["cases"] if c["id"] == "leverage-breach"))
    obsolete = deepcopy(data["documents"][0])
    obsolete.update(id="prior-period-financials", period={"start": "2025-01-01", "end": "2025-12-31"})
    obsolete["lines"][0]["amountMinor"] = "999999999"
    data["documents"].append(obsolete)
    result = credit_memo_thresholds(data)
    assert result["covenants"][0]["status"] == "breached"
    assert result["documents"][1]["status"] == "excluded_period_mismatch"
    period = data["reportingPeriod"]
    limitation = ["Public synthetic credit review fixture. No real issuer, professional judgment or measured reviewer correction rate."]
    template = payload(period, [], [{"id": "credit-template", "text":
        "Review financial figures, valuation, covenants, risks, assumptions and unresolved diligence."}], limitation)
    deal = payload(period, [], [{"id": "deal-file", "text": "Public synthetic issuer; investment decision not performed."}], limitation)
    risk = payload(period, [f for f in result["groundingPayload"]["facts"] if "covenant_breached" in f["qualifiers"] or "supplied_covenant_threshold" in f["qualifiers"]], [], limitation)
    valuation = payload(period, [fact("valuation-pending", "valuation", None, "currency_amount", "USD", "historical",
                                    severity="critical", missing="valuation_not_supplied", qualifiers=["missing_information"])], [], limitation)
    return {"issue": 189, "originalExperiment": {"id": "GF-M77", "study": study.name,
              "inputsSha256": sha256(study.read_bytes()).hexdigest(), "modified": False},
            "cases": [{"id": "mixed-period-adverse-covenant", "input": data, "result": result,
                       "inputSha256": sha256(json_bytes(data)).hexdigest(), "resultSha256": sha256(json_bytes(result)).hexdigest(),
                       "sources": [source("financials", result["groundingPayload"], reviewed=True, documentVersions=result["documents"],
                                          suppliedCovenantDefinitions=result["suppliedCovenantDefinitions"]),
                                   source("template", template, reviewed=True, templateId="credit-review", templateVersion="public-v1"),
                                   source("deal_file", deal, reviewed=True), source("risk", risk, reviewed=True),
                                   source("valuation", valuation, reviewed=False)]}]}


def scenarios():
    study = ROOT / "tests/reference_studies/scenario-comparison-2026-12-04-inputs.json"
    frozen = json.loads(study.read_text())
    cases = []
    variants = [(name, deepcopy(next(c["input"] for c in frozen["cases"] if c["id"] == name)))
                for name in ("reference-adverse", "contradictory-attribution")]
    small = deepcopy(variants[0][1])
    small["places"] = 0
    next(r for r in small["baseline"]["results"] if r["metric"] == "net_income")["value"] = "0.125"
    next(r for r in small["scenario"]["results"] if r["metric"] == "net_income")["value"] = "0.25"
    variants.append(("positive-baseline-below-display-precision", small))
    for name, data in variants:
        result = scenario_comparison_bound(data)
        parameters = {"comparisonId": result["comparisonId"], "comparisonManifestDigest": result["comparisonManifestDigest"],
                      "comparisonManifest": result["comparisonManifest"], "upstreamBaselineRunId": result["baselineRunId"],
                      "upstreamScenarioRunId": result["scenarioRunId"], "runRecordScope": "public_synthetic_input_not_executed_stress_engine"}
        cases.append({"id": name, "input": data, "result": result,
                      "inputSha256": sha256(json_bytes(data)).hexdigest(), "resultSha256": sha256(json_bytes(result)).hexdigest(),
                      "sources": [source("baseline", result["baselinePayload"], **parameters),
                                  source("scenario", result["scenarioPayload"], **parameters)]})
    incomplete = deepcopy(next(c["input"] for c in frozen["cases"] if c["id"] == "incomplete-run-blocked"))
    blocked = scenario_comparison_bound(incomplete)
    assert blocked["computationStatus"] == "blocked" and blocked["code"] == "INCOMPLETE_RUN"
    return {"issue": 191, "originalExperiment": {"id": "GF-M79", "study": study.name,
              "inputsSha256": sha256(study.read_bytes()).hexdigest(), "modified": False},
            "producerErrors": [{"id": "incomplete-run-blocked", "input": incomplete, "code": blocked["code"],
                                "result": blocked, "stage": "Python producer before any completed grounding artifact"}],
            "cases": cases}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issue", type=int, choices=[190, 192, 189, 191], required=True)
    parser.add_argument("--source-revision", required=True)
    args = parser.parse_args()
    import re
    if not re.fullmatch("[0-9a-f]{40}", args.source_revision):
        parser.error("--source-revision must be the exact checkout commit")
    producers = {190: (reports, "lp_report_facts"), 192: (disclosures, "disclosure_facts"),
                 189: (memos, "credit_memo_thresholds"), 191: (scenarios, "scenario_comparison_bound")}
    make, engine_name = producers[args.issue]
    result = make()
    files = sorted((ROOT / "gefi_quant").glob("*.py")) + [ROOT / "requirements.txt"]
    inventory = [{"path": str(p.relative_to(ROOT)), "sha256": sha256(p.read_bytes()).hexdigest(),
                  "bytes": p.stat().st_size} for p in files]
    engine = ROOT / f"gefi_quant/{engine_name}.py"
    result["provenance"] = {"sourceRevision": args.source_revision,
                            "inventory": inventory,
                            "sourceDigest": sha256(json_bytes(inventory)).hexdigest(),
                            "engine": {"id": engine_name.replace("_", "-") + "-python", "sha256": sha256(engine.read_bytes()).hexdigest(),
                                       "bytes": engine.stat().st_size, "mediaType": "text/x-python"},
                            "environment": {"python": sys.version, "platform": platform.platform()},
                            "mode": "public_synthetic_citation_component_only",
                            "languageEvaluation": "not_run", "completeWorkloadProof": "unsupported"}
    print(canonical(result))


if __name__ == "__main__":
    main()
