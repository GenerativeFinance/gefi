"""GF-M45 appraisal adapter: labelled unsold-inventory marks kept separate from realised metrics."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.re_development_appraisal import re_development_appraisal
from reference_study import execute

FIX = {c["id"]: c["input"] for c in json.loads(Path(__file__).with_name("re-development-fixtures.json").read_text())["cases"]}


def config(case="slow-absorption-unsold", appraisals=None):
    return {"development": deepcopy(FIX[case]), "appraisalDate": "2026-03-01",
            "unitAppraisals": appraisals if appraisals is not None else [{"phaseId": "b", "valueMinorPerUnit": "100", "sourceId": "broker-opinion-2026-03"}],
            "haircutPpm": 100_000, "sellingCostPpm": 50_000, "receivableCollectionPpm": 1_000_000, "receivableSourceId": "contract-ledger", "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("unsold-unit-mark", config(),
        "Merged fixture: cash 200, equity 200, phase b 1 unit unsold. Mark 100*0.9*0.95 = 85.5 -> 86 (half-even); terminal 286, appraised profit 86, "
        "MOIC 286/200 = 143/100; realised profit stays null.",
        ("appraised.inventoryMarkMinorExact", {"numerator": "171", "denominator": "2"}), ("appraised.terminalValueMinor", "286"),
        ("appraised.appraisedProfitMinor", "86"), ("appraised.appraisedMoic", {"numerator": "143", "denominator": "100"}),
        ("appraised.label", "appraised_not_realised"), ("realised.developerProfitMinor", None))
    c = config(); c["haircutPpm"] = 1_000_000
    add("zero-value-stress", c, "100% haircut: no mark; appraised profit 0 = cash 200 - equity 200.", ("appraised.appraisedProfitMinor", "0"))
    add("complete-path-agrees", config("phased-sale-lagged-cash", []),
        "Fully realised fixture: no unsold or receivable; appraised profit equals realised 100.",
        ("appraised.label", "fully_realised_no_mark"), ("appraised.appraisedProfitMinor", "100"), ("realised.developerProfitMinor", "100"))
    add("unsold-phase-must-be-appraised", config(appraisals=[]), "Phase b has an unsold unit and no appraisal.", ("errorCode", "UNSOLD_PHASE_NOT_APPRAISED"))
    c = config(); c["appraisalDate"] = "2026-02-15"
    add("appraisal-at-horizon-only", c, "Mark must be dated at the forecast end.", ("errorCode", "APPRAISAL_DATE_NOT_HORIZON"))
    return rows


class AppraisalTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "re_development_appraisal", "entry": "re_development_appraisal", "cases": cases()})), 5)

    def test_realised_metrics_unchanged(self):
        from gefi_quant.re_development import re_development
        direct = re_development(deepcopy(FIX["slow-absorption-unsold"]))
        r = re_development_appraisal(config())
        for key in ("realizationStatus", "developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr"):
            self.assertEqual(r["realised"][key], direct[key])

    def test_validation(self):
        for mutate, code in [(lambda c: c["unitAppraisals"].append({"phaseId": "z", "valueMinorPerUnit": "1", "sourceId": "x"}), "APPRAISAL_PHASE"),
                             (lambda c: c.update(haircutPpm=1_000_001), "INVALID_INTEGER")]:
            c = config(); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                re_development_appraisal(c)
            self.assertEqual(ctx.exception.code, code)
        c = config(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(re_development_appraisal(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
