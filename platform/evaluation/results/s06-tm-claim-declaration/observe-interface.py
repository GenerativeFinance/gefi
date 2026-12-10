"""Record complete synthetic interface examples; never load a historical holdout."""
import copy
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "services/quant-engine"))
from gefi_quant.cash import NumericalError
from gefi_quant.tm_claim_review import VERSION, explain_alert_with_claim_review


def main(destination):
    declaration = ROOT / "services/quant-engine/declarations" / (VERSION + ".json")
    example = declaration.with_name(VERSION + "-example.json")
    base = json.loads(example.read_bytes())["input"]
    checks = []

    def run(name, edit, expected):
        case = copy.deepcopy(base)
        edit(case)
        before = copy.deepcopy(case)
        try:
            output = explain_alert_with_claim_review(case)
            if name == "worked":
                observed = {"modelVersion": output["modelVersion"],
                            "rejectedSentences": output["draftCheck"]["rejectedSentences"],
                            "manualClaimReviewCount": output["draftCheck"]["manualClaimReviewCount"],
                            "withheld": output["admission"]["withheldTransactionIds"]}
            elif name == "null-draft":
                observed = {"draftCheck": output["draftCheck"], "status": output["computationStatus"]}
            elif name == "proof-required":
                observed = {"status": output["computationStatus"], "code": output["code"]}
            elif name == "missing-party":
                row = next(x for x in output["draftCheck"]["sentences"] if x["id"] == "D3")
                observed = {"findings": [f["kind"] for f in row["findings"]]}
            else:
                row = next(x for x in output["reconciliation"] if x["ruleId"] == "RS")
                observed = {"reported": row["reported"], "status": row["status"]}
        except NumericalError as error:
            output = {"code": error.code, "field": error.field}
            observed = {"code": error.code}
        checks.append({"name": name, "input": case, "expected": expected, "observed": observed,
                       "output": output, "inputUnchanged": before == case, "matches": expected == observed})

    run("worked", lambda c: None, {"modelVersion": VERSION, "rejectedSentences": 8,
                                  "manualClaimReviewCount": 5, "withheld": ["XD"]})
    run("null-draft", lambda c: c.update(draft=None), {"draftCheck": None, "status": "computed_provisional"})
    run("proof-required", lambda c: c.update(requestedAssurance="proof_required"),
        {"status": "blocked", "code": "UNSUPPORTED_CAPABILITY"})
    run("missing-party", lambda c: c["transactions"][2].update(counterpartyId=None),
        {"findings": ["relationship_claim_requires_review"]})
    run("unreported-trace", lambda c: c["alert"]["rules"][0].update(reportedValue=None),
        {"reported": None, "status": "not_reported"})
    run("invalid-date", lambda c: c["transactions"][0].update(valueDate="2026-02-30"),
        {"code": "INVALID_DATE"})
    run("zero-transfer", lambda c: c["transactions"][0].update(amountMinor="0"), {"code": "ZERO_AMOUNT"})
    run("negative-threshold", lambda c: c["alert"]["rules"][0].update(threshold="-1"),
        {"code": "NEGATIVE_DOMAIN"})
    run("missing-required-field", lambda c: c.pop("draft"), {"code": "INPUT_FIELDS"})
    result = {"scope": "synthetic_development_interface_conformance_not_empirical_study",
              "measuredAt": datetime.now(timezone.utc).isoformat(),
              "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "runtime": sys.version, "producerVersion": VERSION,
              "declarationSha256": hashlib.sha256(declaration.read_bytes()).hexdigest(),
              "exampleSha256": hashlib.sha256(example.read_bytes()).hexdigest(),
              "experimentStatus": "not_run", "checks": checks,
              "mismatches": sum(not c["matches"] or not c["inputUnchanged"] for c in checks)}
    with Path(destination).open("x") as output:
        json.dump(result, output, indent=2)
        output.write("\n")
    print(json.dumps({"checks": len(checks), "mismatches": result["mismatches"]}))
    return bool(result["mismatches"])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
