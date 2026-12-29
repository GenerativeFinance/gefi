"""GF-M36 declaration held to its engine, frozen study and hand arithmetic (#149). Made-up contracts only."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

from build_conversion_declaration import documents, text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.conversion import convert_instruments  # noqa: E402
from gfm_protocol_versions import load_protocol  # noqa: E402

NAME = "conversion-1.0.0"


def part(numerator, denominator=1):
    return {"numerator": str(numerator), "denominator": str(denominator)}


class ConversionDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.published = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[key])
        cls.input, cls.output = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker()) for key in ("inputSchema", "outputSchema"))
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key != "representation" for code in codes}

    def changed(self, change):
        supplied = deepcopy(self.published["input"])
        change(supplied)
        return supplied

    def run_valid(self, supplied):
        self.input.validate(supplied)
        observed = convert_instruments(deepcopy(supplied))
        self.output.validate(observed)
        return observed

    def refused(self, supplied):
        with self.assertRaises(NumericalError) as error:
            convert_instruments(supplied)
        self.assertIn(error.exception.code, self.codes)
        return error.exception.code

    def test_files_are_what_the_generator_writes(self):
        written = dict(documents())
        self.assertEqual(len(written), 2)
        for file, document in written.items():
            self.assertEqual((DECLARATIONS / file).read_text(), text(document), file)

    def test_engine_protocol_and_study_are_the_registered_ones(self):
        producer, registered = self.declaration["producer"], self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        protocol, digest = load_protocol("GF-M36")
        self.assertEqual((registered["protocol"]["path"], digest), ("evaluation/gfm_protocols/GF-M36.json", registered["protocol"]["sha256"]))
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"], self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        refused = 0
        for case in cases:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    refused += 1
                    self.assertEqual(self.refused(case["input"]), case["observed"]["errorCode"])
                else:
                    self.assertEqual(self.run_valid(case["input"]), case["observed"])
        self.assertEqual((len(cases), refused), (7, 3))

    def test_example_by_hand(self):
        observed = self.run_valid(self.published["input"])
        self.assertEqual(observed, self.published["output"])
        safe, discount, note = observed["instruments"]
        # A year of 8% on $500,000 is $40,000. The cap price is $7.2 million / 8 million = $0.90, below $1.50 less 20%.
        self.assertEqual((note["accruedInterestMinor"], note["conversionAmountMinor"], note["bindingRule"]), ("4000000", "54000000", "cap"))
        self.assertEqual((note["conversionPriceExactMinorPerShare"], note["conversionShares"]), (part(90), part(600000)))
        # $480,000 at $1.20.
        self.assertEqual((discount["conversionShares"], discount["bindingRule"]), (part(400000), "discounted_round"))
        # $1 million at a $10 million cap is a tenth of 8 million + T. T = 0.1 (8 million + T) + 1 million, so T is 2 million.
        self.assertEqual((observed["totalConversionShares"], safe["conversionShares"], safe["conversionPriceExactMinorPerShare"]),
                         (part(2000000), part(1000000), part(100)))
        # $3 million at $1.50 is 2 million new shares, so 12 million in all.
        self.assertEqual((observed["newMoneyShares"], observed["postFinancingShares"]), (part(2000000), part(12000000)))
        self.assertEqual([row["postFinancingOwnership"] for row in (safe, discount, note)], [part(1, 12), part(1, 30), part(1, 20)])
        self.assertEqual((observed["baseOwnership"], observed["newMoneyOwnership"]), (part(2, 3), part(1, 6)))

    def test_a_cap_equal_to_the_discounted_price_is_a_tie(self):
        # $0.90 a share for 8 million shares is $7.2 million. A discount of 40% on $1.50 gives $0.90 as well.
        observed = self.run_valid(self.changed(lambda x: x["instruments"][2].update(discountPpm=400000)))
        self.assertEqual(observed["instruments"][2]["bindingRule"], "cap_discount_tie")

    def test_structural_refusals_agree_between_schema_and_engine(self):
        first = lambda **new: lambda x: x["instruments"][0].update(new)
        note = lambda **new: lambda x: x["instruments"][2].update(new)
        cases = {
            "extra key": lambda x: x.update(extra=1), "missing key": lambda x: x["instruments"][0].pop("capMinor"), "currency": lambda x: x.update(currency="usd"),
            "date": lambda x: x.update(conversionDate="2026-11-31"), "no shares": lambda x: x.update(baseCapitalizationShares="0"),
            "price of zero": lambda x: x["roundPriceExactMinorPerShare"].update(numerator="0"), "money as a number": lambda x: x.update(newInvestmentMinor=1),
            "whole shares": lambda x: x.update(sharePolicy="round_down"), "no contracts": lambda x: x.update(instruments=[]),
            "eleven contracts": lambda x: x.update(instruments=[{**x["instruments"][0], "id": f"s{n}"} for n in range(11)]),
            "id": first(id="a b"), "kind": first(kind="warrant"), "cap of zero": first(capMinor="0"), "nothing lent": first(principalMinor="0"),
            "full discount": first(discountPpm=1000000), "rule": first(conversionRule="unknown"), "cap basis": first(capitalizationPolicy="base_excludes_all_conversions"),
            "interest on a SAFE": first(annualInterestPpm=1), "maturity of a SAFE": first(maturityDate="2027-11-30"), "note without maturity": note(maturityDate=None),
            "day count": note(dayCount="30/360"), "compound interest": note(interestTreatment="compound"),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = self.changed(change)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(supplied)

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        cases = {
            "DUPLICATE_INSTRUMENT": lambda x: x["instruments"].append(x["instruments"][0]),
            "CONVERSION_DATE_ORDER": lambda x: x.update(conversionDate="2025-11-29"),
            "MATURITY_CONVERSION_TERMS_REQUIRED": lambda x: x.update(conversionDate="2027-12-01"),
            "QUALIFIED_FINANCING_NOT_MET": lambda x: x.update(newInvestmentMinor="99999999"),
            # The first contract alone would own every share before the new money.
            "CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION": lambda x: x["instruments"][0].update(capMinor="100000000"),
            "AMOUNT_RANGE": lambda x: x.update(newInvestmentMinor="9999999999999999999"),
        }
        for code, change in cases.items():
            with self.subTest(code=code):
                supplied = self.changed(change)
                self.input.validate(supplied)
                self.assertEqual(self.refused(supplied), code)

    def test_every_code_in_the_engine_is_declared(self):
        raised = set(re.findall(r'NumericalError\(\s*"([A-Z_]+)"', (QUANT / "gefi_quant/conversion.py").read_text()))
        # Two more come from the helpers for ids and day counts.
        self.assertEqual(raised | {"LEDGER_ID", "UNSUPPORTED_DAY_COUNT"}, set(self.declaration["errors"]["conversionCodes"]))


if __name__ == "__main__":
    unittest.main()
