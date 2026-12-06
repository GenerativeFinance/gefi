"""GF-M19 version declaration conformance and pull-request numerical invariants (#132).

The declaration (declarations/liquidation-1.0.0.json) is what a registry version of liquidation-1.0.0 binds as its
configuration. These tests hold it to the producer: every frozen reference input it accepts validates against the
declared input schema, every output against the declared output schema, and every rejection uses a declared error
code. They also run the reconciliation invariants of the registered GF-M19 criteria over the frozen population and
its perturbation grid, and replay the published worked example byte for byte. Arithmetic agreement only: no
predictive or recovery-forecasting claim.
"""
from copy import deepcopy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import unittest

import jsonschema

from gefi_quant.cash import NumericalError
from gefi_quant.liquidation import liquidation

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARATION_PATH = ENGINE / "declarations" / "liquidation-1.0.0.json"
DECLARATION = json.loads(DECLARATION_PATH.read_text())
STUDY = json.loads((ENGINE / "tests" / "reference_studies" / "liquidation-2026-12-04-inputs.json").read_text())
EXAMPLE_PATH = PLATFORM / "docs" / "financial" / "examples" / "gfm19-worked-example.json"
SCALES = (500000, 750000, 1000000)


def validator(schema):
    jsonschema.Draft202012Validator.check_schema(schema)
    return jsonschema.Draft202012Validator(schema)


INPUT = validator(DECLARATION["inputSchema"])
OUTPUT = validator(DECLARATION["outputSchema"])


def scaled(config, scale):
    config = deepcopy(config)
    for asset in config["assets"]:
        asset["recoveryPpm"] = asset["recoveryPpm"] * scale // 1000000
    return config


def computed_population():
    for case in STUDY["cases"]:
        if any(check["path"] == "errorCode" for check in case["checks"]):
            continue
        for scale in SCALES:
            yield case["id"], scale, scaled(case["input"], scale)


def code_of(config):
    try:
        liquidation(config)
    except NumericalError as error:
        return error.code
    return None


def estate():
    return json.loads(EXAMPLE_PATH.read_text())["input"]


class DeclarationIdentityTests(unittest.TestCase):
    def test_declaration_names_the_producer_and_registered_evidence(self):
        producer = DECLARATION["producer"]
        self.assertEqual((DECLARATION["modelDefinitionId"], DECLARATION["experimentId"]), ("model-liquidation-valuation", "GF-M19"))
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        self.assertTrue((PLATFORM / producer["path"]).is_file())
        self.assertEqual(f"gefi_quant.{STUDY['module']}.{STUDY['entry']}", producer["entry"])
        self.assertEqual(liquidation(estate())["modelVersion"], producer["version"])
        evidence = DECLARATION["evidence"]
        protocol_bytes = (PLATFORM / evidence["protocol"]).read_bytes()
        self.assertEqual(hashlib.sha256(protocol_bytes).hexdigest(), evidence["protocolSha256"])
        protocol = json.loads(protocol_bytes)
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"]),
                         ("GF-M19", DECLARATION["modelDefinitionId"], producer["module"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (evidence["referenceStudy"], evidence["referenceStudyInputSha256"]))

    def test_declaration_states_every_required_property(self):
        for key in ("inputSchema", "outputSchema", "units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "errors"):
            self.assertTrue(DECLARATION[key], key)


class SchemaConformanceTests(unittest.TestCase):
    def test_every_computed_reference_input_and_output_conforms(self):
        count = 0
        for case_id, scale, config in computed_population():
            with self.subTest(case=case_id, scale=scale):
                self.assertEqual(list(INPUT.iter_errors(config)), [])
                self.assertEqual(list(OUTPUT.iter_errors(liquidation(config))), [])
                count += 1
        self.assertEqual(count, 21)

    def test_every_reference_rejection_uses_a_declared_code(self):
        rejected = [case for case in STUDY["cases"] if any(check["path"] == "errorCode" for check in case["checks"])]
        self.assertEqual(len(rejected), 3)
        for case in rejected:
            expected = next(check["expected"] for check in case["checks"] if check["path"] == "errorCode")
            self.assertEqual(code_of(case["input"]), expected)
            self.assertIn(expected, DECLARATION["errors"])

    def test_each_declared_error_is_reachable_and_schema_rejects_the_input(self):
        def change(mutator):
            config = estate()
            mutator(config)
            return config

        cases = {
            "INPUT_FIELDS": change(lambda c: c.pop("claims")),
            "INVALID_AMOUNT": change(lambda c: c.update(openingCashMinor=500)),
            "AMOUNT_RANGE": change(lambda c: c["assets"][0].update(bookMinor="9223372036854775807", recoveryPpm=2000000)),
            "NEGATIVE_DOMAIN": change(lambda c: c.update(estateCostsMinor="-1")),
            "INVALID_INTEGER": change(lambda c: c["claims"][0].update(priority=1001)),
            "INVALID_CURRENCY": change(lambda c: c.update(currency="usd")),
            "INVALID_DATE": change(lambda c: c.update(valuationDate="2026-02-30")),
            "LIQUIDATION_POLICY": change(lambda c: c.update(priorityPolicy="absolute_priority")),
            "ESTATE_LIMIT": change(lambda c: c.update(claims=[{"id": f"c{i}", "priority": 0, "allowedClaimMinor": "1", "contested": False} for i in range(501)])),
            "LEDGER_ID": change(lambda c: c["claims"][0].update(id="-lender")),
            "ASSET_ID_DATE": change(lambda c: c["assets"][0].update(realisationDate="2027-01-01")),
            "CLAIM_ID_TERMS": change(lambda c: c["claims"][1].update(contested="no")),
        }
        self.assertEqual(sorted(cases), sorted(DECLARATION["errors"]))
        for code, config in cases.items():
            with self.subTest(code=code):
                self.assertEqual(code_of(config), code)
        # Inputs the schema alone can see are rejected by it too; date order, realisation window, duplicate ids and
        # 64-bit overflow are cross-field rules the producer enforces.
        for code in ("INPUT_FIELDS", "INVALID_AMOUNT", "NEGATIVE_DOMAIN", "INVALID_INTEGER", "INVALID_CURRENCY",
                     "LIQUIDATION_POLICY", "ESTATE_LIMIT", "LEDGER_ID", "CLAIM_ID_TERMS"):
            with self.subTest(schema=code):
                self.assertNotEqual(list(INPUT.iter_errors(cases[code])), [])


class ReconciliationInvariantTests(unittest.TestCase):
    """The registered GF-M19 allocation-residual and overpaid-claim criteria, recomputed in PR CI."""

    def test_allocations_plus_retained_cash_equal_distributable_proceeds(self):
        for case_id, scale, config in computed_population():
            with self.subTest(case=case_id, scale=scale):
                out = liquidation(config)
                net = int(out["netEstateCashMinor"])
                distributable = max(0, net)
                claims = {claim["id"]: int(claim["allowedClaimMinor"]) for claim in config["claims"]}
                paid = sum(int(row["paidMinor"]) for row in out["claims"])
                reserved = sum(int(row["reservedMinor"]) for row in out["claims"])
                self.assertEqual((paid, reserved), (int(out["paidMinor"]), int(out["contestedReserveMinor"])))
                self.assertEqual(paid + reserved + int(out["retainedResidualMinor"]), distributable)
                self.assertEqual(int(out["terminalFundingGapMinor"]), max(0, -net))
                self.assertEqual(out["conservationResidualMinor"], "0")
                for row in out["claims"]:
                    total = int(row["paidMinor"]) + int(row["reservedMinor"])
                    self.assertLessEqual(total, claims[row["id"]])
                    self.assertEqual(total + int(row["unpaidUnreservedMinor"]), claims[row["id"]])
                if out["computationStatus"] == "blocked_unresolved_priorities":
                    self.assertEqual((paid, reserved), (0, 0))

    def test_unresolved_priority_blocks_allocation_without_guessing(self):
        config = estate()
        config["claims"][4]["priority"] = None
        out = liquidation(config)
        self.assertEqual((out["computationStatus"], out["unresolvedPriorityCount"]), ("blocked_unresolved_priorities", 1))
        self.assertEqual((out["paidMinor"], out["contestedReserveMinor"], out["retainedResidualMinor"]), ("0", "0", "120000"))
        self.assertEqual(list(OUTPUT.iter_errors(out)), [])

    def test_reexecution_is_byte_identical(self):
        for case_id, scale, config in computed_population():
            first = json.dumps(liquidation(config), sort_keys=True)
            self.assertEqual(json.dumps(liquidation(deepcopy(config)), sort_keys=True), first, (case_id, scale))


class WorkedExampleTests(unittest.TestCase):
    """docs/financial/examples/gfm19-worked-example.json: one partially funded estate, hand derived."""

    def test_published_outputs_replay_exactly(self):
        example = json.loads(EXAMPLE_PATH.read_text())
        self.assertEqual(liquidation(example["input"]), example["output"])
        blocked = deepcopy(example["input"])
        for change in example["unresolvedPriorityVariant"]["changes"]:
            blocked["claims"][change["claimIndex"]]["priority"] = change["priority"]
        self.assertEqual(liquidation(blocked), example["unresolvedPriorityVariant"]["output"])

    def test_hand_derivation(self):
        out = liquidation(estate())
        # Cash: 500.00 opening - 150.00 costs; inventory 1,000.00 x 60% - 50.00; receivables 400.00 x 75%.
        self.assertEqual(out["netEstateCashMinor"], str(50000 - 15000 + (60000 - 5000) + 30000))
        rows = {row["id"]: row for row in out["claims"]}
        self.assertEqual(rows["secured-lender"]["paidMinor"], "30000")
        self.assertEqual((rows["employee-wages"]["paidMinor"], rows["tax-authority"]["reservedMinor"]), ("12000", "8000"))
        # Rank 2 shares the remaining 700.00 pro rata 900 : 450; 46,666.67 and 23,333.33 floor to 46,666 and 23,333,
        # and the one leftover cent goes to the larger remainder (trade creditors).
        remaining = 120000 - 30000 - 20000
        self.assertEqual(Fraction(remaining * 90000, 135000), Fraction(140000, 3))
        self.assertEqual((rows["trade-creditors"]["paidMinor"], rows["landlord"]["paidMinor"]), ("46667", "23333"))
        self.assertEqual(rows["landlord"]["cashRecoveryRatio"], {"numerator": "23333", "denominator": "45000"})
        self.assertEqual((out["paidMinor"], out["contestedReserveMinor"], out["retainedResidualMinor"]), ("112000", "8000", "0"))


if __name__ == "__main__":
    unittest.main()
