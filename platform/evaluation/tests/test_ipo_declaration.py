"""GF-M30 ipo-1.0.0 declaration held to its measured producer, frozen evidence and hand money (#143).

Arithmetic on public synthetic fixtures only: price points are indicative assumptions, not pricing.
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
from gefi_quant.ipo import ipo

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "ipo-1.0.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


def rational(value: Fraction) -> dict:
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


class IpoDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{ipo.__module__}.{ipo.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"],
                     registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(observed["moduleSha256"], producer["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[registered["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]),
                         (producer["version"], producer["entry"]))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_every_retained_case_conforms_or_is_a_declared_refusal(self):
        registered = self.declaration["evidence"]["registered"]
        replay(registered["profile"])
        observed = json.loads((PLATFORM / registered["observations"]["path"]).read_text())
        self.assertEqual(len(observed["cases"]), 7)
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                self.assertTrue(self.valid(self.inputs, case["input"]))
                if "errorCode" in case["observed"]:
                    self.assertIn(case["observed"]["errorCode"], self.declaration["errors"]["modelCodes"])
                    with self.assertRaises(NumericalError) as raised:
                        ipo(deepcopy(case["input"]))
                    self.assertEqual({"errorCode": raised.exception.code, "field": raised.exception.field},
                                     case["observed"])
                    continue
                self.assertEqual(ipo(deepcopy(case["input"])), case["observed"])
                self.assertTrue(self.valid(self.outputs, case["observed"]))

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(ipo(deepcopy(value)), expected)
        split = Fraction(value["splitNumerator"], value["splitDenominator"])
        converted = [int(s["units"]) * Fraction(s["commonNumerator"], s["commonDenominator"]) * split
                     for s in value["securities"]]
        self.assertEqual(converted, [200, 90])  # 100 x 1 x 2 and 30 x 3/2 x 2
        pre = sum(converted)
        primary = int(value["primaryShares"]) + int(value["extraPrimaryShares"])
        secondary = int(value["secondaryShares"]) + int(value["extraSecondaryShares"])
        self.assertEqual((pre, primary, secondary), (290, 55, 23))
        self.assertEqual((expected["postOfferingCommonShares"], expected["publicOfferedShares"],
                          expected["retainedExistingShares"]), ("345", "78", "267"))
        self.assertEqual(expected["publicOwnership"], rational(Fraction(primary + secondary, pre + primary)))  # 26/115
        self.assertEqual(expected["primaryDilutionFraction"], rational(Fraction(primary, pre + primary)))  # 11/69
        rate = Fraction(value["underwritingFeePpm"], 1_000_000)
        fixed_issuer, fixed_seller = int(value["issuerFixedFeesMinor"]), int(value["sellerFixedFeesMinor"])
        exact_fees = []
        for price, row in zip(value["pricePointsMinor"], expected["priceSensitivity"]):
            price = int(price)
            a, b = primary * price, secondary * price
            af, bf = half_even(a * rate), half_even(b * rate)
            exact_fees += [a * rate, b * rate]
            issuer, seller = a - af - fixed_issuer, b - bf - fixed_seller
            cash = int(value["issuerOpeningCashMinor"]) + issuer
            self.assertEqual(
                (row["primaryGrossMinor"], row["secondaryGrossMinor"], row["issuerUnderwritingMinor"],
                 row["sellerUnderwritingMinor"], row["issuerNetProceedsMinor"], row["sellerNetProceedsMinor"],
                 row["issuerClosingCashMinor"], row["issuerFundingGapMinor"], row["sellerFeeGapMinor"]),
                tuple(str(x) for x in (a, b, af, bf, issuer, seller, cash, max(0, -cash), max(0, -seller))))
            self.assertEqual(row["proceedsResidualMinor"], "0")
        # Ties: 27.5 -> 28 and 11.5 -> 12 round up to even; 38.5 -> 38 rounds down to even.
        self.assertEqual(exact_fees[:3], [Fraction(55, 2), Fraction(23, 2), Fraction(77, 2)])
        self.assertEqual([r["issuerUnderwritingMinor"] for r in expected["priceSensitivity"]], ["28", "38"])
        self.assertEqual([r["sellerUnderwritingMinor"] for r in expected["priceSensitivity"]], ["12", "16"])
        # At price 10 the 300 seller fixed fee exceeds 230 - 12: the row is blocked with a gap of 82; price 14 computes.
        self.assertEqual([(r["computationStatus"], r["sellerFeeGapMinor"]) for r in expected["priceSensitivity"]],
                         [("blocked_fee_funding", "82"), ("computed", "0")])

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["priceSensitivity"][0]["computationStatus"] = "computed"; forgeries.append(f)
        f = deepcopy(good); f["priceSensitivity"][1]["computationStatus"] = "blocked_fee_funding"; forgeries.append(f)
        f = deepcopy(good); f["priceSensitivity"][1]["proceedsResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["shareResidual"] = "-1"; forgeries.append(f)
        f = deepcopy(good); f["pricingStatus"] = "final_offer_price"; forgeries.append(f)
        f = deepcopy(good); f["lockup"]["interpretation"] = "predicted_sale"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["priceSensitivity"][0]["issuerUnderwritingMinor"] = "27.5"; forgeries.append(f)
        f = deepcopy(good); f["preOfferingCommonShares"] = "0"; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["overAllotmentPolicy"] = "borrowed_greenshoe"; cases.append(v)
        v = deepcopy(self.example["input"]); v["securities"][1]["conversionStatus"] = "pending_board_approval"; cases.append(v)
        v = deepcopy(self.example["input"]); v["pricePointsMinor"] = ["0", "14"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["pricePointsMinor"] = []; cases.append(v)
        v = deepcopy(self.example["input"]); v["splitDenominator"] = 0; cases.append(v)
        v = deepcopy(self.example["input"]); v["securities"][0]["id"] = "common stock"; cases.append(v)
        v = deepcopy(self.example["input"]); v["underwritingFeePpm"] = 1_000_001; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    ipo(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["splitNumerator"] = 1
        v["securities"][1]["units"] = "31"  # without the split, 31 x 3/2 = 46.5 is fractional
        expected.append((v, "UNRESOLVED_OR_FRACTIONAL_CONVERSION"))
        v = deepcopy(self.example["input"]); v["pricePointsMinor"] = ["14", "10"]
        expected.append((v, "IPO_PRICE_ORDER"))
        v = deepcopy(self.example["input"]); v["secondaryShares"] = "288"
        expected.append((v, "IPO_SHARE_DOMAIN"))
        v = deepcopy(self.example["input"]); v["lockupExpiryDate"] = "2026-05-31"
        expected.append((v, "IPO_TIMELINE_POLICY"))
        v = deepcopy(self.example["input"]); v["securities"][1]["id"] = "common"
        expected.append((v, "DUPLICATE_SECURITY"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    ipo(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
