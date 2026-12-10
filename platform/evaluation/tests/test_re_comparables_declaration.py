"""GF-M46 re-underwriting-comparables-1.0.0 declaration: pins, schemas, replay, hand-derived exits and refusals."""
import ast
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
from statistics import median
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.real_estate_comparables import VERSION, underwrite_acquisition_comparables  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
REASONS = {"later": "published_after_cutoff", "stale": "stale_transaction",
           "office": "different_submarket_or_asset_class", "unknown": "source_use_unknown",
           "restricted": "source_use_not_permitted", "negative-noi": "nonpositive_price_or_noi"}


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def variant(mutate):
    config = copy.deepcopy(EXAMPLE["input"])
    mutate(config)
    return config


def peer(config, name):
    return next(c for c in config["market"]["comparables"] if c["id"] == name)


class ReComparablesDeclaration(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = underwrite_acquisition_comparables(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual(result["predictiveAccuracy"]["status"], "unavailable")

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

        walk("real_estate_comparables")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_reference_study_is_measured_at_the_declared_bytes(self):
        study = DECLARATION["evidence"]["referenceStudy"]
        self.assertEqual(sha(study["observations"]["path"]), study["observations"]["sha256"])
        recorded = json.loads((ROOT / study["observations"]["path"]).read_bytes())
        self.assertEqual((recorded["status"], recorded["testLogSha256"]), ("passed", study["testLogSha256"]))
        self.assertEqual(hashlib.sha256(recorded["testLog"].encode()).hexdigest(), study["testLogSha256"])
        for source in study["studySources"]:
            with self.subTest(source["path"]):
                self.assertEqual(sha(source["path"]), source["sha256"])
        producer = DECLARATION["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, study["studySources"])
        self.assertEqual(underwrite_acquisition_comparables(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], EXAMPLE["input"])
        # The study's expectations are a stated subset of the observed output.
        for key, value in recorded["expected"].items():
            if key == "exitScenarios":
                continue
            observed = recorded["observed"][key]
            if isinstance(value, dict):
                observed = {k: observed[k] for k in value}
            self.assertEqual(observed, value)

    def test_registered_protocol_does_not_cover_this_producer(self):
        protocol = DECLARATION["evidence"]["registeredGfM46"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertEqual(json.loads((ROOT / protocol["path"]).read_bytes())["engine"], "gefi_quant.real_estate")
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_hand_derived_rates_and_exits(self):
        config, result = EXAMPLE["input"], EXAMPLE["output"]
        rates = [Fraction(int(peer(config, n)["forwardNoiMinor"]), int(peer(config, n)["priceMinor"]))
                 for n in ("A", "B", "C")]
        self.assertEqual(rates, [Fraction(80, 1000), Fraction(100, 1000), Fraction(125, 1000)])
        self.assertEqual(result["comparableCoverage"]["count"], 3)
        anchors = {"downside": max(rates), "base": median(rates), "upside": min(rates)}
        payoff = 600  # NOI 100 / 0.10 = 1000 sale; the study states 400 equity at the base exit.
        for scenario in result["exitScenarios"]:
            with self.subTest(scenario["name"]):
                rate = anchors[scenario["name"]]
                self.assertEqual(Fraction(int(scenario["capitalizationRateExact"]["numerator"]),
                                          int(scenario["capitalizationRateExact"]["denominator"])), rate)
                self.assertEqual(scenario["exitCapRatePpm"], int(rate * 1_000_000))
                gross = Fraction(100) / rate
                self.assertEqual(scenario["exit"]["grossSaleMinor"], str(int(gross)))
                self.assertEqual(scenario["exit"]["equityExitAfterPayoffRequirementMinor"], str(int(gross) - payoff))
                self.assertEqual(scenario["exit"]["exitResidualMinor"], "0")
                self.assertIsNone(scenario["reason"])
        expected = {s["name"]: s["exit"] for s in json.loads(
            (ROOT / DECLARATION["evidence"]["referenceStudy"]["observations"]["path"]).read_bytes())["expected"]["exitScenarios"]}
        for scenario in result["exitScenarios"]:
            for key, value in expected[scenario["name"]].items():
                self.assertEqual(scenario["exit"][key], value)

    def test_every_exclusion_reason_is_disclosed_without_a_rate(self):
        disclosed = {c["id"]: c for c in EXAMPLE["output"]["comparableCoverage"]["comparables"]}
        for name, reason in REASONS.items():
            with self.subTest(name):
                self.assertEqual((disclosed[name]["status"], disclosed[name]["reason"]), ("excluded", reason))
                self.assertIsNone(disclosed[name]["capitalizationRate"])
        self.assertEqual({c["status"] for n, c in disclosed.items() if n not in REASONS}, {"included"})

    def test_unavailable_and_blocked_states_are_schema_valid(self):
        blocked = underwrite_acquisition_comparables(variant(lambda c: c.update(requestedAssurance="proof_required")))
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(OUTPUT.iter_errors(blocked)), [])

        def restrict(c):
            for name in ("A", "B", "C"):
                peer(c, name)["sourceUse"] = "unknown"
        none = underwrite_acquisition_comparables(variant(restrict))
        self.assertEqual(list(OUTPUT.iter_errors(none)), [])
        self.assertEqual((none["computationStatus"], none["exitScenarios"], none["comparableCoverage"]["count"]),
                         ("unavailable_no_eligible_comparables", [], 0))

        def dear(c):  # A rate below 1 ppm cannot be underwritten; the scenario says so instead of inventing an exit.
            for name in ("A", "B", "C"):
                peer(c, name).update(priceMinor="9000000000", forwardNoiMinor="1")
        tiny = underwrite_acquisition_comparables(variant(dear))
        self.assertEqual(list(OUTPUT.iter_errors(tiny)), [])
        self.assertEqual({(s["exitCapRatePpm"], s["exit"], s["reason"]) for s in tiny["exitScenarios"]},
                         {(None, None, "cap_rate_outside_underwriting_range")})

    def test_embedded_schemas_cannot_drift_from_re_underwriting_1_0_0(self):
        # #1045 declares re-underwriting-1.0.0. Once that file is present, the embedded copies must equal it exactly.
        base_path = QUANT / "declarations" / "re-underwriting-1.0.0.json"
        defs = DECLARATION["inputSchema"]["$defs"]
        self.assertEqual(defs, DECLARATION["outputSchema"]["$defs"])
        if not base_path.exists():
            self.assertIn("#1045", DECLARATION["contracts"]["acquisition"])
            return
        base = json.loads(base_path.read_bytes())
        strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
        self.assertEqual(defs["acquisition"], strip(base["inputSchema"]))
        self.assertEqual(defs["acquisitionResult"], strip(base["outputSchema"]))
        for part in ("inputSchema", "outputSchema"):
            for name, schema in base[part]["$defs"].items():
                self.assertEqual(defs[name], schema, name)

    def test_refusals_agree_with_the_schema_where_it_can_express_them(self):
        refusals = {
            "extra_field": (False, "INPUT_FIELDS: realEstateComparables", lambda c: c.update(note="x")),
            "assurance": (False, "ASSURANCE_POLICY: requestedAssurance", lambda c: c.update(requestedAssurance="full")),
            "data_class": (False, "RE_COMPARABLE_DATA_CLASS: dataClass", lambda c: c["market"].update(dataClass="vendor")),
            "no_comparables": (False, "RE_COMPARABLE_LIMIT: comparables", lambda c: c["market"].update(comparables=[])),
            "source_use": (False, "RE_COMPARABLE_SOURCE_USE: comparables.sourceUse",
                           lambda c: peer(c, "A").update(sourceUse="licensed")),
            "max_age_zero": (False, "INVALID_INTEGER: maximumAgeDays", lambda c: c["market"].update(maximumAgeDays=0)),
            "money_context": (True, "RE_COMPARABLE_MONEY_CONTEXT: market", lambda c: c["market"].update(currency="EUR")),
            "cutoff_on_acquisition": (True, "RE_COMPARABLE_CUTOFF: informationCutoff",
                                      lambda c: c["market"].update(informationCutoff=c["acquisition"]["acquisitionDate"])),
            "available_before_close": (True, "RE_COMPARABLE_DATE_ORDER: comparables.availableDate",
                                       lambda c: peer(c, "A").update(availableDate="2025-11-19")),
            "duplicate_id": (True, "DUPLICATE_ID: comparables.id", lambda c: peer(c, "B").update(id="A")),
            "eligible_null_price": (True, "INVALID_AMOUNT: comparables.priceMinor",
                                    lambda c: peer(c, "A").update(priceMinor=None)),
        }
        wider = set()
        for name, (schema_admits, code, mutate) in refusals.items():
            with self.subTest(name):
                config = variant(mutate)
                self.assertEqual(INPUT.is_valid(config), schema_admits)
                with self.assertRaises(NumericalError) as raised:
                    underwrite_acquisition_comparables(config)
                self.assertEqual(str(raised.exception), code)
                if schema_admits:
                    wider.add(code.split(":")[0])
        self.assertEqual(wider, {"RE_COMPARABLE_MONEY_CONTEXT", "RE_COMPARABLE_CUTOFF", "RE_COMPARABLE_DATE_ORDER",
                                 "DUPLICATE_ID", "INVALID_AMOUNT"})
        stated = " ".join(DECLARATION["limitations"]) + DECLARATION["rounding"]
        for code in wider:
            self.assertIn(code, stated)


if __name__ == "__main__":
    unittest.main()
