"""GF-M25 spin-off-1.1.0 declaration held to its producer, the unchanged 1.0.0 contract and a hand-reconciled
separation balance sheet (#138).

Arithmetic on a public synthetic balance sheet only: no perimeter mapping, debt assumption or accounting policy is
approved.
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
from gefi_quant.cash import NumericalError
from gefi_quant.spin_off import spin_off
from gefi_quant.spin_off_perimeter import spin_off_perimeter

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "spin-off-1.1.0"


def largest_remainder(total, drivers):
    exact = {k: Fraction(total * d, sum(drivers.values())) for k, d in drivers.items()}
    floor = {k: v.numerator // v.denominator for k, v in exact.items()}
    for k in sorted(exact, key=lambda k: (-(exact[k] - floor[k]), k))[: total - sum(floor.values())]:
        floor[k] += 1
    return floor


class SpinOffPerimeterDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.base = json.loads((DECLARATIONS / "spin-off-1.0.0.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["spinOffCodes"]) | set(errors["sharedCodes"])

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
        self.assertEqual(producer["entry"], f"{spin_off_perimeter.__module__}.{spin_off_perimeter.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        historical = self.declaration["evidence"]["historical"]
        for item in (producer, *producer["dependencies"], historical["declaration"], historical["protocol"],
                     historical["inputs"], historical["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The admitted GF-M25 plan still measures spin-off-1.0.0 in gefi_quant.spin_off, not this module.
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[historical["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]),
                         (historical["version"], self.base["producer"]["entry"]))
        self.assertNotEqual(producer["module"], self.base["producer"]["module"])
        protocol = json.loads((PLATFORM / historical["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"],
                          self.base["producer"]["module"]))
        observed = json.loads((PLATFORM / historical["observations"]["path"]).read_text())
        self.assertEqual(observed["moduleSha256"], self.base["producer"]["sha256"])

    def test_dependencies_are_the_producer_import_closure_and_pin_spin_off_1_0_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])

    def test_spin_off_1_0_0_contract_is_embedded_verbatim(self):
        base_in, base_out = self.base["inputSchema"], self.base["outputSchema"]
        new_in, new_out = self.declaration["inputSchema"], self.declaration["outputSchema"]
        self.assertEqual(new_in["$defs"]["separation100"],
                         {k: v for k, v in base_in.items() if k not in ("$schema", "$defs")})
        self.assertEqual(new_out["$defs"]["spinOff100"],
                         {k: v for k, v in base_out.items() if k not in ("$schema", "$defs")})
        for base, new in ((base_in, new_in), (base_out, new_out)):
            for key, schema in base["$defs"].items():
                self.assertEqual(new["$defs"][key], schema, key)

    def test_frozen_gf_m25_cases_replay_and_conform_through_1_1_0(self):
        replay(self.declaration["evidence"]["historical"]["profile"])
        observed = json.loads((PLATFORM / self.declaration["evidence"]["historical"]["observations"]["path"]).read_text())
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                value = {"separation": case["input"], "balanceSheet": None}
                self.assertTrue(self.valid(self.inputs, value))
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        spin_off_perimeter(value)
                    self.assertEqual(raised.exception.code, case["observed"]["errorCode"])
                    self.assertIn(raised.exception.code, self.codes)
                    continue
                result = spin_off_perimeter(value)
                self.assertEqual(result["spinOff"], case["observed"])
                self.assertEqual(result["perimeterStatus"], "not_supplied")
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected), list(self.outputs.iter_errors(expected))[:1])
        self.assertEqual(spin_off_perimeter(deepcopy(value)), expected)
        self.assertEqual(expected["spinOff"], spin_off(value["separation"]))
        sheet, perimeter = value["balanceSheet"], expected["perimeter"]
        sides = {s: {c: 0 for c in ("cash", "operating_asset", "operating_liability", "debt")}
                 for s in ("parent", "spin", "combined")}
        repaid = 0
        for line, row in zip(sheet["lines"], perimeter["lines"]):
            total, back = int(line["amountMinor"]), int(line["repaidAtSeparationMinor"])
            rest = total - back
            split = {"specific_parent": lambda: {"parent": rest, "spin": 0},
                     "specific_spin": lambda: {"parent": 0, "spin": rest},
                     "explicit_amounts": lambda: {"parent": int(line["parentMinor"]), "spin": int(line["spinMinor"])},
                     "pro_rata_driver": lambda: largest_remainder(
                         rest, {"parent": int(line["parentDriver"]), "spin": int(line["spinDriver"])})}[line["method"]]()
            with self.subTest(line=line["id"]):
                self.assertEqual((row["parentMinor"], row["spinMinor"]), (str(split["parent"]), str(split["spin"])))
                self.assertEqual(split["parent"] + split["spin"] + back, total)
            for side in ("parent", "spin"):
                sides[side][line["category"]] += split[side]
            sides["combined"][line["category"]] += total
            repaid += back
        combined = sides["combined"]
        equity = combined["cash"] + combined["operating_asset"] - combined["operating_liability"] - combined["debt"]
        self.assertEqual(equity, int(sheet["combinedEquityMinor"]))
        new_debt, distribution = int(sheet["spinNewDebtMinor"]), int(sheet["spinDistributionToParentMinor"])
        cash = {"parent": sides["parent"]["cash"] - repaid + distribution,
                "spin": sides["spin"]["cash"] + new_debt - distribution}
        debt = {"parent": sides["parent"]["debt"], "spin": sides["spin"]["debt"] + new_debt}
        self.assertEqual((cash["parent"], cash["spin"]), (int(value["separation"]["parentOpeningCashMinor"]),
                                                          int(value["separation"]["spinOpeningCashMinor"])))
        net = {}
        for side in ("parent", "spin"):
            net[side] = (cash[side] + sides[side]["operating_asset"] - sides[side]["operating_liability"]
                         - debt[side])
            self.assertEqual(perimeter[side], {
                "cashMinor": str(cash[side]), "operatingAssetsMinor": str(sides[side]["operating_asset"]),
                "operatingLiabilitiesMinor": str(sides[side]["operating_liability"]), "debtMinor": str(debt[side]),
                "netDebtMinor": str(debt[side] - cash[side]), "netAssetsMinor": str(net[side])})
        self.assertEqual(net["parent"] + net["spin"], equity)
        self.assertEqual((net["parent"], net["spin"], equity), (176, 239, 415))
        # Receivables 100 on usage 1:2: exact 33 1/3 and 66 2/3; the spare unit goes to the larger remainder.
        self.assertEqual(largest_remainder(100, {"parent": 1, "spin": 2}), {"parent": 33, "spin": 67})
        closing = expected["spinOff"]["periods"][0]
        self.assertEqual((closing["parentClosingCashMinor"], closing["spinClosingCashMinor"]), ("438", "147"))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["perimeter"]["equityConservationResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["cashLinkResidualMinor"] = "-1"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["combinedBalanceResidualMinor"] = "2"; forgeries.append(f)
        f = deepcopy(good); f["perimeterStatus"] = "not_supplied"; forgeries.append(f)
        f = deepcopy(good); f["perimeterStatus"] = "blocked_unmapped_balance"; forgeries.append(f)
        f = deepcopy(good); f["modelVersion"] = "spin-off-1.0.0"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["lines"][0]["method"] = "unmapped"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["lines"][2]["basis"] = "usage"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["lines"][1]["repaidAtSeparationMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["perimeter"]["spin"]["debtMinor"] = "-1"; forgeries.append(f)
        f = deepcopy(good); f["spinOff"]["historicalResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["unmappedBalanceIds"] = ["plant"]; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_unmapped_line_output_conforms_and_keeps_spin_off(self):
        value = deepcopy(self.example["input"])
        value["balanceSheet"]["lines"][2].update(method="unmapped")
        self.assertTrue(self.valid(self.inputs, value))
        result = spin_off_perimeter(value)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual((result["perimeterStatus"], result["unmappedBalanceIds"], result["perimeter"]),
                         ("blocked_unmapped_balance", ["plant"], None))
        self.assertEqual(result["spinOff"], self.example["output"]["spinOff"])

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); del v["balanceSheet"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["goodwillMinor"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"][0]["category"] = "goodwill"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"][2]["basis"] = "usage"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"][0]["parentMinor"] = "1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"][1]["repaidAtSeparationMinor"] = "1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"][3]["amountMinor"] = "-150"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["spinNewDebtMinor"] = 100; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["asOf"] = "2026-1-1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["balanceSheet"]["lines"] = []; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    spin_off_perimeter(value)
                self.assertIn(raised.exception.code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        def change(fn):
            v = deepcopy(self.example["input"]); fn(v["balanceSheet"], v["separation"]); return v
        expected = [
            (change(lambda b, s: b.update(combinedEquityMinor="416")), "BALANCE_SHEET_RECONCILIATION"),
            (change(lambda b, s: s.update(spinOpeningCashMinor="33")), "PERIMETER_CASH_LINK"),
            (change(lambda b, s: b.update(asOf="2025-12-31")), "BALANCE_SHEET_DATE"),
            (change(lambda b, s: b["lines"][0].update(parentDriver="601")), "ALLOCATION_DRIVER"),
            (change(lambda b, s: b["lines"][4].update(spinMinor="39")), "LINE_CONSERVATION"),
            (change(lambda b, s: b["lines"][5].update(repaidAtSeparationMinor="201")), "LINE_CONSERVATION"),
            (change(lambda b, s: b["lines"].append(deepcopy(b["lines"][0]))), "DUPLICATE_BALANCE_LINE"),
        ]
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    spin_off_perimeter(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
