"""GF-M20 version declaration conformance and pull-request numerical invariants (#133).

The declaration (declarations/real-options-1.0.0.json) is what a registry version of real-options-1.0.0 binds as its
configuration. These tests hold it to the producer over the frozen reference population. In PR CI they also check:
- a known exercise decision;
- the flexible policy against the same restricted policy, and every-step exercise against terminal-only exercise;
- zero-volatility limits against their closed forms;
- byte-identical re-execution;
- an exact replay of the published worked example.

Numerical agreement only: no predictive or investment-utility claim.
"""
from copy import deepcopy
import hashlib
import json
from math import erf, exp, log, sqrt
from pathlib import Path
import unittest

import jsonschema

from gefi_quant.cash import NumericalError
from gefi_quant.real_options import real_options

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARATION = json.loads((ENGINE / "declarations" / "real-options-1.0.0.json").read_text())
STUDY = json.loads((ENGINE / "tests" / "reference_studies" / "real-options-2026-12-04-inputs.json").read_text())
EXAMPLE_PATH = PLATFORM / "docs" / "financial" / "examples" / "gfm20-worked-example.json"
EXAMPLE = json.loads(EXAMPLE_PATH.read_text())
CASES = {case["id"]: case["input"] for case in EXAMPLE["cases"]}


def validator(schema):
    jsonschema.Draft202012Validator.check_schema(schema)
    return jsonschema.Draft202012Validator(schema)


INPUT = validator(DECLARATION["inputSchema"])
OUTPUT = validator(DECLARATION["outputSchema"])


def rejected(case):
    return any(check["path"] == "errorCode" for check in case["checks"])


def code_of(config):
    try:
        real_options(config)
    except NumericalError as error:
        return error.code
    return None


def normal(x):
    return 0.5 * (1 + erf(x / sqrt(2)))


def black_scholes_call(spot, strike, rate, vol, years):
    d1 = (log(spot / strike) + (rate + vol * vol / 2) * years) / (vol * sqrt(years))
    return spot * normal(d1) - strike * exp(-rate * years) * normal(d1 - vol * sqrt(years))


class DeclarationIdentityTests(unittest.TestCase):
    def test_declaration_names_the_producer_and_registered_evidence(self):
        producer = DECLARATION["producer"]
        self.assertEqual((DECLARATION["modelDefinitionId"], DECLARATION["experimentId"]), ("model-real-options-valuation", "GF-M20"))
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        self.assertTrue((PLATFORM / producer["path"]).is_file())
        self.assertEqual(f"gefi_quant.{STUDY['module']}.{STUDY['entry']}", producer["entry"])
        self.assertEqual(real_options(CASES["known-exercise-abandon"])["modelVersion"], producer["version"])
        evidence = DECLARATION["evidence"]
        protocol_bytes = (PLATFORM / evidence["protocol"]).read_bytes()
        self.assertEqual(hashlib.sha256(protocol_bytes).hexdigest(), evidence["protocolSha256"])
        protocol = json.loads(protocol_bytes)
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"]),
                         ("GF-M20", DECLARATION["modelDefinitionId"], producer["module"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (evidence["referenceStudy"], evidence["referenceStudyInputSha256"]))

    def test_declaration_states_every_required_property(self):
        for key in ("inputSchema", "outputSchema", "units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "errors"):
            self.assertTrue(DECLARATION[key], key)


class SchemaConformanceTests(unittest.TestCase):
    def test_every_computed_reference_input_and_output_conforms(self):
        computed = [case for case in STUDY["cases"] if not rejected(case)]
        self.assertEqual(len(computed), 7)
        for case in computed + [{"id": key, "input": value} for key, value in CASES.items()]:
            with self.subTest(case=case["id"]):
                self.assertEqual(list(INPUT.iter_errors(case["input"])), [])
                self.assertEqual(list(OUTPUT.iter_errors(real_options(case["input"]))), [])

    def test_every_reference_rejection_uses_a_declared_code(self):
        cases = [case for case in STUDY["cases"] if rejected(case)]
        self.assertEqual(len(cases), 3)
        for case in cases:
            expected = next(check["expected"] for check in case["checks"] if check["path"] == "errorCode")
            self.assertEqual(code_of(case["input"]), expected)
            self.assertIn(expected, DECLARATION["errors"])

    def test_each_declared_error_is_reachable(self):
        def change(**updates):
            config = deepcopy(CASES["known-exercise-abandon"])
            for key, value in updates.items():
                if value is None:
                    config.pop(key)
                else:
                    config[key] = value
            return config

        cases = {
            "INPUT_FIELDS": change(steps=None),
            "INVALID_AMOUNT": change(assetValueMinor=10000),
            "NEGATIVE_DOMAIN": change(salvageMinor="-1"),
            "INVALID_INTEGER": change(steps=513),
            "INVALID_CURRENCY": change(currency="US"),
            "INVALID_DATE": change(expiryDate="2027-13-01"),
            "REAL_OPTION_DOMAIN_POLICY": change(pricingMeasure="physical"),
            "AMBIGUOUS_ACTION_TERMS": change(exerciseCostMinor="1"),
            "CRR_NO_ARBITRAGE_GRID_REQUIRED": change(annualVolatilityPpm=10000, steps=1),
        }
        self.assertEqual(sorted([*cases, "OPTION_NUMERICAL_RANGE"]), sorted(DECLARATION["errors"]))
        for code, config in cases.items():
            with self.subTest(code=code):
                self.assertEqual(code_of(config), code)
        for code in ("INPUT_FIELDS", "INVALID_AMOUNT", "NEGATIVE_DOMAIN", "INVALID_INTEGER", "INVALID_CURRENCY", "REAL_OPTION_DOMAIN_POLICY"):
            with self.subTest(schema=code):
                self.assertNotEqual(list(INPUT.iter_errors(cases[code])), [])


    def test_numerical_range_guard_is_unreachable_within_declared_bounds(self):
        self.assertIn("OPTION_NUMERICAL_RANGE", DECLARATION["errorNotes"])
        bounds = DECLARATION["inputSchema"]["properties"]
        vol = bounds["annualVolatilityPpm"]["maximum"] / 1e6
        steps = bounds["steps"]["maximum"]
        years = 3650 / 365
        # Largest node: asset x up^steps with up = exp(vol sqrt(T / steps)); binary64 overflows near exp(709).
        self.assertLess(log(1e9) + vol * sqrt(years * steps) + log(10), 709)
        extreme = dict(CASES["known-exercise-abandon"], assetValueMinor="1000000000", salvageMinor="1000000000",
                       annualVolatilityPpm=2000000, steps=512, expiryDate="2035-12-30")
        self.assertIsNone(code_of(extreme))


class NumericalAcceptanceTests(unittest.TestCase):
    def test_known_exercise_decision(self):
        # Salvage 150.00 for a project worth 100.00 at a positive rate: abandoning now is optimal at every node of the
        # root, so the option is worth exactly salvage - value and the root action is abandon.
        out = real_options(CASES["known-exercise-abandon"])
        self.assertEqual((out["rootAction"], out["optionValueMinor"]), ("abandon", 5000.0))
        self.assertEqual((out["restrictedPolicyValueMinor"], out["flexiblePolicyValueMinor"]), (10000.0, 15000.0))
        self.assertEqual(out["decisionBoundary"][0]["minimumExerciseStateMinor"], 10000.0)

    def test_flexible_value_against_the_same_restricted_policy(self):
        terminal = real_options(CASES["restricted-policy-expand"])
        every = real_options(dict(CASES["restricted-policy-expand"], exercisePolicy="every_lattice_step"))
        self.assertEqual(terminal["restrictedPolicyValueMinor"], 10000.0)
        self.assertEqual(terminal["restrictedComparisonStatus"], "comparable")
        self.assertAlmostEqual(terminal["incrementalFlexibilityMinor"], terminal["flexiblePolicyValueMinor"] - 10000.0, places=9)
        # Expansion payoff 0.3 max(0, V - 6,666.67): with no yield, early expansion is never optimal, so every-step
        # exercise equals terminal-only exercise, and both approach 0.3 x the Black-Scholes call.
        self.assertEqual(every["optionValueMinor"], terminal["optionValueMinor"])
        closed = 0.3 * black_scholes_call(10000, 2000 / 0.3, 0.05, 0.25, 1.0)
        self.assertLess(abs(terminal["optionValueMinor"] - closed), 0.1)

    def test_flexibility_never_negative_and_every_step_dominates_terminal_only(self):
        for case in STUDY["cases"]:
            if rejected(case):
                continue
            for policy in ("terminal_only", "every_lattice_step"):
                config = dict(case["input"], exercisePolicy=policy)
                with self.subTest(case=case["id"], policy=policy):
                    out = real_options(config)
                    if out["incrementalFlexibilityMinor"] is not None:
                        self.assertGreaterEqual(out["incrementalFlexibilityMinor"], -1e-9)
                    self.assertGreaterEqual(out["flexiblePolicyValueMinor"] - out["restrictedPolicyValueMinor"], -1e-9)
            terminal = real_options(dict(case["input"], exercisePolicy="terminal_only"))
            every = real_options(dict(case["input"], exercisePolicy="every_lattice_step"))
            self.assertGreaterEqual(every["optionValueMinor"] - terminal["optionValueMinor"], -1e-9, case["id"])

    def test_zero_volatility_limit_matches_closed_form(self):
        out = real_options(CASES["zero-volatility-delay"])
        self.assertEqual((out["method"], out["riskNeutralUpWeight"], out["rootAction"]), ("deterministic_zero_volatility_limit", None, "continue"))
        # Invest 100.00 at expiry in a project that grows at r: e^-r (100 e^r - 100) = 100 (1 - e^-0.05).
        self.assertAlmostEqual(out["optionValueMinor"], 10000 * (1 - exp(-0.05)), places=9)
        self.assertEqual((out["restrictedComparisonStatus"], out["incrementalFlexibilityMinor"]), ("initial_exercise_not_in_terminal_only_policy", None))
        every = real_options(dict(CASES["zero-volatility-delay"], exercisePolicy="every_lattice_step"))
        # With exercise allowed now, the restricted policy (invest now) is worth max(0, 100 - 100) = 0, so the whole
        # value is flexibility, and the best date is still expiry.
        self.assertAlmostEqual(every["incrementalFlexibilityMinor"], 10000 * (1 - exp(-0.05)), places=9)
        self.assertEqual(every["decisionBoundary"][0]["step"], 1)

    def test_reexecution_is_byte_identical_and_leaves_inputs_unchanged(self):
        for case in [c for c in STUDY["cases"] if not rejected(c)] + [{"id": k, "input": v} for k, v in CASES.items()]:
            before = json.dumps(case["input"], sort_keys=True)
            first = json.dumps(real_options(case["input"]), sort_keys=True)
            self.assertEqual(json.dumps(real_options(deepcopy(case["input"])), sort_keys=True), first, case["id"])
            self.assertEqual(json.dumps(case["input"], sort_keys=True), before, case["id"])


class WorkedExampleTests(unittest.TestCase):
    def test_published_outputs_replay_exactly(self):
        for case in EXAMPLE["cases"]:
            with self.subTest(case=case["id"]):
                self.assertEqual(real_options(case["input"]), case["output"])


if __name__ == "__main__":
    unittest.main()
