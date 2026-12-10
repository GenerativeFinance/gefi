"""GF-M43 infrastructure-indexed-tariffs-1.0.0 declaration: pins, recorded-evidence replay, hand-derived tariffs, refusals.

The retained 2026-12-07 observation is registered evidence only; it is not admitted by the financial lane.
"""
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
from gefi_quant.infrastructure_indexed_tariffs import VERSION, infrastructure_indexed_tariffs  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
BASE_DECLARATION = QUANT / "declarations/infrastructure-1.0.0.json"


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def r(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def half_even(value):
    value = Fraction(value)
    floor = value.numerator // value.denominator
    rest = value - floor
    return floor + (1 if rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2) else 0)


def config(**tariffs):
    """The study: 30 units per operating period; index 100, 160, 240 at offsets -1, 0, 1; lag 1; growth floor 0, cap 50%."""
    c = copy.deepcopy(EXAMPLE["input"])
    c["tariffs"].update(tariffs)
    return c


def run(c):
    result = infrastructure_indexed_tariffs(c)
    assert list(OUTPUT.iter_errors(result)) == [], [e.message for e in OUTPUT.iter_errors(result)][:3]
    return result


class Evidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = infrastructure_indexed_tariffs(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((DECLARATION["experimentId"], DECLARATION["issue"]), ("GF-M43", 155))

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

        walk("infrastructure_indexed_tariffs")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_recorded_observation_replays_and_is_not_admitted(self):
        evidence = DECLARATION["evidence"]["recordedObservation"]
        self.assertEqual(sha(evidence["observations"]["path"]), evidence["observations"]["sha256"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual(hashlib.sha256(recorded["testLog"].encode()).hexdigest(), evidence["testLogSha256"])
        self.assertEqual((recorded["status"], recorded["experimentStatus"]), ("passed", "not_run"))
        for source in evidence["studySources"]:
            self.assertEqual(sha(source["path"]), source["sha256"], source["path"])
        producer = DECLARATION["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, evidence["studySources"])
        self.assertEqual(infrastructure_indexed_tariffs(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], EXAMPLE["input"])

        def subset(expected, observed):
            """The study states expectations as a nested subset of the observed output."""
            if isinstance(expected, dict):
                return {k: subset(v, observed[k]) for k, v in expected.items()}
            if isinstance(expected, list):
                self.assertEqual(len(expected), len(observed))
                return [subset(e, o) for e, o in zip(expected, observed)]
            return observed
        self.assertEqual(subset(recorded["expected"], recorded["observed"]), recorded["expected"])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(producer["entry"], {p["producer"] for p in plans})

    def test_registered_protocol_does_not_measure_the_adapter(self):
        protocol = DECLARATION["evidence"]["registeredGfM43"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertNotIn("infrastructure_indexed_tariffs", (ROOT / protocol["path"]).read_text())
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_embedded_schemas_cannot_drift_from_infrastructure_1_0_0(self):
        defs = DECLARATION["inputSchema"]["$defs"]
        self.assertEqual(defs, DECLARATION["outputSchema"]["$defs"])
        quantities = copy.deepcopy(defs["concession"])
        quantities["properties"]["operatingDrivers"]["items"] = {"$ref": "#/$defs/operatingQuantity"}
        self.assertEqual(defs["concessionQuantities"], quantities)
        driver = copy.deepcopy(defs["operatingDriver"])
        for key in ("tariffMinorPerUnit", "tariffCapMinorPerUnit"):
            del driver["properties"][key]
            driver["required"].remove(key)
        self.assertEqual(defs["operatingQuantity"], driver)
        if BASE_DECLARATION.exists():
            base = json.loads(BASE_DECLARATION.read_bytes())
            strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
            rename = lambda text: json.loads(text.replace('"#/$defs/project"', '"#/$defs/projectResult"'))
            self.assertEqual(defs["concession"], strip(base["inputSchema"]))
            self.assertEqual(defs["concessionResult"], rename(json.dumps(strip(base["outputSchema"]))))
            for name, schema in base["inputSchema"]["$defs"].items():
                self.assertEqual(defs[name], schema, name)
            for name, schema in base["outputSchema"]["$defs"].items():
                self.assertEqual(defs["projectResult" if name == "project" else name], rename(json.dumps(schema)), name)
        else:
            self.assertIn("#1059", " ".join(DECLARATION["contracts"].values()))


class WorkedAndRefused(unittest.TestCase):
    def test_hand_derived_indexed_path_cap_and_revenue(self):
        # Lag 1: period t uses I[t-1] / I[t-2]. t=1: 160/100 - 1 = 60% -> capped at 50%, factor 3/2, tariff 2 x 3/2 = 3.
        # t=2: 240/160 - 1 = 50% (not bounded), factor 9/4, tariff 4.5 -> 4 half-even; the fixed nominal cap 3 binds.
        # Revenue is 30 units x applied tariff in operating periods only; construction earns nothing.
        result = run(config())
        self.assertEqual(result["computationStatus"], "computed")
        rows = result["tariff"]["periods"]
        self.assertEqual([row["rawIndexedGrowth"] for row in rows], [None, r(Fraction(3, 5)), r(Fraction(1, 2))])
        self.assertEqual([row["periodGrowth"] for row in rows], [r(0), r(Fraction(1, 2)), r(Fraction(1, 2))])
        self.assertEqual([row["growthBounded"] for row in rows], [False, True, False])
        self.assertEqual([row["cumulativeContractualFactor"] for row in rows], [r(1), r(Fraction(3, 2)), r(Fraction(9, 4))])
        self.assertEqual([half_even(2 * Fraction(9, 4))], [4])
        self.assertEqual([(row["contractualTariffMinorPerUnit"], row["appliedTariffMinorPerUnit"], row["capBinding"]) for row in rows],
                         [("2", "2", False), ("3", "3", False), ("4", "3", True)])
        self.assertEqual(result["tariff"]["infrastructureDriverTariffs"],
                         [{"tariffMinorPerUnit": t, "tariffCapMinorPerUnit": "3"} for t in ("2", "3", "4")])
        self.assertEqual([row["operatingRevenueMinor"] for row in result["concession"]["operatingTimeline"]], ["0", "90", "90"])
        self.assertEqual(result["indexAvailability"], [{"offset": -1, "availableDate": "2025-12-31"},
                                                       {"offset": 0, "availableDate": "2026-12-31"},
                                                       {"offset": 1, "availableDate": "2027-12-31"}])
        self.assertTrue(all(row["includedInProjectFinance"] for row in result["tariffPeriodBinding"]))
        # Index publication dates are disclosed, never passed to the tariff kernel.
        self.assertTrue(all(set(row) == {"offset", "value", "sourceId"} for row in result["tariff"]["input"]["index"]))

    def test_uncapped_index_and_fixed_rate_paths(self):
        # Without a cap the 4 posts: revenue 30 x 3 and 30 x 4.
        uncapped = run(config(baseCapMinorPerUnit=None))
        self.assertEqual([row["appliedTariffMinorPerUnit"] for row in uncapped["tariff"]["periods"]], ["2", "3", "4"])
        self.assertEqual([row["operatingRevenueMinor"] for row in uncapped["concession"]["operatingTimeline"]], ["0", "90", "120"])
        # Fixed 10% a period from 20: 20, 22, 24.2 -> 24 (rounded once on the base, never compounded); no index, nothing disclosed.
        fixed = run(config(baseTariffMinorPerUnit="20", baseCapMinorPerUnit=None,
                           escalation={"type": "fixed_rate", "ratePpmPerPeriod": 100000}, index=None))
        self.assertEqual([row["appliedTariffMinorPerUnit"] for row in fixed["tariff"]["periods"]],
                         [str(half_even(20 * Fraction(11, 10) ** t)) for t in range(3)])
        self.assertEqual([row["operatingRevenueMinor"] for row in fixed["concession"]["operatingTimeline"]], ["0", "660", "720"])
        self.assertEqual(fixed["indexAvailability"], [])

    def test_discretionary_and_deflator_stay_separate_from_contractual(self):
        # A -50% discretionary assumption in period 1: contractual stays 3, assumed 2 x 3/2 x 1/2 = 1.5 -> 2.
        cut = run(config(discretionary=[{"periodIndex": 1, "adjustmentPpm": -500000, "sourceId": "assumption"}]))
        row = cut["tariff"]["periods"][1]
        self.assertEqual((row["contractualTariffMinorPerUnit"], row["assumedTariffMinorPerUnit"], row["discretionarySourceId"]),
                         ("3", "2", "assumption"))
        self.assertEqual([t["operatingRevenueMinor"] for t in cut["concession"]["operatingTimeline"]], ["0", "60", "90"])
        # Deflator 1, 1.5, 2: real applied tariff = applied x D0 / Dt = 2, 3/1.5 = 2, 3/2; reported only, never posted.
        real = run(config(deflator=[{"offset": t, "value": v, "sourceId": "deflator"} for t, v in enumerate(("1", "1.5", "2"))]))
        self.assertEqual([{k: row["realAppliedTariffBasePeriodMinorPerUnit"][k] for k in ("numerator", "denominator")}
                          for row in real["tariff"]["periods"]], [r(2), r(2), r(Fraction(3, 2))])
        self.assertEqual(real["concession"], EXAMPLE["output"]["concession"])

    def test_termination_keeps_the_unposted_tariff_visible(self):
        c = config()
        c["concession"].update(terminationDate="2028-01-01", terminationCompensationMinor="40")
        result = run(c)
        self.assertEqual([row["includedInProjectFinance"] for row in result["tariffPeriodBinding"]], [True, True, False])
        self.assertEqual(result["tariff"]["periods"][2]["appliedTariffMinorPerUnit"], "3")
        self.assertEqual(result["computationStatus"], "blocked_terminal_debt")
        self.assertNotEqual(result["concession"]["projectFinance"]["debtTailMinor"], "0")

    def test_proof_required_is_blocked(self):
        c = config()
        c["requestedAssurance"] = "proof_required"
        result = run(c)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_refusals_are_typed_and_schema_wider_codes_are_declared(self):
        def index(i, **kw):
            return lambda c: c["tariffs"]["index"][i].update(**kw)
        cases = {
            "late_publication": (index(2, availableDate="2028-01-01"), "INDEX_NOT_AVAILABLE_BEFORE_PERIOD: index.offset 1"),
            "lag_zero_needs_unpublished": (lambda c: c["tariffs"]["escalation"].update(lagPeriods=0),
                                           "INDEX_NOT_AVAILABLE_BEFORE_PERIOD: index.offset 1"),
            "missing_publication": (lambda c: c["tariffs"]["index"].pop(0), "INDEX_UNAVAILABLE: index.offset -1"),
            "duplicate_offset": (index(2, offset=0), "INDEX_DOMAIN: index.offset"),
            "zero_index": (index(0, value="0"), "INDEX_DOMAIN: index"),
            "money_context": (lambda c: c["tariffs"].update(currency="EUR"), "TARIFF_PROJECT_MONEY_CONTEXT: tariffs"),
            "period_count": (lambda c: c["tariffs"].update(periodCount=2), "TARIFF_CONCESSION_PERIOD_BINDING: tariffPeriodStarts"),
            "start_binding": (lambda c: c["tariffPeriodStarts"].__setitem__(1, "2027-01-02"),
                              "TARIFF_CONCESSION_PERIOD_BINDING: tariffPeriodStarts"),
            "index_not_applicable": (lambda c: c["tariffs"].update(escalation={"type": "none"}), "INDEX_NOT_APPLICABLE: index"),
            "escalation_bounds": (lambda c: c["tariffs"]["escalation"].update(periodFloorPpm=600000), "ESCALATION_BOUNDS: escalation"),
            "cap_escalation": (lambda c: c["tariffs"].update(baseCapMinorPerUnit=None, capEscalation="same_as_tariff"),
                               "CAP_ESCALATION: capEscalation"),
            "deflator_gap": (lambda c: c["tariffs"].update(deflator=[{"offset": 0, "value": "1", "sourceId": "d"}]),
                             "DEFLATOR_UNAVAILABLE: deflator"),
            "duplicate_period": (lambda c: c["tariffs"].update(discretionary=[
                {"periodIndex": 1, "adjustmentPpm": 0, "sourceId": "a"}, {"periodIndex": 1, "adjustmentPpm": 0, "sourceId": "b"}]),
                "DUPLICATE_PERIOD: discretionary.periodIndex"),
            "calendar_date": (index(0, availableDate="2025-02-30"), "INVALID_DATE: index.availableDate"),
            "extra_field": (lambda c: c.update(extra=1), "INPUT_FIELDS: indexedInfrastructure"),
            "supplied_driver_tariff": (lambda c: c["concession"]["operatingDrivers"][0].update(tariffMinorPerUnit="1"),
                                       "INPUT_FIELDS: operatingDrivers"),
            "data_class": (lambda c: c.update(dataClass="forecast"), "TARIFF_DATA_CLASS: dataClass"),
            "assurance": (lambda c: c.update(requestedAssurance="maybe"), "ASSURANCE_POLICY: requestedAssurance"),
            "empty_index": (lambda c: c["tariffs"].update(index=[]), "INDEX_LIMIT: index"),
            "exponent_decimal": (index(0, value="1e2"), "INVALID_DECIMAL: index.value"),
        }
        schema_wider = {"late_publication", "lag_zero_needs_unpublished", "missing_publication", "duplicate_offset", "zero_index",
                        "money_context", "period_count", "start_binding", "index_not_applicable", "escalation_bounds",
                        "cap_escalation", "deflator_gap", "duplicate_period", "calendar_date"}
        limitations = " ".join(DECLARATION["limitations"])
        codes = {code for group, values in DECLARATION["errors"].items() if group != "representation" for code in values}
        for name, (mutate, message) in cases.items():
            with self.subTest(name):
                c = config()
                mutate(c)
                with self.assertRaises(NumericalError) as raised:
                    infrastructure_indexed_tariffs(c)
                self.assertEqual(str(raised.exception), message)
                code = message.split(":")[0]
                self.assertIn(code, codes)
                self.assertEqual(INPUT.is_valid(c), name in schema_wider)
                if name in schema_wider:
                    self.assertIn(f"({code})", limitations)


if __name__ == "__main__":
    unittest.main()
