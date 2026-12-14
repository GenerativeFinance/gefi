"""GF-M42 project-finance-sensitivity-1.0.0 and project-finance-joint-stress-1.0.0 declarations.

Pins and import closures, retained-evidence replay at the declared bytes, independent re-derivation of the adapter
arithmetic (hand-built shocked and delayed kernel inputs, deltas, attribution order, weighted covariance and incidence),
typed refusals and drift from #1057's project-finance-1.0.0 schemas. The sensitivity evidence is a financial-lane
owner-reference plan; the joint-stress evidence is a recorded observation only.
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
from gefi_quant.project_finance import project_finance  # noqa: E402
from gefi_quant.project_finance_joint_stress import VERSION as J_VERSION, project_finance_joint_stress  # noqa: E402
from gefi_quant.project_finance_sensitivity import VERSION as S_VERSION, project_finance_sensitivity  # noqa: E402


def load(version):
    declaration = json.loads((QUANT / "declarations" / f"{version}.json").read_bytes())
    example = json.loads((QUANT / "declarations" / f"{version}-example.json").read_bytes())
    return declaration, example, Draft202012Validator(declaration["inputSchema"]), Draft202012Validator(declaration["outputSchema"])


S_DECL, S_EXAMPLE, S_IN, S_OUT = load(S_VERSION)
J_DECL, J_EXAMPLE, J_IN, J_OUT = load(J_VERSION)
BASE_DECLARATION = QUANT / "declarations/project-finance-1.0.0.json"
OPERATING = ("revenueMinor", "cashOperatingCostMinor", "taxPaidMinor", "workingCapitalIncreaseMinor", "maintenanceCapexMinor")


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def half_even(numerator, denominator):
    q, r = divmod(numerator, denominator)
    return q + (1 if 2 * r > denominator or (2 * r == denominator and q % 2) else 0)


def base():
    return copy.deepcopy(S_EXAMPLE["input"]["base"])


def hand_shock(config, key, ppm, phase):
    c = copy.deepcopy(config)
    for period in c["periods"]:
        if phase in ("all", period["phase"]):
            period[key] = str(half_even(int(period[key]) * ppm, 1_000_000))
    return c


def hand_delay(config, shift):
    c = copy.deepcopy(config)
    ops = [p for p in c["periods"] if p["phase"] == "operation"]
    original = [{k: p[k] for k in OPERATING} for p in ops]
    for i, period in enumerate(ops):
        period.update(original[i - shift] if i >= shift else {k: "0" for k in OPERATING})
    return c, min(shift, len(ops))


def kernel_summary(config):
    r = project_finance(copy.deepcopy(config))
    rows = r["periods"]
    return {"computationStatus": r["computationStatus"], "periodsComputed": len(rows),
            "minimumOperationDscr": r["minimumOperationDscr"], "breachDates": r["breachDates"],
            "totalFundingShortfallMinor": str(sum(int(p["fundingShortfallMinor"]) for p in rows)),
            "debtTailMinor": r["debtTailMinor"],
            "sponsorDistributionsMinor": str(sum(int(p["sponsorDistributionMinor"]) for p in rows))}


SHOCK = {"id": "s", "driver": "revenue", "multiplierPpm": 900_000, "appliesTo": "operation"}


def sensitivity(*, shocks=(), delays=(), project=None):
    return {"base": project if project is not None else base(), "shocks": list(shocks), "delays": list(delays),
            "requestedAssurance": "none"}


def joint(*scenarios, draws=200, seed=7):
    return {"base": copy.deepcopy(J_EXAMPLE["input"]["base"]), "scenarios": list(scenarios), "seed": seed, "draws": draws,
            "requestedAssurance": "none"}


def jscenario(name, weight, capex=1_000_000, revenue=1_000_000, delay=0):
    return {"id": name, "weightPpm": weight, "constructionCapexMultiplierPpm": capex,
            "operatingRevenueMultiplierPpm": revenue, "operationDelayPeriods": delay}


class ClosureAndEvidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for declaration, example, inputs, outputs, run in ((S_DECL, S_EXAMPLE, S_IN, S_OUT, project_finance_sensitivity),
                                                           (J_DECL, J_EXAMPLE, J_IN, J_OUT, project_finance_joint_stress)):
            with self.subTest(declaration["producer"]["version"]):
                for schema in (declaration["inputSchema"], declaration["outputSchema"]):
                    Draft202012Validator.check_schema(schema)
                self.assertIs(declaration["inputSchema"]["additionalProperties"], False)
                self.assertEqual(list(inputs.iter_errors(example["input"])), [])
                result = run(copy.deepcopy(example["input"]))
                self.assertEqual(result, example["output"])
                self.assertEqual(list(outputs.iter_errors(result)), [])
                self.assertEqual((declaration["experimentId"], declaration["issue"]), ("GF-M42", 154))

    def test_producer_pins_are_the_complete_import_closure(self):
        for declaration, module in ((S_DECL, "project_finance_sensitivity"), (J_DECL, "project_finance_joint_stress")):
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

    def test_sensitivity_owner_reference_replays_at_the_declared_bytes(self):
        evidence = S_DECL["evidence"]["ownerReference"]
        for key in ("inputs", "observations", "testLog"):
            self.assertEqual(sha(evidence[key]["path"]), evidence[key]["sha256"], key)
        plan = next(p for p in json.loads((ROOT / evidence["plan"]["path"]).read_bytes()) if p["id"] == evidence["plan"]["id"])
        for key in ("producer", "fixtureSha256", "protocolDigest", "archivedObservationsSha256", "population"):
            self.assertEqual(plan[key], evidence["plan"][key], key)
        self.assertEqual(plan["producer"], S_DECL["producer"]["entry"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual((recorded["status"], recorded["experimentStatus"]), ("passed", "not_run"))
        self.assertEqual((recorded["moduleSha256"], recorded["inputSha256"]), (S_DECL["producer"]["sha256"], plan["fixtureSha256"]))
        self.assertEqual(sorted(c["id"] for c in recorded["cases"]), plan["population"])
        for case in recorded["cases"]:
            with self.subTest(case["id"]):
                self.assertEqual(project_finance_sensitivity(copy.deepcopy(case["input"])), case["observed"])
                self.assertEqual(list(S_OUT.iter_errors(case["observed"])), [])

    def test_joint_stress_observation_is_recorded_not_admitted(self):
        evidence = J_DECL["evidence"]["recordedObservation"]
        self.assertEqual(sha(evidence["observations"]["path"]), evidence["observations"]["sha256"])
        for source in evidence["studySources"]:
            self.assertEqual(sha(source["path"]), source["sha256"], source["path"])
        producer = J_DECL["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, evidence["studySources"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual(project_finance_joint_stress(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], J_EXAMPLE["input"])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(producer["entry"], {p["producer"] for p in plans})
        self.assertIn("not admitted by the financial lane", " ".join(J_DECL["limitations"]))

    def test_registered_protocol_measures_the_kernel_only(self):
        for declaration in (S_DECL, J_DECL):
            protocol = declaration["evidence"]["registeredGfM42"]["protocol"]
            self.assertEqual(sha(protocol["path"]), protocol["sha256"])
            self.assertNotIn(declaration["producer"]["module"], (ROOT / protocol["path"]).read_text())

    def test_embedded_schemas_cannot_drift_from_project_finance_1_0_0(self):
        for declaration in (S_DECL, J_DECL):
            defs = declaration["inputSchema"]["$defs"]
            self.assertEqual(defs, declaration["outputSchema"]["$defs"])
            if BASE_DECLARATION.exists():
                base_declaration = json.loads(BASE_DECLARATION.read_bytes())
                strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
                self.assertEqual(defs["project"], strip(base_declaration["inputSchema"]))
                for name, schema in {**base_declaration["inputSchema"]["$defs"], **base_declaration["outputSchema"]["$defs"]}.items():
                    self.assertEqual(defs[name], schema, name)
                out = base_declaration["outputSchema"]["properties"]
                for key in ("computationStatus", "minimumOperationDscr", "breachDates", "debtTailMinor", "sponsorIrr"):
                    self.assertEqual(defs["summary"]["properties"][key], out[key], key)
            else:
                self.assertIn("#1057", " ".join(declaration["contracts"].values()))


class SensitivityRederived(unittest.TestCase):
    def test_shocks_and_delay_equal_hand_built_kernel_inputs(self):
        project = base()
        shocks = [{"id": "rev-third", "driver": "revenue", "multiplierPpm": 666_667, "appliesTo": "operation"},
                  {"id": "capex-up", "driver": "constructionCapex", "multiplierPpm": 1_250_001, "appliesTo": "all"},
                  {"id": "unit", "driver": "taxPaid", "multiplierPpm": 1_000_000, "appliesTo": "all"}]
        delays = [{"id": "late-1", "operationStartShiftPeriods": 1}, {"id": "late-99", "operationStartShiftPeriods": 99}]
        result = project_finance_sensitivity(sensitivity(shocks=shocks, delays=delays, project=project))
        self.assertEqual(list(S_OUT.iter_errors(result)), [])
        base_summary = kernel_summary(project)
        for key, value in base_summary.items():
            self.assertEqual(result["base"][key], value, key)
        built = {"rev-third": (hand_shock(project, "revenueMinor", 666_667, "operation"), 0),
                 "capex-up": (hand_shock(project, "constructionCapexMinor", 1_250_001, "all"), 0),
                 "unit": (copy.deepcopy(project), 0),
                 "late-1": hand_delay(project, 1), "late-99": hand_delay(project, 99)}
        operating_periods = sum(p["phase"] == "operation" for p in project["periods"])
        self.assertEqual(built["late-99"][1], operating_periods)
        rows = {r["id"]: r for r in result["scenarios"]}
        for name, (config, dropped) in built.items():
            with self.subTest(name):
                row, expected = rows[name], kernel_summary(config)
                for key, value in expected.items():
                    self.assertEqual(row[key], value, key)
                self.assertEqual(row["operatingDriversDroppedBeyondHorizon"], dropped)
                delta = row["delta"]
                for key in ("totalFundingShortfallMinor", "debtTailMinor", "sponsorDistributionsMinor"):
                    self.assertEqual(int(delta[key]), int(expected[key]) - int(base_summary[key]), key)
                self.assertEqual(delta["newBreachDates"], sorted(set(expected["breachDates"]) - set(base_summary["breachDates"])))
                b, s = base_summary["minimumOperationDscr"], expected["minimumOperationDscr"]
                self.assertEqual(delta["minimumOperationDscr"],
                                 None if b is None or s is None else {"numerator": str((frac(s) - frac(b)).numerator),
                                                                      "denominator": str((frac(s) - frac(b)).denominator)})
        unit = rows["unit"]["delta"]
        self.assertEqual((unit["totalFundingShortfallMinor"], unit["debtTailMinor"], unit["sponsorDistributionsMinor"],
                          unit["newBreachDates"]), ("0", "0", "0", []))
        self.assertEqual(rows["capex-up"]["scenario"]["multiplier"], {"numerator": "1250001", "denominator": "1000000"})

        def key(r):
            d = r["delta"]["minimumOperationDscr"]
            return (r["computationStatus"] == "computed", -int(r["delta"]["totalFundingShortfallMinor"]),
                    frac(d) if d else Fraction(0), r["id"])
        self.assertEqual(result["attributionOrder"], [r["id"] for r in sorted(result["scenarios"], key=key)])
        self.assertEqual(result["input"]["base"], project)

    def test_half_even_driver_posting(self):
        # 3 x 500000 ppm = 1.5 -> 2 and 5 x 500000 ppm = 2.5 -> 2: per-period posting, not truncation or half-up.
        self.assertEqual((half_even(3 * 500_000, 1_000_000), half_even(5 * 500_000, 1_000_000)), (2, 2))
        project = base()
        period = next(p for p in project["periods"] if p["phase"] == "operation")
        period["taxPaidMinor"] = "5"
        shocked = hand_shock(project, "taxPaidMinor", 500_000, "operation")
        self.assertEqual(next(p for p in shocked["periods"] if p["phase"] == "operation")["taxPaidMinor"], "2")
        result = project_finance_sensitivity(sensitivity(project=project, shocks=[
            {"id": "half-tax", "driver": "taxPaid", "multiplierPpm": 500_000, "appliesTo": "operation"}]))
        expected = kernel_summary(shocked)
        for key, value in expected.items():
            self.assertEqual(result["scenarios"][0][key], value, key)

    def test_proof_required_is_blocked_before_fields(self):
        config = sensitivity(shocks=[{"id": "x", "driver": "revenue", "multiplierPpm": 1, "appliesTo": "all"}])
        config["requestedAssurance"] = "proof_required"
        result = project_finance_sensitivity(config)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(S_OUT.iter_errors(result)), [])

    REFUSALS = {
        "no_scenarios": (lambda c: None, [], [], "SCENARIO_LIMIT: shocks/delays"),
        "thirty_three": (lambda c: None, [dict(SHOCK, id=f"s{i}") for i in range(33)], [], "SCENARIO_LIMIT: shocks/delays"),
        "duplicate_across_lists": (lambda c: None, [SHOCK], [{"id": "s", "operationStartShiftPeriods": 1}], "DUPLICATE_ID: scenario.id"),
        "unknown_driver": (lambda c: None, [dict(SHOCK, driver="interest")], [], "SHOCK_DOMAIN: shocks"),
        "unknown_phase": (lambda c: None, [dict(SHOCK, appliesTo="exit")], [], "SHOCK_DOMAIN: shocks"),
        "multiplier_above_ten": (lambda c: None, [dict(SHOCK, multiplierPpm=10_000_001)], [], "INVALID_INTEGER: multiplierPpm"),
        "zero_delay": (lambda c: None, [], [{"id": "d", "operationStartShiftPeriods": 0}], "INVALID_INTEGER: operationStartShiftPeriods"),
        "bad_id": (lambda c: None, [dict(SHOCK, id="a b")], [], "INVALID_ID: shocks.id"),
        "shock_extra": (lambda c: None, [dict(SHOCK, floorPpm=1)], [], "INPUT_FIELDS: shocks"),
        "extra_field": (lambda c: c.update(seed=1), [SHOCK], [], "INPUT_FIELDS: project_finance_sensitivity"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), [SHOCK], [], "ASSURANCE_POLICY: requestedAssurance"),
    }
    SCHEMA_WIDER = {"no_scenarios", "duplicate_across_lists"}

    def test_typed_refusals(self):
        limitations = " ".join(S_DECL["limitations"])
        codes = {*S_DECL["errors"]["modelCodes"], *S_DECL["errors"]["sharedCodes"]}
        for name, (mutate, shocks, delays, expected) in self.REFUSALS.items():
            with self.subTest(name):
                config = sensitivity(shocks=copy.deepcopy(shocks), delays=copy.deepcopy(delays))
                mutate(config)
                with self.assertRaises(NumericalError) as raised:
                    project_finance_sensitivity(config)
                self.assertEqual(str(raised.exception), expected)
                code = expected.split(":")[0]
                self.assertIn(code, codes)
                errors = list(S_IN.iter_errors(config))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(errors, [])
                    self.assertIn(f"({code})", limitations)
                else:
                    self.assertNotEqual(errors, [])


class JointStressRederived(unittest.TestCase):
    SCENARIOS = (jscenario("a-base", 500_000), jscenario("b-overrun", 300_000, capex=1_200_000, revenue=900_000),
                 jscenario("c-late", 200_000, capex=1_100_000, revenue=800_000, delay=2))

    def test_rows_covariance_and_incidence_by_hand(self):
        result = project_finance_joint_stress(joint(*copy.deepcopy(self.SCENARIOS)))
        self.assertEqual(list(J_OUT.iter_errors(result)), [])
        project = J_EXAMPLE["input"]["base"]
        rows = {r["id"]: r for r in result["scenarios"]}
        self.assertEqual(list(rows), ["a-base", "b-overrun", "c-late"])
        for s in self.SCENARIOS:
            with self.subTest(s["id"]):
                config = hand_shock(project, "constructionCapexMinor", s["constructionCapexMultiplierPpm"], "construction")
                config = hand_shock(config, "revenueMinor", s["operatingRevenueMultiplierPpm"], "operation")
                config, dropped = hand_delay(config, s["operationDelayPeriods"])
                for key, value in kernel_summary(config).items():
                    self.assertEqual(rows[s["id"]][key], value, key)
                self.assertEqual(rows[s["id"]]["operatingDriversDroppedBeyondHorizon"], dropped)
        self.assertEqual(sum(r["drawCount"] for r in rows.values()), 200)
        # Weighted covariance with weights w/1e6: E[XY] - E[X]E[Y], reported in ppm^2 (capex x revenue) units.
        w = [Fraction(s["weightPpm"], 1_000_000) for s in self.SCENARIOS]
        cov = lambda x, y: (sum(wi * xi * yi for wi, xi, yi in zip(w, x, y))
                            - sum(wi * xi for wi, xi in zip(w, x)) * sum(wi * yi for wi, yi in zip(w, y)))
        capex = [s["constructionCapexMultiplierPpm"] for s in self.SCENARIOS]
        revenue = [s["operatingRevenueMultiplierPpm"] for s in self.SCENARIOS]
        delay = [s["operationDelayPeriods"] for s in self.SCENARIOS]
        # capex mean 1,080,000; revenue mean 0.5*1e6 + 0.3*0.9e6 + 0.2*0.8e6 = 930,000.
        self.assertEqual(sum(wi * c for wi, c in zip(w, capex)), 1_080_000)
        self.assertEqual(sum(wi * r for wi, r in zip(w, revenue)), 930_000)
        covariance = result["weightedCovariance"]
        self.assertEqual(frac(covariance["capexRevenuePpmSquared"]), cov(capex, revenue))
        self.assertEqual(frac(covariance["capexDelayPpmPeriods"]), cov(capex, delay))
        self.assertEqual(frac(covariance["revenueDelayPpmPeriods"]), cov(revenue, delay))
        self.assertLess(cov(capex, revenue), 0)
        for name, predicate in (("blockedPath", lambda r: r["computationStatus"] != "computed"),
                                ("observedFundingShortfall", lambda r: int(r["totalFundingShortfallMinor"]) > 0),
                                ("observedCovenantBreach", lambda r: bool(r["breachDates"]))):
            hit = [r for r in rows.values() if predicate(r)]
            count = sum(r["drawCount"] for r in hit)
            self.assertEqual(result["incidence"][name], {"exactConditionalWeightPpm": sum(r["weightPpm"] for r in hit),
                                                         "sampleCount": count,
                                                         "sampleFraction": {"numerator": str(Fraction(count, 200).numerator),
                                                                            "denominator": str(Fraction(count, 200).denominator)}})

    def test_seed_changes_draw_counts_never_values(self):
        first = project_finance_joint_stress(joint(*copy.deepcopy(self.SCENARIOS), seed=1))
        second = project_finance_joint_stress(joint(*copy.deepcopy(self.SCENARIOS), seed=2))
        strip = lambda result: [{k: v for k, v in r.items() if k != "drawCount"} for r in result["scenarios"]]
        self.assertEqual(strip(first), strip(second))
        self.assertEqual(first["weightedCovariance"], second["weightedCovariance"])

    def test_proof_required_is_blocked(self):
        config = joint(*copy.deepcopy(self.SCENARIOS))
        config["requestedAssurance"] = "proof_required"
        result = project_finance_joint_stress(config)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(J_OUT.iter_errors(result)), [])

    REFUSALS = {
        "weights_short": (lambda c: c["scenarios"][0].update(weightPpm=499_999), "JOINT_WEIGHT_TOTAL: scenarios.weightPpm"),
        "duplicate_id": (lambda c: c["scenarios"][1].update(id="a-base"), "DUPLICATE_ID: scenario.id"),
        "operation_only": (lambda c: c["base"].update(periods=[p for p in c["base"]["periods"] if p["phase"] == "operation"]),
                           "JOINT_STRESS_REQUIRES_BOTH_PHASES: base.periods"),
        "no_scenarios": (lambda c: c.update(scenarios=[]), "JOINT_SCENARIO_LIMIT: scenarios"),
        "capex_below_one": (lambda c: c["scenarios"][0].update(constructionCapexMultiplierPpm=999_999),
                            "INVALID_INTEGER: constructionCapexMultiplierPpm"),
        "zero_weight": (lambda c: c["scenarios"][0].update(weightPpm=0), "INVALID_INTEGER: weightPpm"),
        "zero_draws": (lambda c: c.update(draws=0), "INVALID_INTEGER: draws"),
        "scenario_extra": (lambda c: c["scenarios"][0].update(note="x"), "INPUT_FIELDS: scenario"),
        "extra_field": (lambda c: c.update(shocks=[]), "INPUT_FIELDS: project_finance_joint_stress"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), "ASSURANCE_POLICY: requestedAssurance"),
    }
    SCHEMA_WIDER = {"weights_short", "duplicate_id", "operation_only"}

    def test_typed_refusals(self):
        limitations = " ".join(J_DECL["limitations"])
        codes = {*J_DECL["errors"]["modelCodes"], *J_DECL["errors"]["sharedCodes"]}
        for name, (mutate, expected) in self.REFUSALS.items():
            with self.subTest(name):
                config = joint(*copy.deepcopy(self.SCENARIOS))
                mutate(config)
                with self.assertRaises(NumericalError) as raised:
                    project_finance_joint_stress(config)
                code = raised.exception.code
                self.assertEqual(str(raised.exception), expected)
                self.assertIn(code, codes)
                errors = list(J_IN.iter_errors(config))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(errors, [])
                    self.assertIn(f"({code})", limitations)
                else:
                    self.assertNotEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
