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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issue", type=int, choices=[190], required=True)
    parser.add_argument("--source-revision", required=True)
    args = parser.parse_args()
    import re
    if not re.fullmatch("[0-9a-f]{40}", args.source_revision):
        parser.error("--source-revision must be the exact checkout commit")
    result = reports()
    files = sorted((ROOT / "gefi_quant").glob("*.py")) + [ROOT / "requirements.txt"]
    inventory = [{"path": str(p.relative_to(ROOT)), "sha256": sha256(p.read_bytes()).hexdigest(),
                  "bytes": p.stat().st_size} for p in files]
    engine = ROOT / "gefi_quant/lp_report_facts.py"
    result["provenance"] = {"sourceRevision": args.source_revision,
                            "inventory": inventory,
                            "sourceDigest": sha256(json_bytes(inventory)).hexdigest(),
                            "engine": {"id": "lp-report-facts-python", "sha256": sha256(engine.read_bytes()).hexdigest(),
                                       "bytes": engine.stat().st_size, "mediaType": "text/x-python"},
                            "environment": {"python": sys.version, "platform": platform.platform()},
                            "mode": "public_synthetic_citation_component_only",
                            "languageEvaluation": "not_run", "completeWorkloadProof": "unsupported"}
    print(canonical(result))


if __name__ == "__main__":
    main()
