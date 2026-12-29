"""GF-M35 declaration held to its engine, frozen study and hand arithmetic (#148). Made-up share classes only."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import unittest

from jsonschema import Draft202012Validator

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

from build_waterfall_declaration import documents, text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.waterfall import distribute_waterfall  # noqa: E402
from gfm_protocol_versions import load_protocol  # noqa: E402

NAME = "waterfall-1.0.0"


class WaterfallDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.published = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[key])
        cls.input, cls.output = (Draft202012Validator(cls.declaration[key]) for key in ("inputSchema", "outputSchema"))
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key != "representation" for code in codes}

    def changed(self, change):
        supplied = deepcopy(self.published["input"])
        change(supplied)
        return supplied

    def run_valid(self, supplied):
        self.input.validate(supplied)
        observed = distribute_waterfall(deepcopy(supplied))
        self.output.validate(observed)
        return observed

    def refused(self, supplied):
        with self.assertRaises(NumericalError) as error:
            distribute_waterfall(supplied)
        self.assertIn(error.exception.code, self.codes)
        return error.exception.code

    def test_files_are_what_the_generator_writes(self):
        written = dict(documents())
        self.assertEqual(len(written), 2)
        for file, document in written.items():
            self.assertEqual((DECLARATIONS / file).read_text(), text(document), file)

    def test_engine_protocol_and_study_are_the_registered_ones(self):
        producer, registered = self.declaration["producer"], self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        protocol, digest = load_protocol("GF-M35")
        self.assertEqual((registered["protocol"]["path"], digest), ("evaluation/gfm_protocols/GF-M35.json", registered["protocol"]["sha256"]))
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"], self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        refused = 0
        for case in cases:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    refused += 1
                    self.assertEqual(self.refused(case["input"]), case["observed"]["errorCode"])
                else:
                    self.assertEqual(self.run_valid(case["input"]), case["observed"])
        self.assertEqual((len(cases), refused), (8, 2))

    def test_every_registered_grid_case_conforms(self):
        base = self.published["input"]
        for structure in load_protocol("GF-M35")[0]["population"]["perturbationGrid"]["structures"]:
            for proceeds in structure["proceedsMinor"]:
                self.run_valid({**base, "proceedsMinor": proceeds, "classes": structure["classes"]})

    def paid(self, **changes):
        rows = self.run_valid({**self.published["input"], **changes})["classes"]
        return {row["classId"]: (row["payoutMinor"], row["election"]) for row in rows}

    def test_example_by_hand(self):
        self.assertEqual(self.run_valid(self.published["input"]), self.published["output"])
        # Series B takes its $6 million first. $34 million is left for 10 million shares, $3.40 each. For Series A that is $6.8 million,
        # more than its claim of $4 million, so it converts. Series B has $12.8 million, below its cap of $18 million.
        self.assertEqual(self.paid(), {"common": ("2040000000", "common"), "series-a": ("680000000", "converted_common"), "series-b": ("1280000000", "preference")})
        # At $8 million there is $6 million for Series B, $2 million for Series A, and nothing for common.
        self.assertEqual(self.paid(proceedsMinor="800000000"), {"common": ("0", "common"), "series-a": ("200000000", "preference"), "series-b": ("600000000", "preference")})
        # At $100 million a share is worth more than $9, where Series B would stop at its cap: everyone shares by shares.
        self.assertEqual(self.paid(proceedsMinor="10000000000"), {"common": ("6000000000", "common"), "series-a": ("2000000000", "converted_common"), "series-b": ("2000000000", "converted_common")})

    def test_structural_refusals_agree_between_schema_and_engine(self):
        row = lambda n, **new: lambda x: x["classes"][n].update(new)
        cases = {
            "extra key": lambda x: x.update(extra=1), "missing key": lambda x: x["classes"][1].pop("seniority"), "currency": lambda x: x.update(currency="usd"),
            "money as a number": lambda x: x.update(proceedsMinor=1), "negative proceeds": lambda x: x.update(proceedsMinor="-1"),
            "election rule": lambda x: x.update(electionPolicy="vote"), "rounding rule": lambda x: x.update(roundingPolicy="round_down"),
            "no classes": lambda x: x.update(classes=[]), "eleven classes": lambda x: x.update(classes=[{**x["classes"][0], "id": f"c{n}"} for n in range(11)]),
            "id": row(1, id="a b"), "kind": row(1, kind="redeemable"), "no shares": row(1, asConvertedShares="0"), "rank": row(1, seniority=101),
            "multiple": row(1, preferenceMultiplePpm=10_000_001), "cap without taking part": row(1, participationCapMultiplePpm=2_000_000),
            "right": row(2, conversionRight="with_consent"), "common with a claim": row(0, investedMinor="1"), "common that converts": row(0, conversionRight="elect_common"),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = self.changed(change)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(supplied)

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        cases = {
            "DUPLICATE_CLASS": lambda x: x["classes"][1].update(id="series-b"),
            "COMMON_RESIDUAL_CLASS_REQUIRED": lambda x: x["classes"].pop(0),
            # A cap below the claim.
            "INVALID_INTEGER": lambda x: x["classes"][2].update(participationCapMultiplePpm=999_999),
            "AMOUNT_RANGE": lambda x: x["classes"][2].update(investedMinor="9000000000000000000", preferenceMultiplePpm=2_000_000),
        }
        for code, change in cases.items():
            with self.subTest(code=code):
                supplied = self.changed(change)
                self.input.validate(supplied)
                self.assertEqual(self.refused(supplied), code)

    def test_every_code_in_the_engine_is_declared(self):
        raised = set(re.findall(r'NumericalError\(\s*"([A-Z_]+)"', (QUANT / "gefi_quant/waterfall.py").read_text()))
        # One more comes from the helper for ids.
        self.assertEqual(raised | {"LEDGER_ID"}, set(self.declaration["errors"]["waterfallCodes"]))


if __name__ == "__main__":
    unittest.main()
