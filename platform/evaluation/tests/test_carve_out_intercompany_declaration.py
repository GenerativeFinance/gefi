"""GF-M26 carve-out-intercompany-1.0.0 declaration held to its producer, the unchanged 1.0.0 contract and a
hand-derived dated elimination (#139). Arithmetic on a public synthetic segment only: no separation or accounting
policy, mapping or ledger data is approved."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.carve_out import carve_out
from gefi_quant.carve_out_intercompany import carve_out_intercompany
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "carve-out-intercompany-1.0.0"
BASE_KEYS = ("separation", "ledgerLines", "dependencies", "unmappedPolicy")


class CarveOutIntercompanyDeclaration(unittest.TestCase):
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
        self.assertEqual(self.declaration["modelDefinitionId"], self.base["modelDefinitionId"])

    def test_producer_and_historical_evidence_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{carve_out_intercompany.__module__}.{carve_out_intercompany.__name__}")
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

    def test_dependencies_are_the_import_closure_and_pin_carve_out_1_0_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(set(pins), closure)
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])

    def test_carve_out_1_0_0_contract_is_embedded_verbatim(self):
        base_in, base_out = self.base["inputSchema"], self.base["outputSchema"]
        new_in, new_out = self.declaration["inputSchema"], self.declaration["outputSchema"]
        for key, schema in base_in["properties"].items():
            self.assertEqual(new_in["properties"][key], schema, key)
        for key, schema in base_in["$defs"].items():
            self.assertEqual(new_in["$defs"][key], schema, key)
        self.assertEqual(new_out["$defs"]["carveOut100"],
                         {k: v for k, v in base_out.items() if k not in ("$schema", "$defs")})
        for key, schema in base_out["$defs"].items():
            self.assertEqual(new_out["$defs"][key], schema, key)
        self.assertEqual(set(new_in["required"]), set(base_in["required"]) | {"intercompany"})

    def test_frozen_gf_m26_cases_replay_and_conform(self):
        replay(self.declaration["evidence"]["historical"]["profile"])
        observed = json.loads((PLATFORM / self.declaration["evidence"]["historical"]["observations"]["path"]).read_text())
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                start = case["input"]["separation"]["periods"][0]["startDate"]
                value = {**deepcopy(case["input"]), "intercompany": {"eliminationDate": start, "balances": []}}
                self.assertTrue(self.valid(self.inputs, value))
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        carve_out_intercompany(value)
                    self.assertIn(raised.exception.code, self.codes)
                    continue
                result = carve_out_intercompany(value)
                self.assertEqual(result["carveOut"], case["observed"])
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected), list(self.outputs.iter_errors(expected))[:1])
        self.assertEqual(carve_out_intercompany(deepcopy(value)), expected)
        self.assertEqual(expected["carveOut"], carve_out({k: deepcopy(value[k]) for k in BASE_KEYS}))
        balances = value["intercompany"]["balances"]
        owed = lambda cr: sum(int(b["amountMinor"]) for b in balances if b["creditor"] == cr)
        combined = expected["combinedElimination"]
        self.assertEqual(combined["throughDateExclusive"], value["separation"]["periods"][0]["startDate"])
        self.assertEqual(combined["eliminatedMinor"], str(owed("parent") + owed("spin")))
        self.assertEqual(combined["parent"]["receivableFromCounterpartyMinor"], combined["spin"]["payableToCounterpartyMinor"])
        sep = expected["atSeparation"]
        for p, key in (("parent", "parentOpeningCashMinor"), ("spin", "spinOpeningCashMinor")):
            settled = sum((1 if b["creditor"] == p else -1) * int(b["amountMinor"]) for b in balances
                          if b["treatment"] == "settle_in_cash")
            after = int(value["separation"][key]) + settled
            self.assertEqual((sep[p]["cashChangeMinor"], sep[p]["openingCashAfterSettlementMinor"],
                              sep[p]["settlementFundingGapMinor"]), (str(settled), str(after), str(max(0, -after))))
        self.assertEqual(expected["unresolvedBalanceIds"],
                         sorted(b["id"] for b in balances if b["treatment"] == "unresolved"))

    def test_declared_refusals_are_raised(self):
        for code, mutate in (
            ("INTERCOMPANY_ELIMINATION_DATE", lambda v: v["intercompany"].update(eliminationDate="2026-03-01")),
            ("INTERCOMPANY_DATE_ORDER", lambda v: v["intercompany"]["balances"][0].update(originatedOn="2026-02-02")),
            ("INTERCOMPANY_COUNTERPARTY", lambda v: v["intercompany"]["balances"][0].update(debtor="parent")),
            ("DUPLICATE_INTERCOMPANY_ID", lambda v: v["intercompany"]["balances"][1].update(id="ic-loan")),
        ):
            with self.subTest(code=code):
                value = deepcopy(self.example["input"])
                mutate(value)
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    carve_out_intercompany(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])
                self.assertIn(code, " ".join(self.declaration["limitations"]))

    def test_blocked_and_unresolved_states_conform(self):
        value = deepcopy(self.example["input"])
        value["ledgerLines"][0] = {**value["ledgerLines"][0], "perimeter": "unmapped", "poolId": None}
        blocked = carve_out_intercompany(value)
        self.assertEqual(blocked["eliminationStatus"], "blocked_carve_out")
        self.assertTrue(self.valid(self.outputs, blocked))
        bad = {**deepcopy(self.example["output"]), "eliminationStatus": "computed"}
        self.assertFalse(self.valid(self.outputs, bad))


if __name__ == "__main__":
    unittest.main()
