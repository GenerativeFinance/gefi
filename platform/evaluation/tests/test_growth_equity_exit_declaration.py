"""GF-M29 growth-equity-exit-1.0.0 declaration: pins, schemas, replay, hand-derived bridges and refusals."""
import ast
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.growth_equity_exit import VERSION, growth_equity_exit_scenarios  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def variant(mutate):
    config = copy.deepcopy(EXAMPLE["input"])
    mutate(config)
    return config


def half_even(value):
    value = Fraction(value)
    floor = value.numerator // value.denominator
    rest = value - floor
    return floor + (1 if rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2) else 0)


class GrowthEquityExitDeclaration(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = growth_equity_exit_scenarios(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((result["experimentStatus"], result["computationStatus"]), ("not_run", "computed_provisional"))

    def test_producer_pins_are_the_complete_import_closure(self):
        producer = DECLARATION["producer"]
        pins = {p["path"]: p["sha256"] for p in [producer, *producer["dependencies"]]}
        visited = set()

        def walk(name):
            path = f"services/quant-engine/gefi_quant/{name}.py"
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1 and node.module:
                    walk(node.module.split(".")[0])

        walk("growth_equity_exit")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_reference_study_is_measured_at_the_declared_bytes(self):
        study = DECLARATION["evidence"]["referenceStudy"]
        self.assertEqual(sha(study["observations"]["path"]), study["observations"]["sha256"])
        recorded = json.loads((ROOT / study["observations"]["path"]).read_bytes())
        self.assertEqual(recorded["profile"], study["profile"])
        for source in study["studySources"]:
            with self.subTest(source["path"]):
                self.assertEqual(sha(source["path"]), source["sha256"])
        producer = DECLARATION["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, study["studySources"])
        self.assertEqual(growth_equity_exit_scenarios(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], EXAMPLE["input"])

    def test_registered_protocol_does_not_cover_this_producer(self):
        protocol = DECLARATION["evidence"]["registeredGfM29"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertEqual(json.loads((ROOT / protocol["path"]).read_bytes())["engine"], "gefi_quant.growth_equity")
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_hand_derived_bridges_match_the_stated_expectations(self):
        config = EXAMPLE["input"]
        expected = DECLARATION["evidence"]["referenceStudy"]["expectedMinor"]
        result = EXAMPLE["output"]["cases"]
        for label, scenario in config["cases"].items():
            with self.subTest(label):
                revenue = int(config["openingRevenueMinor"])
                for step in scenario["revenueSteps"]:
                    revenue = half_even(Fraction(revenue * (1_000_000 + step["growthPerStepPpm"]), 1_000_000))
                ebitda = revenue * Fraction(scenario["ebitdaMarginPpm"], 1_000_000)
                self.assertGreaterEqual(ebitda, 0)
                enterprise = half_even(ebitda * Fraction(scenario["exitMultiple"]))
                equity = (enterprise + int(scenario["availableCashMinor"]) - int(scenario["grossDebtMinor"])
                          - int(scenario["otherDebtLikeClaimsMinor"]) - int(scenario["exitFeesMinor"]))
                bridge = result[label]["bridge"]
                self.assertEqual(str(enterprise), expected[label]["ev"])
                self.assertEqual(str(equity), expected[label]["equity"])
                self.assertEqual(bridge["enterpriseValueMinor"], str(enterprise))
                self.assertEqual(bridge["signedEquityMinor"], str(equity))
                self.assertEqual(bridge["distributableEquityMinor"], str(max(0, equity)))
                self.assertEqual(bridge["uncoveredSeniorClaimsMinor"], str(max(0, -equity)))
                self.assertEqual(result[label]["transaction"]["investorExitProceedsMinor"], expected[label]["payout"])
        # Base 1200 -> EV 1200, equity 1100; upside 1500 -> EV 2250, equity 2150; downside 500 -> EV 500, equity -50.
        self.assertEqual(result["downside"]["bridge"]["uncoveredSeniorClaimsMinor"], "50")
        self.assertEqual(sum(c["drawCount"] for c in result.values()), config["draws"])
        self.assertEqual(EXAMPLE["output"]["knownLossWeightPpm"], config["cases"]["downside"]["weightPpm"])

    def test_blocked_and_unavailable_states_are_schema_valid_and_not_returns(self):
        blocked = growth_equity_exit_scenarios(variant(lambda c: c.update(requestedAssurance="proof_required")))
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(OUTPUT.iter_errors(blocked)), [])

        negative = growth_equity_exit_scenarios(variant(lambda c: c["cases"]["downside"].update(ebitdaMarginPpm=-200_000)))
        self.assertEqual(list(OUTPUT.iter_errors(negative)), [])
        downside = negative["cases"]["downside"]
        self.assertEqual((downside["status"], downside["bridge"], downside["transaction"]),
                         ("unavailable_negative_ebitda", None, None))
        self.assertEqual((negative["unavailableWeightPpm"], negative["knownLossWeightPpm"]), (250_000, 0))

        short = growth_equity_exit_scenarios(variant(lambda c: c["entry"].update(issuerFeesMinor="251")))
        self.assertEqual(list(OUTPUT.iter_errors(short)), [])
        self.assertEqual({c["status"] for c in short["cases"].values()}, {"blocked_issuer_funding"})
        self.assertEqual((short["unavailableWeightPpm"], short["knownLossWeightPpm"]), (1_000_000, 0))
        self.assertEqual(short["cases"]["base"]["issuerFundingGapMinor"], "1")

    def test_seed_changes_draws_never_values(self):
        other = growth_equity_exit_scenarios(variant(lambda c: c.update(seed=7)))
        self.assertEqual(list(OUTPUT.iter_errors(other)), [])
        for label, case in other["cases"].items():
            original = {k: v for k, v in EXAMPLE["output"]["cases"][label].items() if k != "drawCount"}
            self.assertEqual({k: v for k, v in case.items() if k != "drawCount"}, original)
        self.assertEqual(sum(c["drawCount"] for c in other["cases"].values()), EXAMPLE["input"]["draws"])

    def test_embedded_schemas_cannot_drift_from_growth_equity_1_0_0(self):
        # #1052 declares growth-equity-1.0.0. Once that file is present, the embedded copies must equal it exactly.
        base_path = QUANT / "declarations" / "growth-equity-1.0.0.json"
        defs = DECLARATION["inputSchema"]["$defs"]
        self.assertEqual(defs, DECLARATION["outputSchema"]["$defs"])
        self.assertNotIn("exitDate", defs["entry"]["properties"])
        self.assertNotIn("exitEquityProceedsMinor", defs["entry"]["required"])
        if not base_path.exists():
            self.assertIn("#1052", DECLARATION["contracts"]["transaction"])
            return
        base = json.loads(base_path.read_bytes())
        strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
        self.assertEqual(defs["transaction"], strip(base["outputSchema"]))
        entry = strip(base["inputSchema"])
        for key in ("exitDate", "exitEquityProceedsMinor"):
            entry["properties"].pop(key)
            entry["required"].remove(key)
        self.assertEqual(defs["entry"], entry)
        for part in ("inputSchema", "outputSchema"):
            for name, schema in base[part]["$defs"].items():
                self.assertEqual(defs[name], schema, name)

    def test_refusals_agree_with_the_schema_where_it_can_express_them(self):
        def case(mutate):
            return lambda c: mutate(c["cases"]["base"])
        refusals = {
            # (declared schema admits it?, exact producer code)
            "entry_exit_date": (False, "EXIT_ASSUMPTIONS_MUST_BE_SCOPED_TO_CASE: entry",
                                lambda c: c["entry"].update(exitDate="2028-01-01")),
            "missing_case": (False, "VALUATION_CASES_REQUIRED: cases", lambda c: c["cases"].pop("upside")),
            "extra_field": (False, "INPUT_FIELDS: growth_equity_exit", lambda c: c.update(currency="USD")),
            "draws_zero": (False, "INVALID_INTEGER: draws", lambda c: c.update(draws=0)),
            "assurance": (False, "ASSURANCE_POLICY: requestedAssurance", lambda c: c.update(requestedAssurance="full")),
            "no_steps": (False, "OPERATING_STEP_LIMIT: revenueSteps", case(lambda s: s.update(revenueSteps=[]))),
            "boolean_weight": (False, "INVALID_INTEGER: weightPpm", case(lambda s: s.update(weightPpm=True))),
            "weights_not_total": (True, "JOINT_WEIGHT_TOTAL: cases.weightPpm", case(lambda s: s.update(weightPpm=499_999))),
            "step_before_entry": (True, "OPERATING_DATE_ORDER: asOfDate",
                                  case(lambda s: s["revenueSteps"][0].update(asOfDate="2025-12-31"))),
            "multiple_above_100": (True, "EXIT_MULTIPLE_RANGE: exitMultiple", case(lambda s: s.update(exitMultiple="100.5"))),
            "impossible_step_date": (True, "INVALID_DATE: asOfDate",
                                     case(lambda s: s["revenueSteps"][0].update(asOfDate="2028-02-30"))),
        }
        wider = set()
        for name, (schema_admits, code, mutate) in refusals.items():
            with self.subTest(name):
                config = variant(mutate)
                self.assertEqual(INPUT.is_valid(config), schema_admits)
                with self.assertRaises(NumericalError) as raised:
                    growth_equity_exit_scenarios(config)
                self.assertEqual(str(raised.exception), code)
                if schema_admits:
                    wider.add(code.split(":")[0])
        # Producer-only constraints; the first three are stated in the declaration's limitations.
        self.assertEqual(wider, {"JOINT_WEIGHT_TOTAL", "OPERATING_DATE_ORDER", "EXIT_MULTIPLE_RANGE", "INVALID_DATE"})
        limitations = " ".join(DECLARATION["limitations"])
        for code in ("JOINT_WEIGHT_TOTAL", "OPERATING_DATE_ORDER", "EXIT_MULTIPLE_RANGE"):
            self.assertIn(code, limitations)


if __name__ == "__main__":
    unittest.main()
