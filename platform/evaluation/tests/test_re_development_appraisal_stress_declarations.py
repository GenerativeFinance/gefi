"""GF-M45 re-development-appraisal-1.0.0 and re-development-phase-stress-1.0.0 declarations.

Pins and import closures, retained-evidence replay at the declared bytes, independent hand-worked cases, typed
refusals and drift from #1043's re-development-1.0.0 schemas. The appraisal evidence is a financial-lane
owner-reference plan; the phase-stress evidence is a recorded observation only.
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
from gefi_quant.re_development import re_development  # noqa: E402
from gefi_quant.re_development_appraisal import VERSION as A_VERSION, re_development_appraisal  # noqa: E402
from gefi_quant.re_development_phase_stress import VERSION as S_VERSION, re_development_phase_stress  # noqa: E402


def load(version):
    declaration = json.loads((QUANT / "declarations" / f"{version}.json").read_bytes())
    example = json.loads((QUANT / "declarations" / f"{version}-example.json").read_bytes())
    return declaration, example, Draft202012Validator(declaration["inputSchema"]), Draft202012Validator(declaration["outputSchema"])


A_DECL, A_EXAMPLE, A_IN, A_OUT = load(A_VERSION)
S_DECL, S_EXAMPLE, S_IN, S_OUT = load(S_VERSION)
FIXTURES = {c["id"]: c["input"] for c in json.loads((QUANT / "tests/re-development-fixtures.json").read_bytes())["cases"]}
BASE_DECLARATION = QUANT / "declarations/re-development-1.0.0.json"


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def r(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def partly_sold():
    """phased-sale-lagged-cash without b1/r4 and with r3 cut to 60: phase b unsold, 40 of a2 uncollected."""
    development = copy.deepcopy(FIXTURES["phased-sale-lagged-cash"])
    month = development["months"][1]
    month["contracts"] = [c for c in month["contracts"] if c["id"] != "b1"]
    month["receipts"] = [x for x in month["receipts"] if x["id"] != "r4"]
    next(x for x in month["receipts"] if x["id"] == "r3")["amountMinor"] = "60"
    return development


def appraisal(development=None, **overrides):
    config = {"development": development if development is not None else partly_sold(), "appraisalDate": "2026-03-01",
              "unitAppraisals": [{"phaseId": "b", "valueMinorPerUnit": "125", "sourceId": "synthetic-broker-b"}],
              "haircutPpm": 200_000, "sellingCostPpm": 100_000, "receivableCollectionPpm": 750_000,
              "receivableSourceId": "synthetic-ledger", "requestedAssurance": "none"}
    config.update(overrides)
    return config


def stress(*scenarios, development=None):
    return {"development": development if development is not None else copy.deepcopy(FIXTURES["phased-sale-lagged-cash"]),
            "scenarios": list(scenarios), "requestedAssurance": "none"}


def scenario(name="s", phase="a", cost=0, completion=0, absorption=0):
    return {"id": name, "phaseId": phase, "costChangePpm": cost, "completionDelayMonths": completion,
            "absorptionDelayMonths": absorption}


class ClosureAndEvidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for declaration, example, inputs, outputs, run in ((A_DECL, A_EXAMPLE, A_IN, A_OUT, re_development_appraisal),
                                                           (S_DECL, S_EXAMPLE, S_IN, S_OUT, re_development_phase_stress)):
            with self.subTest(declaration["producer"]["version"]):
                for schema in (declaration["inputSchema"], declaration["outputSchema"]):
                    Draft202012Validator.check_schema(schema)
                self.assertIs(declaration["inputSchema"]["additionalProperties"], False)
                self.assertEqual(list(inputs.iter_errors(example["input"])), [])
                result = run(copy.deepcopy(example["input"]))
                self.assertEqual(result, example["output"])
                self.assertEqual(list(outputs.iter_errors(result)), [])
                self.assertEqual((declaration["experimentId"], declaration["issue"], declaration["proof"]),
                                 ("GF-M45", 157, "unsupported_complete_workload"))

    def test_producer_pins_are_the_complete_import_closure(self):
        for declaration, module in ((A_DECL, "re_development_appraisal"), (S_DECL, "re_development_phase_stress")):
            producer = declaration["producer"]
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

            with self.subTest(module):
                walk(module)
                walk("__init__")
                self.assertEqual(set(pins), visited)
                self.assertEqual(producer["module"], f"gefi_quant.{module}")

    def test_appraisal_owner_reference_replays_at_the_declared_bytes(self):
        evidence = A_DECL["evidence"]["ownerReference"]
        for key in ("inputs", "observations", "testLog"):
            self.assertEqual(sha(evidence[key]["path"]), evidence[key]["sha256"], key)
        plans = json.loads((ROOT / evidence["plan"]["path"]).read_bytes())
        plan = next(p for p in plans if p["id"] == evidence["plan"]["id"])
        for key in ("producer", "fixtureSha256", "protocolDigest", "archivedObservationsSha256", "population"):
            self.assertEqual(plan[key], evidence["plan"][key], key)
        self.assertEqual(plan["producer"], A_DECL["producer"]["entry"])
        self.assertEqual(evidence["inputs"]["sha256"], plan["fixtureSha256"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual((recorded["status"], recorded["experimentStatus"]), ("passed", "not_run"))
        self.assertEqual(recorded["moduleSha256"], A_DECL["producer"]["sha256"])
        self.assertEqual(recorded["inputSha256"], plan["fixtureSha256"])
        self.assertEqual(sorted(c["id"] for c in recorded["cases"]), plan["population"])
        for case in recorded["cases"]:
            with self.subTest(case["id"]):
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        re_development_appraisal(copy.deepcopy(case["input"]))
                    self.assertEqual((raised.exception.code, raised.exception.field),
                                     (case["observed"]["errorCode"], case["observed"]["field"]))
                else:
                    self.assertEqual(re_development_appraisal(copy.deepcopy(case["input"])), case["observed"])
                    self.assertEqual(list(A_OUT.iter_errors(case["observed"])), [])
        self.assertEqual(A_EXAMPLE["input"], next(c["input"] for c in recorded["cases"] if c["id"] == "unsold-unit-mark"))
        self.assertIn("admitted as a numerical owner-reference report, not as a registered GF-M45 experiment",
                      evidence["meaning"])

    def test_phase_stress_observation_is_recorded_not_admitted(self):
        evidence = S_DECL["evidence"]["recordedObservation"]
        self.assertEqual(sha(evidence["observations"]["path"]), evidence["observations"]["sha256"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual(hashlib.sha256(recorded["testLog"].encode()).hexdigest(), evidence["testLogSha256"])
        for source in evidence["studySources"]:
            with self.subTest(source["path"]):
                self.assertEqual(sha(source["path"]), source["sha256"])
        producer = S_DECL["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, evidence["studySources"])
        self.assertEqual(re_development_phase_stress(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], S_EXAMPLE["input"])
        self.assertEqual(list(S_OUT.iter_errors(recorded["observed"])), [])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(producer["entry"], {p["producer"] for p in plans})
        self.assertIn("not admitted by the financial lane", " ".join(S_DECL["limitations"]))

    def test_registered_protocol_covers_neither_producer(self):
        for declaration in (A_DECL, S_DECL):
            protocol = declaration["evidence"]["registeredGfM45"]["protocol"]
            self.assertEqual(sha(protocol["path"]), protocol["sha256"])
            self.assertEqual(json.loads((ROOT / protocol["path"]).read_bytes())["engine"], "gefi_quant.re_development")
            self.assertEqual(declaration["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_embedded_schemas_cannot_drift_from_re_development_1_0_0(self):
        for declaration in (A_DECL, S_DECL):
            defs = declaration["inputSchema"]["$defs"]
            self.assertEqual(defs, declaration["outputSchema"]["$defs"])
            if BASE_DECLARATION.exists():
                base = json.loads(BASE_DECLARATION.read_bytes())
                strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
                self.assertEqual(defs["development"], strip(base["inputSchema"]))
                self.assertEqual(defs["developmentResult"], strip(base["outputSchema"]))
                for name, schema in {**base["inputSchema"]["$defs"], **base["outputSchema"]["$defs"]}.items():
                    self.assertEqual(defs[name], schema, name)
            else:
                self.assertIn("#1043", " ".join(declaration["contracts"].values()))


class AppraisalWorkedAndRefused(unittest.TestCase):
    def test_hand_worked_mark_with_receivable(self):
        # Cash: equity 200 + receipts 50 + 50 + 60 - land 50 - phase a 100 - phase b 25 + 25 = 160; no debt.
        # Inventory: 1 unit x 125 x 0.8 x 0.9 = 90. Receivable: (100 - 60) x 0.75 = 30.
        # Terminal 160 + 90 + 30 = 280; profit 280 - 200 = 80; MOIC 7/5; marks are 120/280 = 3/7 of terminal.
        result = re_development_appraisal(appraisal())
        self.assertEqual(list(A_OUT.iter_errors(result)), [])
        self.assertEqual((result["computationStatus"], result["producerStatus"]), ("computed_provisional", "computed"))
        mark = result["appraised"]
        self.assertEqual(mark["label"], "appraised_not_realised")
        self.assertEqual((mark["closingCashMinor"], mark["debtTailMinor"], mark["equityContributedMinor"]), ("160", "0", "200"))
        self.assertEqual(mark["inventory"], [{"phaseId": "b", "unsoldUnits": 1, "valueMinorPerUnit": "125",
                                              "sourceId": "synthetic-broker-b", "netMarkMinorExact": r(90)}])
        self.assertEqual((mark["inventoryMarkMinorExact"], mark["receivableMarkMinorExact"]), (r(90), r(30)))
        self.assertEqual((mark["terminalValueMinor"], mark["appraisedProfitMinor"]), ("280", "80"))
        self.assertEqual((mark["appraisedMoic"], mark["shareOfTerminalFromMarks"]), (r(Fraction(7, 5)), r(Fraction(3, 7))))
        self.assertEqual(mark["roundingAdjustmentMinor"], r(0))
        self.assertIsNone(result["realised"]["developerProfitMinor"])
        self.assertEqual(result["realised"]["realizationStatus"], "incomplete_no_inventory_or_receivable_mark_assumed")

    def test_terminal_value_posts_half_even_once(self):
        # r3 59: cash 159 + 75 + 41 x 0.5 = 254.5 -> 254 (even); r3 57: cash 157 + 75 + 43 x 0.5 = 253.5 -> 254 (even).
        development = partly_sold()
        for r3, exact, posted in (("59", Fraction(509, 2), "254"), ("57", Fraction(507, 2), "254")):
            with self.subTest(r3=r3):
                d = copy.deepcopy(development)
                next(x for x in d["months"][1]["receipts"] if x["id"] == "r3")["amountMinor"] = r3
                cash = 160 - (60 - int(r3))
                result = re_development_appraisal(appraisal(
                    d, haircutPpm=0, sellingCostPpm=0, receivableCollectionPpm=500_000,
                    unitAppraisals=[{"phaseId": "b", "valueMinorPerUnit": "75", "sourceId": "synthetic-broker-b"}]))
                self.assertEqual(result["appraised"]["closingCashMinor"], str(cash))
                self.assertEqual(cash + 75 + Fraction(100 - int(r3), 2), exact)
                self.assertEqual(result["appraised"]["terminalValueMinor"], posted)
                self.assertEqual(result["appraised"]["roundingAdjustmentMinor"], r(int(posted) - exact))

    def test_unfunded_path_is_unavailable_not_zero(self):
        development = partly_sold()
        development["months"][0]["equityContributionMinor"] = "0"
        self.assertEqual(re_development(copy.deepcopy(development))["computationStatus"], "blocked_funding")
        result = re_development_appraisal(appraisal(development))
        self.assertEqual(list(A_OUT.iter_errors(result)), [])
        self.assertEqual((result["computationStatus"], result["producerStatus"], result["appraised"]),
                         ("unavailable_incomplete_producer_path", "blocked_funding", None))

    def test_proof_required_is_blocked_before_fields(self):
        config = appraisal(requestedAssurance="proof_required")
        result = re_development_appraisal(config)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(A_OUT.iter_errors(result)), [])
        self.assertEqual(list(A_IN.iter_errors(config)), [])

    REFUSALS = {
        "off_horizon_date": (lambda c: c.update(appraisalDate="2026-02-01"), "APPRAISAL_DATE_NOT_HORIZON", "appraisalDate"),
        "impossible_date": (lambda c: c.update(appraisalDate="2026-02-30"), "INVALID_DATE", "appraisalDate"),
        "unappraised_unsold": (lambda c: c.update(unitAppraisals=[]), "UNSOLD_PHASE_NOT_APPRAISED", "b"),
        "unknown_phase": (lambda c: c["unitAppraisals"].append({"phaseId": "z", "valueMinorPerUnit": "1", "sourceId": "x"}),
                          "APPRAISAL_PHASE", "unitAppraisals.phaseId"),
        "duplicate_phase": (lambda c: c["unitAppraisals"].append(dict(c["unitAppraisals"][0])),
                            "APPRAISAL_PHASE", "unitAppraisals.phaseId"),
        "negative_value": (lambda c: c["unitAppraisals"][0].update(valueMinorPerUnit="-1"), "NEGATIVE_DOMAIN", "valueMinorPerUnit"),
        "noncanonical_value": (lambda c: c["unitAppraisals"][0].update(valueMinorPerUnit="0125"), "INVALID_AMOUNT", "valueMinorPerUnit"),
        "haircut_above_one": (lambda c: c.update(haircutPpm=1_000_001), "INVALID_INTEGER", "haircutPpm"),
        "boolean_collection": (lambda c: c.update(receivableCollectionPpm=True), "INVALID_INTEGER", "receivableCollectionPpm"),
        "bad_source": (lambda c: c.update(receivableSourceId="has space"), "INVALID_ID", "receivableSourceId"),
        "appraisals_not_list": (lambda c: c.update(unitAppraisals={}), "APPRAISAL_LIMIT", "unitAppraisals"),
        "extra_field": (lambda c: c.update(mark="1"), "INPUT_FIELDS", "re_development_appraisal"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), "ASSURANCE_POLICY", "requestedAssurance"),
    }
    SCHEMA_WIDER = {"off_horizon_date", "impossible_date", "unappraised_unsold", "unknown_phase", "duplicate_phase"}

    def test_typed_refusals(self):
        limitations = " ".join(A_DECL["limitations"])
        codes = {*A_DECL["errors"]["modelCodes"], *A_DECL["errors"]["sharedCodes"]}
        for name, (mutate, code, field) in self.REFUSALS.items():
            with self.subTest(name):
                config = appraisal()
                mutate(config)
                with self.assertRaises(NumericalError) as raised:
                    re_development_appraisal(config)
                self.assertEqual((raised.exception.code, raised.exception.field), (code, field))
                self.assertIn(code, codes)
                schema_errors = list(A_IN.iter_errors(config))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(schema_errors, [])
                    self.assertIn(f"({code})", limitations)
                else:
                    self.assertNotEqual(schema_errors, [])


class PhaseStressWorkedAndRefused(unittest.TestCase):
    def test_cumulative_half_even_cost_staging(self):
        # Phase b spends 25 then 25. +2%: cumulative 25.5 -> 26, then 51 -> 51, so lines 26 and 25 (not 26 + 26).
        # Phase a spends 100 then 0. +0.5%: 100.5 -> 100 (even), so the line stays 100 and the total 100.
        result = re_development_phase_stress(stress(scenario("b2", "b", cost=20_000), scenario("a05", "a", cost=5_000)))
        self.assertEqual(list(S_OUT.iter_errors(result)), [])
        b2, a05 = result["scenarios"]
        self.assertEqual((b2["originalPhaseSpendMinor"], b2["stressedPhaseSpendMinor"]), ("50", "51"))
        self.assertEqual((a05["originalPhaseSpendMinor"], a05["stressedPhaseSpendMinor"]), ("100", "100"))
        # Closing cash falls by exactly the extra spend: baseline 300, +1 on phase b.
        closing = lambda outcome: outcome["debtSchedule"]["periods"][-1]["closingCashMinor"]
        self.assertEqual(closing(result["baseline"]), "300")
        self.assertEqual((closing(b2["outcome"]), closing(a05["outcome"])), ("299", "300"))
        self.assertEqual((b2["outcome"]["developerProfitMinor"], result["baseline"]["developerProfitMinor"]), ("99", "100"))
        self.assertEqual((b2["outsideHorizonContracts"], b2["outsideHorizonReceipts"]), ([], []))

    def test_delay_defers_sales_past_horizon_without_a_mark(self):
        # Completion of phase a moves 2026-01-01 -> 2026-02-01; its contracts and receipts move one month.
        # a1 and r1 land in February; a2, r2 and r3 fall past the two-month horizon into 2026-03-01.
        # Cash: equity 200 + r1 50 + r4 100 - costs 200 = 150; a2 unsold; 50 of a1 uncollected; no realised profit.
        result = re_development_phase_stress(stress(scenario("late", "a", completion=1)))
        self.assertEqual(list(S_OUT.iter_errors(result)), [])
        late = result["scenarios"][0]
        self.assertEqual(late["outsideHorizonContracts"],
                         [{"scheduledMonth": "2026-03-01", "id": "a2", "phaseId": "a", "units": "1", "priceMinorPerUnit": "100"}])
        self.assertEqual([(x["id"], x["scheduledMonth"]) for x in late["outsideHorizonReceipts"]],
                         [("r2", "2026-03-01"), ("r3", "2026-03-01")])
        outcome = late["outcome"]
        self.assertEqual((outcome["unsoldUnits"], outcome["uncollectedContractMinor"]), ("1", "50"))
        self.assertEqual(outcome["debtSchedule"]["periods"][-1]["closingCashMinor"], "150")
        self.assertEqual(outcome["realizationStatus"], "incomplete_no_inventory_or_receivable_mark_assumed")
        self.assertIsNone(outcome["developerProfitMinor"])
        self.assertEqual(result["baseline"], re_development(copy.deepcopy(FIXTURES["phased-sale-lagged-cash"])))

    def test_proof_required_is_blocked(self):
        config = stress(scenario())
        config["requestedAssurance"] = "proof_required"
        result = re_development_phase_stress(config)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(S_OUT.iter_errors(result)), [])

    REFUSALS = {
        "no_scenarios": (lambda c: c.update(scenarios=[]), "DEVELOPMENT_SCENARIO_LIMIT", "scenarios"),
        "thirteen_scenarios": (lambda c: c.update(scenarios=[scenario(f"s{i}") for i in range(13)]),
                               "DEVELOPMENT_SCENARIO_LIMIT", "scenarios"),
        "duplicate_id": (lambda c: c["scenarios"].append(scenario()), "DEVELOPMENT_SCENARIO_ID_OR_PHASE", "scenarios"),
        "unknown_phase": (lambda c: c["scenarios"][0].update(phaseId="z"), "DEVELOPMENT_SCENARIO_ID_OR_PHASE", "scenarios"),
        "bad_id": (lambda c: c["scenarios"][0].update(id="has space"), "INVALID_ID", "scenarios.id"),
        "cost_below_floor": (lambda c: c["scenarios"][0].update(costChangePpm=-1_000_001), "INVALID_INTEGER", "costChangePpm"),
        "cost_above_cap": (lambda c: c["scenarios"][0].update(costChangePpm=2_000_001), "INVALID_INTEGER", "costChangePpm"),
        "delay_over_year": (lambda c: c["scenarios"][0].update(completionDelayMonths=13), "INVALID_INTEGER", "completionDelayMonths"),
        "boolean_delay": (lambda c: c["scenarios"][0].update(absorptionDelayMonths=True), "INVALID_INTEGER", "absorptionDelayMonths"),
        "scenario_extra": (lambda c: c["scenarios"][0].update(price=1), "INPUT_FIELDS", "scenarios"),
        "extra_field": (lambda c: c.update(seed=1), "INPUT_FIELDS", "developmentPhaseStress"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), "ASSURANCE_POLICY", "requestedAssurance"),
    }
    SCHEMA_WIDER = {"duplicate_id", "unknown_phase"}

    def test_typed_refusals(self):
        limitations = " ".join(S_DECL["limitations"])
        codes = {*S_DECL["errors"]["modelCodes"], *S_DECL["errors"]["sharedCodes"]}
        for name, (mutate, code, field) in self.REFUSALS.items():
            with self.subTest(name):
                config = stress(scenario())
                mutate(config)
                with self.assertRaises(NumericalError) as raised:
                    re_development_phase_stress(config)
                self.assertEqual((raised.exception.code, raised.exception.field), (code, field))
                self.assertIn(code, codes)
                schema_errors = list(S_IN.iter_errors(config))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(schema_errors, [])
                    self.assertIn(f"({code})", limitations)
                else:
                    self.assertNotEqual(schema_errors, [])


if __name__ == "__main__":
    unittest.main()
