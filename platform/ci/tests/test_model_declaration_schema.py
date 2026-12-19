"""#1278: the declaration schema checked with the pinned `jsonschema` 4.23.0 (ci/requirements.lock).

The financial lane validates declarations with the dependency-free subset in ci/declaration-schema.mts. This suite runs
the same schema through a full JSON Schema 2020-12 implementation, so the two validators are held to each other: every
non-example declaration on main and every companion record must be valid here too, and the negative cases the
TypeScript tests use must be invalid at the same field.
"""
import copy
import json
from pathlib import Path
import unittest

import jsonschema

PLATFORM = Path(__file__).resolve().parents[2]
SCHEMA = json.loads((PLATFORM / "packages/schemas/src/domain/model-declaration.schema.json").read_text(encoding="utf-8"))
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"


def validator(definition=None):
    schema = SCHEMA if definition is None else {**SCHEMA["$defs"][definition], "$defs": SCHEMA["$defs"]}
    return jsonschema.Draft202012Validator(schema)


def declarations():
    return sorted(path for path in DECLARATIONS.glob("*.json") if not path.name.endswith("-example.json"))


class DeclarationSchemaTests(unittest.TestCase):
    def test_schema_is_a_valid_2020_12_schema(self):
        jsonschema.Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual(SCHEMA["$schema"], "https://json-schema.org/draft/2020-12/schema")

    def test_every_declaration_on_main_validates(self):
        files = declarations()
        self.assertGreaterEqual(len(files), 104)
        for path in files:
            with self.subTest(file=path.name):
                errors = [f"{list(e.absolute_path)}: {e.message}" for e in validator().iter_errors(json.loads(path.read_text(encoding="utf-8")))]
                self.assertEqual(errors, [])

    def test_every_companion_record_validates(self):
        for path in sorted((DECLARATIONS / "accountability").glob("*.json")):
            if path.name == "pending.json":
                continue
            with self.subTest(file=path.name):
                self.assertEqual(list(validator("accountability").iter_errors(json.loads(path.read_text(encoding="utf-8")))), [])

    def test_negative_cases_fail_at_the_named_field(self):
        base = json.loads((DECLARATIONS / "runway-1.0.0.json").read_text(encoding="utf-8"))
        base.update(owner="Fixture owner (role)", prohibitedUses=["live decisions"], dataRequirement="none")
        self.assertTrue(validator("declaration").is_valid(base))
        cases = {
            "capability": lambda d: d.pop("capability"),
            "issue": lambda d: d.update(issue="1"),
            "surprise": lambda d: d.update(surprise=True),
            "prohibitedUses": lambda d: d.pop("prohibitedUses"),
            "dataRequirement": lambda d: d.update(dataRequirement="sometimes"),
        }
        for field, change in cases.items():
            with self.subTest(field=field):
                body = copy.deepcopy(base)
                change(body)
                errors = list(validator("declaration").iter_errors(body))
                self.assertTrue(errors)
                # The field is the error's path (a wrong value) or is quoted in its message (a missing or unexpected key).
                self.assertTrue(any(list(e.absolute_path)[:1] == [field] or f"'{field}'" in e.message for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
