"""GF-M28 step-up and journal producer declarations held to their measured bytes and frozen owner studies (#141).

The purchase-allocation-1.0.0 declaration (#1001) is read, never changed. Arithmetic on synthetic supplied numbers only:
no fair value, carrying value, tax basis, accounting standard or posting permission is validated.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.purchase_allocation import purchase_allocation
from gefi_quant.purchase_allocation_stepup import purchase_allocation_stepup
from gefi_quant.purchase_journals import purchase_accounting_journals

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
PRODUCERS = {"purchase-allocation-stepup-1.0.0": purchase_allocation_stepup,
             "purchase-policy-journals-1.0.0": purchase_accounting_journals}


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


def straight_line(value, life, months):
    return [half_even(Fraction(value * min(i, life), life)) - half_even(Fraction(value * min(i - 1, life), life))
            for i in range(1, months + 1)]


class PurchaseStepupJournalDeclarations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.allocation = json.loads((DECLARATIONS / "purchase-allocation-1.0.0.json").read_text())
        cls.declarations, cls.examples, cls.validators = {}, {}, {}
        for name in PRODUCERS:
            cls.declarations[name] = json.loads((DECLARATIONS / f"{name}.json").read_text())
            cls.examples[name] = json.loads((DECLARATIONS / f"{name}-example.json").read_text())
            pair = tuple(Draft202012Validator(cls.declarations[name][k], format_checker=FormatChecker())
                         for k in ("inputSchema", "outputSchema"))
            for validator in pair:
                validator.check_schema(validator.schema)
            cls.validators[name] = pair

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for name, d in self.declarations.items():
            with self.subTest(declaration=name):
                for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations",
                            "inputSchema", "outputSchema", "errors", "proof"):
                    self.assertTrue(d[key], key)
                self.assertEqual((d["proof"], d["capability"], d["experimentId"], d["modelDefinitionId"]),
                                 ("unsupported_complete_workload", "deterministic", "GF-M28",
                                  self.allocation["modelDefinitionId"]))
                self.assertEqual(d["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_producer_bytes_are_the_measured_study_bytes(self):
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        for name, producer_fn in PRODUCERS.items():
            with self.subTest(declaration=name):
                d = self.declarations[name]
                producer, study = d["producer"], d["evidence"]["referenceStudy"]
                self.assertEqual((producer["version"], producer["modelVersionId"]), (name, name.replace(".", "_")))
                self.assertEqual(producer["entry"], f"{producer_fn.__module__}.{producer_fn.__name__}")
                for item in (producer, *producer["dependencies"], study["inputs"], study["observations"],
                             study["testLog"], *d["evidence"]["registeredGfM28"].values()):
                    if isinstance(item, dict):
                        self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"],
                                         item["path"])
                observed = json.loads((PLATFORM / study["observations"]["path"]).read_text())
                self.assertEqual((observed["moduleSha256"], observed["status"], observed["exitCode"]),
                                 (producer["sha256"], "passed", 0))
                self.assertEqual(study["observedModuleSha256"], producer["sha256"])
                plan = plans[study["profile"]]
                self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]), (name, producer["entry"]))
                protocol = json.loads((PLATFORM / "evaluation/gfm_protocols/GF-M28.json").read_text())
                self.assertNotEqual(producer["module"], protocol["engine"])

    def test_dependencies_are_the_import_closure_and_pin_the_allocation_kernel(self):
        for name, d in self.declarations.items():
            with self.subTest(declaration=name):
                producer = d["producer"]
                relative = producer["path"].removeprefix("services/quant-engine/")
                report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                         str(PLATFORM / "services/quant-engine"), relative],
                                        check=True, capture_output=True, text=True).stdout
                closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
                self.assertEqual({x["path"] for x in producer["dependencies"]}, closure)
                pins = {x["path"]: x["sha256"] for x in producer["dependencies"]}
                self.assertEqual(pins[self.allocation["producer"]["path"]], self.allocation["producer"]["sha256"])

    def test_allocation_contract_is_embedded_verbatim(self):
        body = lambda s: {k: v for k, v in s.items() if k != "$schema"}
        stepup = self.declarations["purchase-allocation-stepup-1.0.0"]
        journals = self.declarations["purchase-policy-journals-1.0.0"]
        self.assertEqual(stepup["inputSchema"]["properties"]["allocation"], body(self.allocation["inputSchema"]))
        self.assertEqual(stepup["outputSchema"]["properties"]["purchaseAllocation"], body(self.allocation["outputSchema"]))
        self.assertEqual(journals["inputSchema"]["properties"]["stepup"], body(stepup["inputSchema"]))
        self.assertEqual(journals["outputSchema"]["properties"]["purchaseAccountingStepup"], body(stepup["outputSchema"]))

    def test_frozen_owner_study_cases_replay_and_conform(self):
        for name, producer_fn in PRODUCERS.items():
            inputs, outputs = self.validators[name]
            study = self.declarations[name]["evidence"]["referenceStudy"]
            rows = replay(study["profile"])
            self.assertEqual(len(rows), study["cases"])
            codes = set().union(*(set(v) for k, v in self.declarations[name]["errors"].items() if k != "representation"))
            for row in rows:
                with self.subTest(declaration=name, case=row["id"]):
                    if "errorCode" in row["observed"]:
                        with self.assertRaises(NumericalError) as raised:
                            producer_fn(deepcopy(row["input"]))
                        self.assertEqual(raised.exception.code, row["observed"]["errorCode"])
                        self.assertIn(raised.exception.code, codes)
                        if not self.valid(inputs, row["input"]):
                            self.assertEqual(row["observed"]["errorCode"], "PURCHASE_JOURNAL_POLICY")
                        continue
                    self.assertTrue(self.valid(inputs, row["input"]), list(inputs.iter_errors(row["input"]))[:1])
                    result = producer_fn(deepcopy(row["input"]))
                    self.assertEqual(result, row["observed"])
                    self.assertTrue(self.valid(outputs, result), list(outputs.iter_errors(result))[:1])

    def test_stepup_example_reconciles_with_independent_integers(self):
        name = "purchase-allocation-stepup-1.0.0"
        value, expected = self.examples[name]["input"], self.examples[name]["output"]
        self.assertTrue(self.valid(self.validators[name][0], value))
        self.assertTrue(self.valid(self.validators[name][1], expected))
        self.assertEqual(purchase_allocation_stepup(deepcopy(value)), expected)
        a = value["allocation"]
        book_net = (sum(int(x["bookValueMinor"]) for x in value["bookAssets"])
                    - sum(int(x["bookValueMinor"]) for x in value["bookLiabilities"])
                    - int(value["bookDeferredTaxLiabilityMinor"]))
        self.assertEqual(book_net, int(value["bookEquityMinor"]))  # 60 - 15 - 5 = 40
        fair_net = (sum(int(x["fairValueMinor"]) for x in a["assets"]) - sum(int(x["fairValueMinor"]) for x in a["liabilities"])
                    - int(a["deferredTaxLiabilityMinor"]))  # 100 - 20 - 10 = 70
        measurement = sum(int(a[k]) for k in ("cashConsiderationMinor", "stockFairValueMinor", "contingentFairValueMinor",
                                              "noncontrollingFairValueMinor", "previousInterestFairValueMinor"))
        goodwill = measurement - fair_net  # 170 - 70 = 100
        self.assertEqual((book_net, fair_net - book_net, goodwill), (40, 30, 100))
        self.assertEqual((expected["bookNetIdentifiableMinor"], expected["fairValueNetAdjustmentMinor"],
                          expected["purchaseAllocation"]["goodwillMinor"]), ("40", "30", "100"))
        self.assertEqual(measurement - book_net - (fair_net - book_net) - goodwill, 0)
        months = a["horizonMonths"]
        fair = straight_line(100, 3, months)
        book = straight_line(60, value["bookAssets"][0]["remainingLifeMonths"], months)
        self.assertEqual((fair, book), ([33, 34, 33], [20, 20, 20]))
        cumulative = 0
        for row, f, b in zip(expected["months"], fair, book):
            cumulative += f - b
            self.assertEqual((row["fairValueChargeMinor"], row["standaloneBookChargeMinor"], row["incrementalChargeMinor"],
                              row["cumulativeIncrementalChargeMinor"]), (str(f), str(b), str(f - b), str(cumulative)))
        self.assertEqual(sum(fair) - sum(book) - cumulative, 0)
        self.assertEqual((expected["goodwillBridgeResidualMinor"], expected["chargeBridgeResidualMinor"]), ("0", "0"))
        self.assertEqual(expected["purchaseAllocation"], purchase_allocation(deepcopy(a)))

    def test_journal_example_balances_with_independent_integers(self):
        name = "purchase-policy-journals-1.0.0"
        value, expected = self.examples[name]["input"], self.examples[name]["output"]
        self.assertTrue(self.valid(self.validators[name][0], value))
        self.assertTrue(self.valid(self.validators[name][1], expected))
        self.assertEqual(purchase_accounting_journals(deepcopy(value)), expected)
        s, a = value["stepup"], value["stepup"]["allocation"]
        # Debits: technology step-up 100-60, goodwill 100, eliminated target book equity 40.
        # Credits: debt 20-15, deferred tax 10-5, cash 100, stock 50, contingent 20.
        debits = {"asset:technology": 100 - 60, "goodwill": 100, "eliminate_target_book_equity": int(s["bookEquityMinor"])}
        credits = {"liability:debt": 20 - 15, "deferred_tax_liability": 10 - 5,
                   "cash_consideration": int(a["cashConsiderationMinor"]), "issued_equity": int(a["stockFairValueMinor"]),
                   "contingent_consideration": int(a["contingentFairValueMinor"])}
        self.assertEqual((sum(debits.values()), sum(credits.values())), (180, 180))
        opening = expected["openingAdjustmentJournal"]
        lines = {x["account"]: (int(x["debitMinor"]), int(x["creditMinor"])) for x in opening["lines"]}
        self.assertEqual(lines, {**{k: (v, 0) for k, v in debits.items()}, **{k: (0, v) for k, v in credits.items()}})
        self.assertEqual((opening["debitTotalMinor"], opening["creditTotalMinor"], opening["residualMinor"]),
                         ("180", "180", "0"))
        fees = {j["id"]: j for j in expected["closingExpenseJournals"]}
        self.assertEqual({k: j["debitTotalMinor"] for k, j in fees.items()},
                         {"transaction_expense": a["transactionExpenseMinor"],
                          "financing_expense": value["policy"]["financingFeesMinor"]})
        self.assertEqual([j["incrementalChargeMinor"] for j in expected["incrementalAmortizationJournals"]],
                         ["13", "14", "13"])
        for journal in [opening, *expected["closingExpenseJournals"], *expected["incrementalAmortizationJournals"]]:
            self.assertEqual(sum(int(x["debitMinor"]) for x in journal["lines"]),
                             sum(int(x["creditMinor"]) for x in journal["lines"]))
        self.assertEqual(expected["reviewStatus"], "requires_authorized_accounting_review")

    def test_forged_outputs_fail_the_schemas(self):
        forgeries = []
        good = self.examples["purchase-allocation-stepup-1.0.0"]["output"]
        f = deepcopy(good); f["chargeBridgeResidualMinor"] = "1"; forgeries.append(("purchase-allocation-stepup-1.0.0", f))
        f = deepcopy(good); f["computationStatus"] = "blocked_book_or_purchase_review"; forgeries.append(("purchase-allocation-stepup-1.0.0", f))
        f = deepcopy(good); f["taxTreatment"] = "tax_shield_inferred"; forgeries.append(("purchase-allocation-stepup-1.0.0", f))
        f = deepcopy(good); f["modelVersion"] = "purchase-allocation-1.0.0"; forgeries.append(("purchase-allocation-stepup-1.0.0", f))
        good = self.examples["purchase-policy-journals-1.0.0"]["output"]
        f = deepcopy(good); f["openingAdjustmentJournal"]["residualMinor"] = "1"; forgeries.append(("purchase-policy-journals-1.0.0", f))
        f = deepcopy(good); f["reviewStatus"] = "approved"; forgeries.append(("purchase-policy-journals-1.0.0", f))
        f = deepcopy(good); f["computationStatus"] = "blocked_accounting_policy_required"; forgeries.append(("purchase-policy-journals-1.0.0", f))
        f = deepcopy(good); f["incrementalAmortizationJournals"][0]["lines"][0]["debitMinor"] = "-1"; forgeries.append(("purchase-policy-journals-1.0.0", f))
        for i, (name, forged) in enumerate(forgeries):
            with self.subTest(forgery=i, declaration=name):
                self.assertFalse(self.valid(self.validators[name][1], forged))

    def test_structural_and_producer_only_refusals_map_to_declared_codes(self):
        stepup = self.examples["purchase-allocation-stepup-1.0.0"]["input"]
        journals = self.examples["purchase-policy-journals-1.0.0"]["input"]
        structural = [
            ("purchase-allocation-stepup-1.0.0", lambda v: v.update(comparisonPolicy="inferred")),
            ("purchase-allocation-stepup-1.0.0", lambda v: v["bookAssets"][0].update(remainingLifeMonths=0)),
            ("purchase-policy-journals-1.0.0", lambda v: v["policy"].update(basis="inferred_gaap_or_ifrs")),
            ("purchase-policy-journals-1.0.0", lambda v: v["evidence"][0].update(contentSha256="ABC")),
        ]
        producer_only = [
            ("purchase-allocation-stepup-1.0.0", lambda v: v.update(bookEquityMinor="41"), "TARGET_BOOK_EQUITY_RECONCILIATION"),
            ("purchase-allocation-stepup-1.0.0", lambda v: v["bookAssets"][0].update(id="other"), "BOOK_ASSET_ID"),
            ("purchase-policy-journals-1.0.0", lambda v: v["evidence"][0].update(content=v["evidence"][0]["content"] + " "),
             "EVIDENCE_CONTENT_DIGEST_MISMATCH"),
        ]
        sources = {"purchase-allocation-stepup-1.0.0": stepup, "purchase-policy-journals-1.0.0": journals}
        for i, (name, change) in enumerate(structural):
            with self.subTest(structural=i):
                value = deepcopy(sources[name]); change(value)
                self.assertFalse(self.valid(self.validators[name][0], value))
                with self.assertRaises(NumericalError) as raised:
                    PRODUCERS[name](value)
                codes = set().union(*(set(v) for k, v in self.declarations[name]["errors"].items() if k != "representation"))
                self.assertIn(raised.exception.code, codes)
        for name, change, code in producer_only:
            with self.subTest(code=code):
                value = deepcopy(sources[name]); change(value)
                self.assertTrue(self.valid(self.validators[name][0], value))
                with self.assertRaises(NumericalError) as raised:
                    PRODUCERS[name](value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declarations[name]["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
