"""Record the two hand-checked synthetic allocation revisions without changing the original study."""

import argparse
from copy import deepcopy
from datetime import date
import json
from pathlib import Path

from gfm_experiments import HERE, QUANT, STUDIES, canonical, sha256
from gefi_quant.purchase_allocation import purchase_allocation


PLAN = HERE / "protocols/gfm28-measurement-period-fixture-v1.json"


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    baseline = plan["baseline"]
    archive = (STUDIES / f"{baseline['profile']}-observed.json").read_bytes()
    producer = (QUANT / "gefi_quant/purchase_allocation.py").read_bytes()
    if (sha256(archive), sha256(producer)) != (baseline["archiveSha256"], baseline["producerSha256"]):
        raise ValueError("GF-M28 frozen archive or producer bytes changed")
    recorded = json.loads(archive)
    anchor = next(case for case in recorded["cases"] if case["id"] == baseline["caseId"])
    versions = []
    for case in plan["versions"]:
        source = case["source"]
        config = deepcopy(anchor["input"])
        if source["valuationDate"] != config["valuationDate"] or (
            date.fromisoformat(source["releasedOn"]) <= date.fromisoformat(source["valuationDate"])
        ):
            raise ValueError("the source must describe the same acquisition date and a later release")
        subject = next(asset for asset in config["assets"] if asset["id"] == source["assetId"])
        subject["fairValueMinor"] = source["fairValueMinor"]
        for field in ("contingentFairValueMinor", "deferredTaxLiabilityMinor"):
            config[field] = source[field]
        recorded_input = canonical(config)
        observed = purchase_allocation(config)
        if recorded_input != canonical(config) or any(observed[key] != value for key, value in case["expected"].items()):
            raise ValueError(f"{source['allocationId']} disagrees with the hand reference")
        versions.append({
            "source": source, "sourceSha256": sha256(canonical(source)),
            "input": config, "inputSha256": sha256(recorded_input),
            "observed": observed, "outputSha256": sha256(canonical(observed)),
        })

    original, revised = versions
    if original["input"] != anchor["input"] or original["observed"] != anchor["observed"]:
        raise ValueError("the provisional allocation did not replay the original archive")
    early, late = original["source"], revised["source"]
    if early["supersedes"] is not None or late["supersedes"] != early["allocationId"] or (
        late["reportId"] != early["reportId"] or late["releasedOn"] <= early["releasedOn"]
    ):
        raise ValueError("invalid allocated revision lineage")
    change = int(revised["observed"]["signedResidualMinor"]) - int(original["observed"]["signedResidualMinor"])
    if str(change) != plan["expectedSignedResidualChangeMinor"]:
        raise ValueError("the signed residual change did not reconcile")
    return {
        "id": plan["id"], "scope": plan["scope"], "planSha256": sha256(raw),
        "baseline": baseline, "versions": versions,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    path = parser.parse_args().output
    projection = build()
    with path.open("x", encoding="utf-8") as stream:
        stream.write(json.dumps(projection, indent=2) + "\n")
