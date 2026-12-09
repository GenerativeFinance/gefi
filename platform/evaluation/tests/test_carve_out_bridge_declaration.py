"""GF-M26 carve-out-1.1.0 declaration held to its producer, the unchanged 1.0.0 contract and a hand-derived month bridge (#139).

Arithmetic on a public synthetic segment only: no allocation or accrual policy, mapping or ledger data is approved.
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
from gefi_quant.carve_out import carve_out
from gefi_quant.carve_out_bridge import carve_out_monthly_bridge
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "carve-out-1.1.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


class CarveOutBridgeDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.base = json.loads((DECLARATIONS / "carve-out-1.0.0.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["carveOutCodes"]) | set(errors["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        self.assertEqual(self.declaration["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_producer_and_historical_evidence_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"],
                         f"{carve_out_monthly_bridge.__module__}.{carve_out_monthly_bridge.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        historical = self.declaration["evidence"]["historical"]
        for item in (producer, *producer["dependencies"], historical["declaration"], historical["protocol"],
                     historical["inputs"], historical["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The admitted GF-M26 plan still measures carve-out-1.0.0 in gefi_quant.carve_out, not this module.
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[historical["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]),
                         (historical["version"], self.base["producer"]["entry"]))
        self.assertNotEqual(producer["module"], self.base["producer"]["module"])
        protocol = json.loads((PLATFORM / historical["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"],
                          self.base["producer"]["module"]))

    def test_dependencies_are_the_producer_import_closure_and_pin_carve_out_1_0_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])

    def test_carve_out_1_0_0_contract_is_embedded_verbatim(self):
        base_in, base_out = self.base["inputSchema"], self.base["outputSchema"]
        new_in, new_out = self.declaration["inputSchema"], self.declaration["outputSchema"]
        for key, schema in base_in["properties"].items():
            self.assertEqual(new_in["properties"][key], schema, key)
        for key, schema in base_in["$defs"].items():
            self.assertEqual(new_in["$defs"][key], schema, key)
        embedded = {k: v for k, v in base_out.items() if k not in ("$schema", "$defs")}
        self.assertEqual(new_out["$defs"]["carveOut100"], embedded)
        for key, schema in base_out["$defs"].items():
            self.assertEqual(new_out["$defs"][key], schema, key)
        self.assertEqual(set(new_in["required"]), set(base_in["required"]) | {"monthlyBridge"})

    def test_frozen_gf_m26_cases_replay_and_conform_through_1_1_0(self):
        replay(self.declaration["evidence"]["historical"]["profile"])
        observed = json.loads((PLATFORM / self.declaration["evidence"]["historical"]["observations"]["path"]).read_text())
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                value = {**case["input"], "monthlyBridge": None}
                self.assertTrue(self.valid(self.inputs, value))
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        carve_out_monthly_bridge(value)
                    self.assertIn(raised.exception.code, self.codes)
                    continue
                result = carve_out_monthly_bridge(value)
                self.assertEqual(result["carveOut"], case["observed"])
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(carve_out_monthly_bridge(deepcopy(value)), expected)
        self.assertEqual(expected["carveOut"], carve_out({k: v for k, v in value.items() if k != "monthlyBridge"}))
        sep = value["separation"]
        # TSA overlap 15 Feb - 15 Apr inclusive: Feb 14/28, Mar 31/31, Apr 15/30 of the full-period fee.
        overlap = [(14, 28), (31, 31), (15, 30)]
        fees = [half_even(Fraction(int(p["fullPeriodTransitionFeeMinor"]) * a, b))
                for p, (a, b) in zip(sep["periods"], overlap)]
        self.assertEqual(fees, [12, 25, 18])  # 12.5 and 17.5 are ties resolved to the even integer
        net = lambda b: (int(b["receivablesMinor"]) + int(b["inventoryMinor"])
                         - int(b["payablesMinor"]) - int(b["accruedExpensesMinor"]))
        balances = [value["monthlyBridge"]["openingBalances"]] + [
            p["closingBalances"] for p in value["monthlyBridge"]["periods"]]
        nwc = [net(b) for b in balances]
        cash = accrual = int(sep["spinOpeningCashMinor"])
        rows = expected["months"]
        self.assertEqual(expected["openingNetWorkingCapitalMinor"], str(nwc[0]))
        for i, (p, fee, row) in enumerate(zip(sep["periods"], fees, rows)):
            shared = sum(int(x["spinCostMinor"]) for x in p["poolOutcomes"])
            contribution = (int(p["spinRevenueMinor"]) - int(p["spinDirectCostMinor"]) - shared
                            - int(p["spinNewCostMinor"]) - int(p["spinOneTimeCostMinor"]) - fee)
            change = nwc[i + 1] - nwc[i]
            cash += contribution - change
            accrual += contribution
            self.assertEqual(
                (row["pnl"]["transitionFeeMinor"], row["pnl"]["contributionMinor"], row["workingCapital"]["changeMinor"],
                 row["cashFlowMinor"], row["cashBasisClosingCashMinor"], row["accrualBasisClosingCashMinor"],
                 row["cumulativeWorkingCapitalChangeMinor"], row["cashFundingGapMinor"]),
                tuple(str(x) for x in (fee, contribution, change, contribution - change, cash, accrual,
                                       nwc[i + 1] - nwc[0], max(0, -cash))))
            self.assertEqual((row["pnlResidualMinor"], row["accrualToCashResidualMinor"]), ("0", "0"))
        self.assertEqual([r["cashBasisClosingCashMinor"] for r in rows], ["-1", "16", "74"])
        self.assertEqual(expected["bridgeStatus"], "computed_with_cash_funding_gap")

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["months"][1]["pnlResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["months"][0]["accrualToCashResidualMinor"] = "-1"; forgeries.append(f)
        f = deepcopy(good); f["bridgeStatus"] = "computed"; forgeries.append(f)  # February has a cash gap
        f = deepcopy(good); f["months"][0]["cashFundingGapMinor"] = "-1"; forgeries.append(f)
        f = deepcopy(good); f["modelVersion"] = "carve-out-1.0.0"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["bridgeStatus"] = "not_supplied"; forgeries.append(f)
        f = deepcopy(good); f["months"] = []; forgeries.append(f)
        f = deepcopy(good); f["carveOut"]["columns"] = None; forgeries.append(f)
        f = deepcopy(good); f["months"][0]["workingCapital"]["receivablesMinor"] = None; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_missing_and_blocked_outputs_conform(self):
        value = deepcopy(self.example["input"])
        value["monthlyBridge"]["periods"][2]["closingBalances"]["accruedExpensesMinor"] = None
        result = carve_out_monthly_bridge(value)
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual((result["bridgeStatus"], result["firstMissingPeriodIndex"], len(result["months"])),
                         ("blocked_missing_balance", 2, 2))
        value = deepcopy(self.example["input"])
        value["monthlyBridge"]["openingBalances"]["receivablesMinor"] = None
        result = carve_out_monthly_bridge(value)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual((result["months"], result["openingNetWorkingCapitalMinor"]), ([], None))
        value = deepcopy(self.example["input"])
        value["ledgerLines"].append({"id": "x", "kind": "revenue", "perimeter": "unmapped", "poolId": None,
                                     "amountMinor": "1"})
        result = carve_out_monthly_bridge(value)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual(result["bridgeStatus"], "blocked_carve_out")

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); del v["monthlyBridge"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["openingBalances"]["prepaidMinor"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"][0]["closingBalances"]["inventoryMinor"] = "-3"; cases.append(v)
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"][0]["closingBalances"]["inventoryMinor"] = 3; cases.append(v)
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"][0]["endExclusive"] = "2026-3-1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"] = []; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    carve_out_monthly_bridge(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"].pop()
        expected.append((v, "BRIDGE_PERIOD_COUNT"))
        v = deepcopy(self.example["input"]); v["monthlyBridge"]["periods"][0]["endExclusive"] = "2026-02-28"
        expected.append((v, "BRIDGE_PERIOD_ALIGNMENT"))
        frozen = json.loads((PLATFORM / self.declaration["evidence"]["historical"]["inputs"]["path"]).read_text())
        annual = {**frozen["cases"][0]["input"], "monthlyBridge": {
            "openingBalances": self.example["input"]["monthlyBridge"]["openingBalances"],
            "periods": [{"endExclusive": "2027-01-01",
                         "closingBalances": self.example["input"]["monthlyBridge"]["openingBalances"]}]}}
        expected.append((annual, "BRIDGE_PERIOD_NOT_MONTH"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    carve_out_monthly_bridge(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
