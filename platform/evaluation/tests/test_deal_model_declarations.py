"""GF-M21, GF-M22 and GF-M23 declarations held to their engines, frozen studies and hand arithmetic (#134, #135, #136).

Arithmetic on public synthetic fixtures only: no synergy, fair value, exit value or return is validated.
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

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

from build_deal_model_declarations import documents, text  # noqa: E402
from gefi_quant.accretion_dilution import accretion_dilution  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.lbo import lbo  # noqa: E402
from gefi_quant.merger import merger  # noqa: E402

RUN = {"merger-1.0.0": merger, "accretion-dilution-1.0.0": accretion_dilution, "lbo-1.0.0": lbo}
# Per frozen study: computed cases, blocked cases and refusals.
CASES = {"merger-1.0.0": (4, 2, 3), "accretion-dilution-1.0.0": (6, 1, 1), "lbo-1.0.0": (4, 1, 2)}


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class DealModelDeclarations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declarations = {name: json.loads((DECLARATIONS / f"{name}.json").read_text()) for name in RUN}
        cls.examples = {name: json.loads((DECLARATIONS / f"{name}-example.json").read_text()) for name in RUN}
        cls.validators = {}
        for name, declaration in cls.declarations.items():
            for key in ("inputSchema", "outputSchema"):
                Draft202012Validator.check_schema(declaration[key])
                cls.validators[name, key] = Draft202012Validator(declaration[key], format_checker=FormatChecker())

    def valid(self, name, key, value):
        return self.validators[name, key].is_valid(value)

    def codes(self, name):
        return {code for key, codes in self.declarations[name]["errors"].items() if key != "representation" for code in codes}

    def refused(self, name, supplied):
        with self.assertRaises(NumericalError) as error:
            RUN[name](supplied)
        self.assertIn(error.exception.code, self.codes(name))
        return error.exception.code

    def example(self, name):
        return deepcopy(self.examples[name]["input"])

    def test_files_are_what_the_generator_writes(self):
        written = dict(documents())
        self.assertEqual(len(written), 6)
        for file, document in written.items():
            with self.subTest(file=file):
                self.assertEqual((DECLARATIONS / file).read_text(), text(document))

    def test_engine_protocol_and_study_are_the_registered_ones(self):
        plans = json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())
        for name, declaration in self.declarations.items():
            producer, registered = declaration["producer"], declaration["evidence"]["registered"]
            with self.subTest(model=name):
                for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
                    self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
                protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
                self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                                 (declaration["experimentId"], declaration["modelDefinitionId"], producer["module"], declaration["issue"]))
                self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                                 (registered["profile"], registered["inputs"]["sha256"]))
                plan = next(p for p in (plans if isinstance(plans, list) else plans["plans"]) if p["id"] == registered["profile"])
                self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]), (producer["version"], producer["entry"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        for name, run in RUN.items():
            path = PLATFORM / self.declarations[name]["evidence"]["registered"]["observations"]["path"]
            seen = [0, 0, 0]
            for case in json.loads(path.read_text())["cases"]:
                with self.subTest(model=name, case=case["id"]):
                    if "errorCode" in case["observed"]:
                        self.assertFalse(self.valid(name, "inputSchema", case["input"]) and case["id"] not in PRODUCER_ONLY)
                        self.assertEqual(self.refused(name, case["input"]), case["observed"]["errorCode"])
                        seen[2] += 1
                        continue
                    self.validators[name, "inputSchema"].validate(case["input"])
                    self.validators[name, "outputSchema"].validate(case["observed"])
                    self.assertEqual(run(deepcopy(case["input"])), case["observed"])
                    seen[case["observed"]["computationStatus"].startswith("blocked")] += 1
            self.assertEqual(tuple(seen), CASES[name], name)

    def test_examples_conform_and_replay(self):
        for name, run in RUN.items():
            with self.subTest(model=name):
                supplied = self.example(name)
                self.validators[name, "inputSchema"].validate(supplied)
                self.validators[name, "outputSchema"].validate(self.examples[name]["output"])
                self.assertEqual(run(supplied), self.examples[name]["output"])
                self.assertEqual(supplied, self.examples[name]["input"])

    def test_merger_example_by_hand(self):
        observed = self.examples["merger-1.0.0"]["output"]
        # The deal closes on day 180 of 360. Uses are 5000 cash and 120 + 60 fees; sources are 4000 new debt and 1200 cash.
        self.assertEqual(exact(observed["ownedPeriodFraction"]), Fraction(1, 2))
        self.assertEqual((observed["cashUsesMinor"], observed["sourcesMinor"], observed["retainedFinancingCashMinor"]), ("5180", "5200", "20"))
        # Goodwill: 10300 paid, less 7200 assets net of 2500 liabilities and 200 deferred tax.
        self.assertEqual(observed["purchaseAllocation"]["goodwillMinor"], "5800")
        self.assertEqual(observed["closingBalanceSheet"], {
            "cashMinor": str(9000 - 1200 + 20 + 800), "otherAssetsMinor": str(21000 + 6400 + 5800),
            "debtMinor": str(8000 + 4000 + 1500), "otherLiabilitiesMinor": str(2000 + 1000 + 200 + 300),
            "equityMinor": str(20000 + 5000 - 180), "residualMinor": "0"})
        # 5000 of stock at 25 is 200 shares, outstanding for half the period.
        self.assertEqual(exact(observed["weightedAverageUnitsExact"]), 1000 + 100)
        # Halves of 900 income, 400 synergy, 160 amortization, 200 interest and 12 lost yield, then 180 of fees.
        self.assertEqual(observed["proFormaNetIncomeMinor"], str(3000 + 450 + 200 - 80 - 100 - 6 - 180))
        self.assertEqual(exact(observed["proFormaOperatingCashFlowExactMinor"]), 3600 + 550 + 200 - 100 - 6 - 180)

    def test_accretion_example_by_hand(self):
        observed = self.examples["accretion-dilution-1.0.0"]["output"]
        eps = observed["eps"]
        self.assertEqual((exact(eps["standalone"]), exact(eps["proForma"])), (Fraction(3000, 1000), Fraction(3284, 1100)))
        self.assertEqual(exact(eps["relativeChange"]), Fraction(3284, 3300) - 1)
        # Equal earnings per share need 3300, so 16 more. Only half a year of synergy counts, so 32 more over a full one.
        self.assertEqual(exact(observed["breakEvenFullPeriodAfterTaxSynergyMinor"]), 400 + 32)
        supplied = self.example("accretion-dilution-1.0.0")
        supplied["transaction"]["fullPeriodAfterTaxSynergyMinor"] = "432"
        self.assertEqual(exact(accretion_dilution(supplied)["eps"]["absoluteChange"]), 0)

    def test_lbo_example_by_hand(self):
        observed = self.examples["lbo-1.0.0"]["output"]
        rows = [period["facilities"][0] for period in observed["debtSchedule"]["periods"]]
        # 5% on 6000 and then 5000; 500 is scheduled and the cash left above 200 goes to the loan.
        self.assertEqual([(r["interestPaidMinor"], r["mandatoryPrincipalPaidMinor"], r["sweepPrincipalPaidMinor"], r["closingPrincipalMinor"])
                          for r in rows], [("300", "500", "500", "5000"), ("250", "500", "500", "4000")])
        # 11000 value and 200 cash, less 200 costs and 4000 debt.
        self.assertEqual(observed["equityProceedsMinor"], "7000")
        self.assertEqual(exact(observed["moic"]), Fraction(7, 4))
        # Two years of 365 days: the rate is the square root of 7/4, less one.
        self.assertAlmostEqual(observed["irr"]["annualRate"], 1.75 ** 0.5 - 1, delta=1e-11)
        self.assertEqual([exact(x) for x in observed["debtServiceCoverage"]], [Fraction(1300, 800), Fraction(1250, 750)])

    def test_blocked_results_carry_no_numbers(self):
        unfunded = self.example("merger-1.0.0")
        unfunded["newDebtMinor"] = "3000"
        bargain = self.example("merger-1.0.0")
        bargain["allocation"]["cashConsiderationMinor"] = "1000"
        bargain["allocation"]["stockFairValueMinor"] = "0"
        unresolved = self.example("merger-1.0.0")
        unresolved["allocation"]["assets"][1]["fairValueMinor"] = None
        for supplied, status in ((unfunded, "blocked_insufficient_funding"), (bargain, "blocked_purchase_accounting_review"),
                                 (unresolved, "blocked_purchase_accounting_review")):
            for name, value in (("merger-1.0.0", supplied), ("accretion-dilution-1.0.0", {"transaction": supplied})):
                with self.subTest(model=name, status=status):
                    self.validators[name, "inputSchema"].validate(value)
                    observed = RUN[name](deepcopy(value))
                    self.validators[name, "outputSchema"].validate(observed)
                    self.assertEqual(observed["computationStatus"], status)
                    self.assertIsNone(observed["closingBalanceSheet" if name == "merger-1.0.0" else "eps"])
                    self.assertFalse(self.valid(name, "outputSchema", {**observed, "computationStatus": "computed_provisional"}))
        entry = self.example("lbo-1.0.0")
        entry["equityInvestmentMinor"] = "3999"
        starved = self.example("lbo-1.0.0")
        starved["debt"]["periods"][1]["operatingCashFlowMinor"] = "0"
        for supplied, status in ((entry, "blocked_entry_funding"), (starved, "blocked_debt_funding")):
            with self.subTest(status=status):
                self.validators["lbo-1.0.0", "inputSchema"].validate(supplied)
                observed = lbo(supplied)
                self.validators["lbo-1.0.0", "outputSchema"].validate(observed)
                self.assertEqual((observed["computationStatus"], observed["equityProceedsMinor"], observed["irr"]), (status, None, None))
                self.assertFalse(self.valid("lbo-1.0.0", "outputSchema", {**observed, "computationStatus": "computed"}))

    def test_undefined_figures_are_declared_as_undefined(self):
        for income, status in (("0", "undefined_zero_baseline"), ("-500", "undefined_negative_baseline")):
            supplied = self.example("accretion-dilution-1.0.0")
            supplied["transaction"]["buyer"]["fullPeriodNetIncomeMinor"] = income
            observed = accretion_dilution(supplied)
            self.validators["accretion-dilution-1.0.0", "outputSchema"].validate(observed)
            self.assertEqual((observed["eps"]["relativeChange"], observed["eps"]["relativeChangeStatus"]), (None, status))
        worthless = self.example("lbo-1.0.0")
        worthless["exitEnterpriseValueMinor"] = "0"
        free = self.example("lbo-1.0.0")
        free.update(equityInvestmentMinor="0", entryEnterpriseValueMinor="5600")
        for supplied, proceeds, moic, solvency in ((worthless, "0", Fraction(0), "insolvent"), (free, "7000", None, "covered")):
            with self.subTest(solvency=solvency):
                observed = lbo(supplied)
                self.validators["lbo-1.0.0", "outputSchema"].validate(observed)
                self.assertEqual((observed["equityProceedsMinor"], observed["solvencyStatus"], observed["irr"]["status"]),
                                 (proceeds, solvency, "undefined"))
                self.assertEqual(observed["moic"] and exact(observed["moic"]), moic)

    def test_structural_refusals_agree_between_schema_and_engine(self):
        def changed(name, change):
            supplied = self.example(name)
            change(supplied)
            return name, supplied

        deal, buyout = "merger-1.0.0", "lbo-1.0.0"
        cases = {
            "extra key": changed(deal, lambda x: x.update(extra="0")),
            "missing key": changed(deal, lambda x: x.pop("newDebtMinor")),
            "number for money": changed(deal, lambda x: x.update(newDebtMinor=4000)),
            "negative debt": changed(deal, lambda x: x.update(newDebtMinor="-1")),
            "no buyer units": changed(deal, lambda x: x["buyer"].update(units="0")),
            "no unit price": changed(deal, lambda x: x["buyer"].update(unitPriceNumerator="0")),
            "rate above one": changed(deal, lambda x: x.update(afterTaxCashYieldPpmPerPeriod=1000001)),
            "policy": changed(deal, lambda x: x.update(transactionPolicy="pooling")),
            "stake held by others": changed(deal, lambda x: x["allocation"].update(noncontrollingFairValueMinor="1")),
            "earlier stake": changed(deal, lambda x: x["allocation"].update(previousInterestFairValueMinor="1")),
            "item named twice": changed(deal, lambda x: x.update(cashAssetIds=["cash", "cash"])),
            "impossible date": changed(deal, lambda x: x.update(closingDate="2027-02-29")),
            "bare transaction": ("accretion-dilution-1.0.0", self.example(deal)),
            "no exit period": changed(buyout, lambda x: x.update(exitPeriodCount=0)),
            "exit count as text": changed(buyout, lambda x: x.update(exitPeriodCount="2")),
            "negative equity": changed(buyout, lambda x: x.update(equityInvestmentMinor="-1")),
            "interest owed at entry": changed(buyout, lambda x: x["debt"]["facilities"][0].update(openingUnpaidInterestMinor="1")),
            "buyout policy": changed(buyout, lambda x: x.update(transactionPolicy="dividends")),
        }
        for label, (name, supplied) in cases.items():
            with self.subTest(case=label):
                self.assertFalse(self.valid(name, "inputSchema", supplied))
                self.refused(name, supplied)

    def test_refusals_only_the_engine_can_make_are_declared(self):
        def changed(name, change):
            supplied = self.example(name)
            change(supplied)
            return name, supplied

        deal, buyout = "merger-1.0.0", "lbo-1.0.0"
        for code, (name, supplied) in {
            "STANDALONE_BALANCE_SHEET": changed(deal, lambda x: x["buyer"].update(equityMinor="19999")),
            "ALLOCATION_CONTEXT": changed(deal, lambda x: x["allocation"].update(currency="USD")),
            "ALLOCATION_ITEM_CLASSIFICATION": changed(deal, lambda x: x.update(debtLiabilityIds=["bond"])),
            "EXISTING_CASH_EXCEEDED": changed(deal, lambda x: x.update(existingCashUseMinor="9001")),
            "MERGER_PERIOD_POLICY": changed(deal, lambda x: x.update(closingDate="2027-12-27")),
            "DUPLICATE_ALLOCATION_ITEM": changed(deal, lambda x: x["allocation"]["liabilities"][0].update(id="cash")),
            "EXIT_PERIOD": changed(buyout, lambda x: x.update(exitPeriodCount=3)),
            "NONCONTIGUOUS_PERIODS": changed(buyout, lambda x: x["debt"]["periods"][1].update(startDate="2026-01-02")),
        }.items():
            with self.subTest(code=code):
                self.validators[name, "inputSchema"].validate(supplied)
                self.assertEqual(self.refused(name, supplied), code)

    def test_dependencies_are_the_import_closure(self):
        paths = [d["producer"]["path"].removeprefix("services/quant-engine/") for d in self.declarations.values()]
        report = json.loads(subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), *paths],
                                           check=True, capture_output=True, text=True).stdout)
        for path, declaration in zip(paths, self.declarations.values()):
            self.assertEqual({item["path"] for item in declaration["producer"]["dependencies"]},
                             {f"services/quant-engine/{x}" for x in report[path]})


# Frozen refusals that the input schema cannot express.
PRODUCER_ONLY = {"existing-cash-exceeded", "unbalanced-buyer", "exit-beyond-periods"}

if __name__ == "__main__":
    unittest.main()
