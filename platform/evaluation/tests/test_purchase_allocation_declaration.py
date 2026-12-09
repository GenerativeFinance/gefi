"""GF-M28 purchase-allocation-1.0.0 declaration held to its producer, frozen evidence and independent money (#141).

Arithmetic on public synthetic fixtures only: no fair value, useful life, tax basis or accounting treatment is validated.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.purchase_allocation import purchase_allocation

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "purchase-allocation-1.0.0"


class PurchaseAllocationDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual(self.declaration["proof"], "unsupported_complete_workload")
        self.assertEqual(self.declaration["capability"], "deterministic")

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{purchase_allocation.__module__}.{purchase_allocation.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual(protocol["population"]["study"], registered["profile"])
        self.assertEqual(protocol["population"]["inputSha256"], registered["inputs"]["sha256"])
        # The admitted reference plan binds this exact version to the study.
        plans = json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())
        plan = next(p for p in (plans if isinstance(plans, list) else plans["plans"]) if p["id"] == registered["profile"])
        self.assertEqual(plan["unitBinding"]["algorithmVersion"], producer["version"])
        self.assertEqual(plan["producer"], producer["entry"])

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(PLATFORM / "services/quant-engine"),
                                 relative], check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        codes = set(self.declaration["errors"]["modelCodes"]) | set(self.declaration["errors"]["sharedCodes"])
        rows = replay(self.declaration["evidence"]["registered"]["profile"])
        self.assertEqual(len(rows), 7)
        statuses = []
        for row in rows:
            with self.subTest(case=row["id"]):
                before = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        purchase_allocation(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    self.assertIn(error.exception.code, codes)
                else:
                    self.inputs.validate(row["input"])
                    self.outputs.validate(row["observed"])
                    self.assertEqual(purchase_allocation(row["input"]), row["observed"])
                    self.assertEqual(row["observed"]["modelVersion"], self.declaration["producer"]["version"])
                    statuses.append(row["observed"]["computationStatus"])
                self.assertEqual(row["input"], before)
        self.assertEqual(sorted(set(statuses)),
                         ["bargain_review_required", "blocked_unresolved_valuations", "computed_provisional"])

    def test_hand_worked_example_reconciles_with_independent_integers(self):
        supplied = deepcopy(self.example["input"])
        self.inputs.validate(supplied)
        observed = purchase_allocation(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, self.example["output"])
        self.assertEqual(supplied, self.example["input"])
        # Consideration 300 cash + 0 stock + 45 contingent; measurement adds 60 NCI and 15 previously held interest.
        # Net assets (90 + 200 + 70) - (40 lease + 25 DTL) = 295. Expense 12 stays outside consideration.
        self.assertEqual((observed["considerationMinor"], observed["measurementTotalMinor"]), ("345", "420"))
        self.assertEqual((observed["netIdentifiableAssetsMinor"], observed["goodwillMinor"]), ("295", "125"))
        self.assertEqual(observed["transactionExpenseExcludedFromConsiderationMinor"], "12")
        # 200 over 3 months: cumulative 66.67->67, 133.33->133, 200; 70 over 6: 11.67->12, 23.33->23, 35, 46.67->47.
        self.assertEqual(observed["amortizationByMonthMinor"], [str(67 + 12), str(66 + 11), str(67 + 12), str(0 + 12)])
        closing = {a["id"]: a["schedule"][-1]["closingBookMinor"] for a in observed["assets"]}
        self.assertEqual(closing, {"brand": "90", "customer-relationships": "0", "software": "23"})
        self.assertEqual([r["date"] for r in observed["assets"][0]["schedule"]],
                         ["2026-04-30", "2026-05-31", "2026-06-30", "2026-07-31"])
        # Fair value = charges + unamortized ending book for every asset, so nothing is lost or created.
        for asset in observed["assets"]:
            self.assertEqual(int(asset["fairValueMinor"]),
                             sum(int(r["chargeMinor"]) for r in asset["schedule"]) + int(asset["schedule"][-1]["closingBookMinor"]))

    def test_negative_residual_is_a_review_amount_and_null_fair_value_blocks(self):
        bargain = deepcopy(self.example["input"])
        bargain["noncontrollingFairValueMinor"] = "0"
        bargain["cashConsiderationMinor"] = "200"
        observed = purchase_allocation(bargain)
        self.outputs.validate(observed)
        # Measurement 200 + 45 + 15 = 260 against net assets 295: signed -35, goodwill 0, never a booked gain.
        self.assertEqual((observed["signedResidualMinor"], observed["goodwillMinor"], observed["bargainAmountRequiringReviewMinor"],
                          observed["computationStatus"]), ("-35", "0", "35", "bargain_review_required"))
        blocked = deepcopy(self.example["input"])
        blocked["liabilities"][0]["fairValueMinor"] = None
        self.inputs.validate(blocked)
        observed = purchase_allocation(blocked)
        self.outputs.validate(observed)
        self.assertEqual(observed["computationStatus"], "blocked_unresolved_valuations")
        self.assertEqual(observed["unresolvedValuationIds"], ["lease-obligation"])
        for key in ("netIdentifiableAssetsMinor", "signedResidualMinor", "goodwillMinor", "bargainAmountRequiringReviewMinor",
                    "allocationResidualMinor"):
            self.assertIsNone(observed[key], key)
        # An unresolved residual must not validate as a computed zero.
        forged = deepcopy(observed)
        forged["goodwillMinor"] = "0"
        self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []
        for value in (None, 1, True, "1.5", "1e3", "-0", "01", "-5", " 5"):
            supplied = deepcopy(base)
            supplied["cashConsiderationMinor"] = value
            cases.append((f"cash={value!r}", supplied))
        for key in ("assets", "deferredTaxLiabilityMinor", "measurementPolicy"):
            supplied = deepcopy(base)
            del supplied[key]
            cases.append((f"missing {key}", supplied))
        supplied = deepcopy(base)
        supplied["extra"] = "0"
        cases.append(("extra key", supplied))
        supplied = deepcopy(base)
        supplied["amortizationStartDate"] = "2026-04-02"
        cases.append(("mid-month start", supplied))
        supplied = deepcopy(base)
        supplied["valuationDate"] = "2026-02-29"
        cases.append(("invalid calendar date", supplied))
        supplied = deepcopy(base)
        supplied["horizonMonths"] = 601
        cases.append(("horizon", supplied))
        supplied = deepcopy(base)
        supplied["assets"][1]["usefulLifeMonths"] = None
        cases.append(("straight line without life", supplied))
        supplied = deepcopy(base)
        supplied["assets"][0]["usefulLifeMonths"] = 12
        cases.append(("no policy with life", supplied))
        supplied = deepcopy(base)
        supplied["measurementPolicy"] = "jurisdiction_inferred"
        cases.append(("policy", supplied))
        supplied = deepcopy(base)
        supplied["assets"] = [dict(base["assets"][0], id=f"a{i}") for i in range(101)]
        cases.append(("item limit", supplied))
        for label, supplied in cases:
            with self.subTest(case=label):
                self.assertFalse(self.valid(self.inputs, supplied))
                with self.assertRaises(NumericalError) as error:
                    purchase_allocation(supplied)
                self.assertIn(error.exception.code,
                              set(self.declaration["errors"]["modelCodes"]) | set(self.declaration["errors"]["sharedCodes"]))

    def test_producer_only_refusals_are_declared(self):
        # Constraints JSON Schema cannot express: cross-collection id uniqueness, start before valuation, int64 sums.
        duplicate = deepcopy(self.example["input"])
        duplicate["liabilities"][0]["id"] = "brand"
        early = deepcopy(self.example["input"])
        early["amortizationStartDate"] = "2026-03-01"
        overflow = deepcopy(self.example["input"])
        overflow["cashConsiderationMinor"] = overflow["stockFairValueMinor"] = str(2**63 - 1)
        for label, supplied, code in (("duplicate id", duplicate, "DUPLICATE_ALLOCATION_ITEM"),
                                      ("start before valuation", early, "PPA_POLICY_DATE"),
                                      ("int64 sum", overflow, "AMOUNT_RANGE")):
            with self.subTest(case=label):
                self.inputs.validate(supplied)
                with self.assertRaises(NumericalError) as error:
                    purchase_allocation(supplied)
                self.assertEqual(error.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"] + self.declaration["errors"]["sharedCodes"])

    def test_unresolved_asset_is_accepted_without_policy_checks(self):
        # The schema follows the producer: a null fair value is not checked for policy or life.
        supplied = deepcopy(self.example["input"])
        supplied["assets"][2].update(fairValueMinor=None, amortizationPolicy="unknown", usefulLifeMonths=None)
        self.inputs.validate(supplied)
        observed = purchase_allocation(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed["unresolvedValuationIds"], ["software"])


if __name__ == "__main__":
    unittest.main()
