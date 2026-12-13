"""GF-M44 renewable-ppa-project-1.0.0 declaration: pins, recorded-evidence replay, hand-derived settlement cash, refusals.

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
from gefi_quant.renewable_ppa_project import VERSION, renewable_ppa_project  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
BASE_DECLARATION = QUANT / "declarations/project-finance-1.0.0.json"


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def r(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def config(contract=None, blocks=None, rule="settle_normally"):
    """The study's full-hedge case: 1 MW, one construction day then one operating day with 20 expenses.

    Blocks: 10 h at 5 MWh and reference 50; 14 h at 8 MWh and reference -50. Two-way CfD, strike 40, all volume hedged.
    """
    c = copy.deepcopy(EXAMPLE["input"])
    c["settlement"]["contract"].update(contract or {})
    c["settlement"]["negativePriceRule"] = rule
    if blocks is not None:
        c["settlement"]["periods"][0]["blocks"] = blocks
    return c


def run(c):
    result = renewable_ppa_project(c)
    assert list(OUTPUT.iter_errors(result)) == [], [e.message for e in OUTPUT.iter_errors(result)][:3]
    return result


class Evidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = renewable_ppa_project(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((DECLARATION["experimentId"], DECLARATION["issue"]), ("GF-M44", 156))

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

        walk("renewable_ppa_project")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_recorded_cases_replay_and_are_not_admitted(self):
        evidence = DECLARATION["evidence"]["recordedObservation"]
        self.assertEqual(sha(evidence["observations"]["path"]), evidence["observations"]["sha256"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual(hashlib.sha256(recorded["testLog"].encode()).hexdigest(), evidence["testLogSha256"])
        self.assertEqual((recorded["status"], recorded["experimentStatus"]), ("passed", "not_run"))
        for source in evidence["studySources"]:
            self.assertEqual(sha(source["path"]), source["sha256"], source["path"])
        producer = DECLARATION["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, evidence["studySources"])
        self.assertEqual([case["id"] for case in recorded["cases"]], evidence["cases"])

        def subset(expected, observed):
            """The study states expectations as a nested subset of the observed output."""
            if isinstance(expected, dict):
                return {k: subset(v, observed[k]) for k, v in expected.items()}
            if isinstance(expected, list):
                self.assertEqual(len(expected), len(observed))
                return [subset(e, o) for e, o in zip(expected, observed)]
            return observed
        for case in recorded["cases"]:
            with self.subTest(case["id"]):
                self.assertEqual(list(INPUT.iter_errors(case["input"])), [])
                self.assertEqual(renewable_ppa_project(copy.deepcopy(case["input"])), case["observed"])
                self.assertEqual(subset(case["expected"], case["observed"]), case["expected"])
        self.assertEqual(recorded["cases"][0]["input"], EXAMPLE["input"])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(producer["entry"], {p["producer"] for p in plans})

    def test_registered_protocol_does_not_measure_the_adapter(self):
        protocol = DECLARATION["evidence"]["registeredGfM44"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertNotIn("renewable_ppa_project", (ROOT / protocol["path"]).read_text())
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_embedded_schemas_cannot_drift_from_project_finance_1_0_0(self):
        defs = DECLARATION["inputSchema"]["$defs"]
        self.assertEqual(defs, DECLARATION["outputSchema"]["$defs"])
        if BASE_DECLARATION.exists():
            base = json.loads(BASE_DECLARATION.read_bytes())
            strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
            self.assertEqual(defs["project"], strip(base["inputSchema"]))
            self.assertEqual(defs["projectResult"], strip(base["outputSchema"]))
            for name, schema in {**base["inputSchema"]["$defs"], **base["outputSchema"]["$defs"]}.items():
                self.assertEqual(defs[name], schema, name)
        else:
            self.assertIn("#1057", " ".join(DECLARATION["contracts"].values()))


class WorkedAndRefused(unittest.TestCase):
    def bridge(self, c):
        result = run(c)
        row = result["cashBridge"][0]
        return result, (row["signedElectricityCashMinor"], row["electricityReceiptsMinor"], row["electricityPaymentsMinor"],
                        row["operatingExpensesWithSettlementMinor"])

    def test_hand_derived_contract_types(self):
        # G = 5 and 8 MWh, R = 50 and -50, strike K = 40.
        # Two-way CfD: market 5x50 - 8x50 = -150; difference (40-50)x5 + (40+50)x8 = 670; total 520.
        # Physical: K x V = 40 x 13 = 520 with no merchant residual (V = G).
        # One-way floor: market -150 + max(K-R, 0) x V = 0 + 90 x 8 = 720; total 570.
        # Baseload 0.5 MW: V = 5 and 7; CfD -150 + (-10)x5 + 90x7 = 430.
        cases = {"cfd": ({}, "520"), "physical": ({"type": "fixed_price_physical"}, "520"),
                 "floor": ({"type": "one_way_floor"}, "570"),
                 "baseload": ({"volumeType": "baseload_mw", "sharePpm": None, "baseloadMw": "0.5"}, "430")}
        for name, (contract, total) in cases.items():
            with self.subTest(name):
                result, bridge = self.bridge(config(contract))
                self.assertEqual(bridge, (total, total, "0", "20"))
                self.assertEqual(result["computationStatus"], "computed")
                operation = result["projectFinance"]["periods"][1]
                self.assertEqual(operation["cfadsMinor"], str(int(total) - 20))
        # Physical baseload 0.5 MW: V = 5 and 7, so the second block sells its 1 MWh surplus at the reference price.
        physical = run(config({"type": "fixed_price_physical", "volumeType": "baseload_mw", "sharePpm": None, "baseloadMw": "0.5"}))
        row = physical["settlement"]["periods"][0]
        # Contract 40 x (5 + 7) = 480; merchant 50 x 0 + (-50) x (8 - 7) = -50; total 430.
        self.assertEqual((row["contractSettlementMinorExact"], row["merchantResidualMinorExact"], row["totalRevenueMinor"]),
                         (r(480), r(-50), "430"))

    def test_negative_price_suspension_turns_into_a_payment(self):
        # Suspended on the negative block: V = 5 only; market -150 + (-10) x 5 = -200, posted as a 200 expense, not revenue.
        result, bridge = self.bridge(config(rule="suspend_when_reference_negative"))
        self.assertEqual(bridge, ("-200", "0", "200", "220"))
        row = result["settlement"]["periods"][0]
        self.assertEqual((row["suspendedContractMwh"]["numerator"], row["negativePriceBlocks"]), ("8", 1))
        self.assertEqual(result["projectFinance"]["periods"][1]["cfadsMinor"], "-220")

    def test_settlement_posts_half_even_once(self):
        # One-way floor at K = 0: the negative block nets to zero (-400 market + 400 floor), leaving R x G = 1 x G.
        for generation, posted, adjustment in (("0.5", "0", Fraction(-1, 2)), ("1.5", "2", Fraction(1, 2)),
                                               ("2.5", "2", Fraction(-1, 2))):
            with self.subTest(generation):
                blocks = [{"hours": 10, "generationMwh": generation, "referencePriceMinorPerMwh": "1"},
                          {"hours": 14, "generationMwh": "8", "referencePriceMinorPerMwh": "-50"}]
                result = run(config({"type": "one_way_floor", "strikeMinorPerMwh": "0"}, blocks))
                row = result["settlement"]["periods"][0]
                self.assertEqual((row["totalRevenueMinor"], row["roundingAdjustmentMinor"]), (posted, r(adjustment)))
                self.assertEqual(result["cashBridge"][0]["electricityReceiptsMinor"], posted)

    def test_unfunded_payment_reports_terminal_debt(self):
        # Strike -100: difference (-150)x5 + (-50)x8 = -1150; total -1300; expenses 1320 exceed the 460 opening cash.
        result, bridge = self.bridge(config({"strikeMinorPerMwh": "-100"}))
        self.assertEqual(bridge, ("-1300", "0", "1300", "1320"))
        self.assertEqual(result["computationStatus"], "blocked_terminal_debt")
        self.assertNotEqual(result["projectFinance"]["debtTailMinor"], "0")

    def test_proof_required_is_blocked(self):
        c = config()
        c["requestedAssurance"] = "proof_required"
        result = run(c)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_refusals_are_typed_and_schema_wider_codes_are_declared(self):
        settlement = lambda **kw: lambda c: c["settlement"].update(**kw)
        block = lambda **kw: lambda c: c["settlement"]["periods"][0]["blocks"][0].update(**kw)
        period = lambda i, **kw: lambda c: c["project"]["periods"][i].update(**kw)
        cases = {
            "money_context": (settlement(currency="EUR"), "PPA_PROJECT_MONEY_CONTEXT: settlement"),
            "revenue_supplied": (period(1, revenueMinor="1"), "PPA_PROJECT_REVENUE_ALREADY_SUPPLIED: revenueMinor"),
            "period_grid": (period(1, endExclusive="2027-01-04"), "PROJECT_PERIOD_GRID: project.periods"),
            "binding_id": (lambda c: c["settlement"]["periods"][0].update(id="2026-01-03"),
                           "PPA_PROJECT_PERIOD_BINDING: settlement.periods.id"),
            "binding_count": (lambda c: c["settlement"]["periods"].append(copy.deepcopy(c["settlement"]["periods"][0])),
                              "PPA_PROJECT_PERIOD_BINDING: settlement.periods"),
            "block_hours": (block(hours=9), "PPA_PROJECT_BLOCK_HOURS: settlement.periods.blocks"),
            "negative_generation": (block(generationMwh="-1"), "NEGATIVE_GENERATION: blocks.generationMwh"),
            "envelope": (block(generationMwh="11"), "GENERATION_ABOVE_ENVELOPE: blocks.generationMwh"),
            "baseload_capacity": (lambda c: c["settlement"]["contract"].update(volumeType="baseload_mw", sharePpm=None, baseloadMw="2"),
                                  "BASELOAD_ABOVE_CAPACITY: contract.baseloadMw"),
            "calendar_date": (period(0, startDate="2026-02-30"), "INVALID_DATE: startDate"),
            "volume_terms": (lambda c: c["settlement"]["contract"].update(baseloadMw="1"), "VOLUME_TERMS: contract.baseloadMw"),
            "phase": (period(0, phase="commissioning"), "PROJECT_PHASE: project.periods"),
            "contract_type": (lambda c: c["settlement"]["contract"].update(type="swap"), "CONTRACT_TYPE: contract.type"),
            "extra_field": (lambda c: c.update(extra=1), "INPUT_FIELDS: renewablePpaProject"),
            "assurance": (lambda c: c.update(requestedAssurance="maybe"), "ASSURANCE_POLICY: requestedAssurance"),
            "exponent_decimal": (block(generationMwh="5e0"), "INVALID_DECIMAL: blocks.generationMwh"),
        }
        schema_wider = {"money_context", "revenue_supplied", "period_grid", "binding_id", "binding_count", "block_hours",
                        "negative_generation", "envelope", "baseload_capacity", "calendar_date"}
        limitations = " ".join(DECLARATION["limitations"])
        codes = {code for group, values in DECLARATION["errors"].items() if group != "representation" for code in values}
        for name, (mutate, message) in cases.items():
            with self.subTest(name):
                c = config()
                mutate(c)
                with self.assertRaises(NumericalError) as raised:
                    renewable_ppa_project(c)
                self.assertEqual(str(raised.exception), message)
                code = message.split(":")[0]
                self.assertIn(code, codes)
                self.assertEqual(INPUT.is_valid(c), name in schema_wider)
                if name in schema_wider:
                    self.assertIn(f"({code})", limitations)


if __name__ == "__main__":
    unittest.main()
