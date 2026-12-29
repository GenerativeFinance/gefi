"""GF-M89 implied volatility declaration held to its engine, frozen study and closed-form prices (#201).

Synthetic quotes only: nothing here shows how well it works on market prices.
"""
from copy import deepcopy
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

from build_quote_iv_declaration import documents, text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.quote_iv import quote_iv  # noqa: E402

NAME = "quote-iv-black76-1.0.0"
# Study inputs that the declared form refuses before a run. The program lists such a quote as excluded.
REFUSED_BY_THE_FORM = {"unsupported-contract", "invalid-calendar", "negative-year-fraction-at-expiry"}


def at_the_money(forward, discount, volatility, years):
    """Black's price where strike and forward are equal, in closed form."""
    return discount * forward * math.erf(volatility * math.sqrt(years) / math.sqrt(8))


def difference(left, right, place="result"):
    """The first place where two results differ by more than the last digits that computers round differently."""
    if isinstance(left, dict) and isinstance(right, dict) and left.keys() == right.keys():
        # The digest covers every last digit.
        return next((found for key in left if key != "artifactSha256" and (found := difference(left[key], right[key], f"{place}.{key}"))), None)
    if isinstance(left, list) and isinstance(right, list) and len(left) == len(right):
        return next((found for index, pair in enumerate(zip(left, right)) if (found := difference(*pair, f"{place}[{index}]"))), None)
    if type(left) is float and type(right) is float:
        return None if math.isclose(left, right, rel_tol=1e-12, abs_tol=1e-12) else place
    return None if type(left) is type(right) and left == right else place


class QuoteIvDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.published = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[key])
        cls.input, cls.output = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker()) for key in ("inputSchema", "outputSchema"))
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key != "representation" for code in codes}

    def example(self):
        return deepcopy(self.published["input"])

    def run_valid(self, supplied):
        self.input.validate(supplied)
        observed = quote_iv(deepcopy(supplied))
        self.output.validate(observed)
        return observed

    def refused(self, supplied):
        with self.assertRaises(NumericalError) as error:
            quote_iv(supplied)
        self.assertIn(error.exception.code, self.codes)
        return error.exception.code

    def test_files_are_what_the_generator_writes(self):
        written = dict(documents())
        self.assertEqual(len(written), 2)
        for file, document in written.items():
            if file.endswith("-example.json"):
                self.assertEqual((self.published["input"], difference(self.published["output"], document["output"])), (document["input"], None))
            else:
                self.assertEqual((DECLARATIONS / file).read_text(), text(document))

    def test_engine_protocol_and_study_are_the_registered_ones(self):
        producer, registered = self.declaration["producer"], self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"], self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))

    def test_every_frozen_case_replays_and_conforms(self):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        seen, refused = {}, set()
        for case in cases:
            with self.subTest(case=case["id"]):
                self.assertIsNone(difference(quote_iv(deepcopy(case["input"])), case["observed"]))
                self.output.validate(case["observed"])
                if not self.input.is_valid(case["input"]):
                    refused.add(case["id"])
                status = case["observed"]["computationStatus"]
                seen[status] = seen.get(status, 0) + 1
        self.assertEqual(seen, {"computed_provisional": 15, "unavailable_no_identifiable_quotes": 16, "blocked": 1})
        self.assertEqual(refused, REFUSED_BY_THE_FORM)

    def test_example_by_hand(self):
        observed = self.run_valid(self.example())
        self.assertIsNone(difference(observed, self.published["output"]))
        self.assertEqual(difference(observed, {**observed, "acceptedCount": 3}), "result.acceptedCount")
        self.assertEqual(difference({"a": [0.3]}, {"a": [0.3000001]}), "result.a[0]")
        # 730 days are two years. At the forward price, 0.9 x 50 x erf(0.15) is the price of 30% a year, for call and put alike.
        self.assertAlmostEqual(at_the_money(50, 0.9, 0.3, 2), 7.559818714231, delta=1e-12)
        for row in observed["quotes"][:2]:
            self.assertEqual((row["status"], row["acceptedForCalibration"]), ("converged", True))
            self.assertAlmostEqual(row["impliedVolatility"], 0.3, delta=1e-10)
            # The derivative of that price, and the half spread of 0.01 divided by it.
            vega = 0.9 * 50 * math.sqrt(2 / (2 * math.pi)) * math.exp(-0.0225)
            self.assertAlmostEqual(row["vegaPerAnnualizedVolatility"], vega, delta=1e-8)
            self.assertAlmostEqual(row["linearizedHalfSpreadVolatility"], 0.01 / vega, delta=1e-10)
        self.assertEqual(observed["quotes"][2], {"id": "crossed", "status": "excluded_invalid_quote", "code": "CROSSED_QUOTE", "field": "bid/ask", "acceptedForCalibration": False})
        self.assertEqual((observed["computationStatus"], observed["acceptedCount"], observed["excludedCount"]), ("computed_with_exclusions", 2, 1))
        self.assertEqual([check["matched"] for check in observed["parityChecks"]], [True])

    def test_volatilities_come_back_from_closed_form_prices(self):
        for volatility in (0.05, 0.2, 0.75, 1.5):
            for discount in ("1", "0.8"):
                price = f"{at_the_money(100, float(discount), volatility, 2):.12f}"
                supplied = self.example()
                supplied["quotes"] = [{**supplied["quotes"][0], "forward": "100", "strike": "100", "discountFactor": discount, "bid": price, "ask": price}]
                with self.subTest(volatility=volatility, discount=discount):
                    self.assertAlmostEqual(self.run_valid(supplied)["quotes"][0]["impliedVolatility"], volatility, delta=1e-9)

    def test_an_excluded_quote_never_has_a_volatility(self):
        def with_first(**changes):
            supplied = self.example()
            supplied["quotes"][0].update(changes)
            return self.run_valid(supplied)["quotes"]
        self.assertEqual(with_first(yearFraction="1.9")[0]["code"], "DAY_COUNT_MISMATCH")
        self.assertEqual(with_first(expiryDate="2024-12-31", yearFraction="0")[0]["code"], "EXPIRY_BEFORE_VALUATION")
        self.assertEqual(with_first(forward="60")[0]["code"], "ASK_BELOW_INTRINSIC_BOUND")
        self.assertEqual([row["status"] for row in with_first(forward="51")[:2]], ["inconsistent_tenor_market_context"] * 2)
        self.assertEqual([row["status"] for row in with_first(bid="8", ask="8.1")[:2]], ["put_call_spread_parity_failed"] * 2)
        self.assertEqual([row["status"] for row in with_first(optionType="put")[:2]], ["duplicate_contract_quote"] * 2)
        few = self.example()
        few["solver"]["maxIterations"] = 3
        rows = self.run_valid(few)
        self.assertEqual((rows["computationStatus"], rows["quotes"][0]["status"], rows["quotes"][0]["impliedVolatility"]),
                         ("unavailable_no_identifiable_quotes", "iteration_limit", None))
        self.assertFalse(self.output.is_valid({**rows, "quotes": [{**rows["quotes"][0], "impliedVolatility": 0.3}]}))

    def test_structural_refusals_agree_between_schema_and_engine(self):
        cases = {
            "extra key": lambda x: x.update(extra=1), "missing key": lambda x: x.pop("solver"), "currency": lambda x: x.update(currency="usd"),
            "style": lambda x: x.update(pricingConvention="american"), "day count": lambda x: x.update(dayCount="30/360"), "no quotes": lambda x: x.update(quotes=[]),
            "steps": lambda x: x["solver"].update(maxIterations=129), "zero tolerance": lambda x: x["solver"].update(priceTolerance="0"),
            "assurance": lambda x: x.update(requestedAssurance="full"), "too many": lambda x: x.update(quotes=x["quotes"] * 30),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = self.example()
                change(supplied)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(supplied)

    def test_refusals_beyond_the_form_are_declared_codes(self):
        for change, code in ((lambda x: x["quotes"].append(x["quotes"][0]), "DUPLICATE_QUOTE_ID"), (lambda x: x["solver"].update(maxVolatility="6"), "SOLVER_DOMAIN"),
                             (lambda x: x["solver"].update(priceTolerance="0.1"), "SOLVER_TOLERANCE")):
            supplied = self.example()
            change(supplied)
            self.input.validate(supplied)
            self.assertEqual(self.refused(supplied), code)

    def test_every_code_in_the_engine_is_declared(self):
        raised = set(re.findall(r'NumericalError\("([A-Z_]+)"', (QUANT / "gefi_quant/quote_iv.py").read_text()))
        self.assertEqual(raised - self.codes, set())
        self.assertEqual(raised, set().union(*(self.declaration["errors"][key] for key in ("quoteIvCodes", "excludedQuoteCodes", "arithmeticGuardCodes"))) | {"INPUT_FIELDS"})


if __name__ == "__main__":
    unittest.main()
