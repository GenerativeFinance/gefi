import json
from pathlib import Path
import unittest
import jsonschema

ROOT = Path(__file__).resolve().parents[2]


class GenuineVerifierContractTests(unittest.TestCase):
    def test_shared_structural_fixtures_reuse_existing_numeric_schema(self):
        schema = json.loads((ROOT / "contracts/v2/verifier.schema.json").read_text())
        v1 = json.loads((ROOT / "contracts/v1/service.schema.json").read_text())
        resolver = jsonschema.RefResolver.from_schema(schema, store={"https://gefi.io/contracts/v1/service.schema.json": v1})
        for fixture in json.loads((ROOT / "contracts/v2/fixtures.json").read_text()):
            with self.subTest(name=fixture["name"]):
                validator = jsonschema.Draft7Validator(schema["$defs"][fixture["schema"]], resolver=resolver, format_checker=jsonschema.FormatChecker())
                self.assertEqual(validator.is_valid(fixture["value"]), fixture["valid"])
