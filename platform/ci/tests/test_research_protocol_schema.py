"""#1268: the exported research-protocol JSON Schema, checked with the pinned `jsonschema` (ci/requirements.lock).

CI validates protocols with the zod schema in packages/schemas/src/domain/research-protocol.ts. This suite holds the
exported file to the same closed structure: an unknown or a missing key at any level is refused by both.
"""
import copy
import json
from pathlib import Path
import unittest

import jsonschema

PLATFORM = Path(__file__).resolve().parents[2]
SCHEMA = json.loads((PLATFORM / "packages/schemas/src/domain/research-protocol.schema.json").read_text(encoding="utf-8"))
TEMPLATE = json.loads((PLATFORM / "domain/examples/research-protocol.template.v1.json").read_text(encoding="utf-8"))


def objects(value, path=()):
    """The path of every object in `value`."""
    if isinstance(value, dict):
        yield path
        for key, child in value.items():
            yield from objects(child, (*path, key))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from objects(child, (*path, index))


def at(value, path):
    for key in path:
        value = value[key]
    return value


class ResearchProtocolSchemaTests(unittest.TestCase):
    def setUp(self):
        self.validator = jsonschema.Draft202012Validator(SCHEMA)

    def test_schema_is_valid_and_accepts_the_template(self):
        jsonschema.Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual(SCHEMA["$schema"], "https://json-schema.org/draft/2020-12/schema")
        self.assertEqual([error.message for error in self.validator.iter_errors(TEMPLATE)], [])

    def test_unknown_key_is_refused_at_every_level(self):
        paths = list(objects(TEMPLATE))
        self.assertEqual(len(paths), 20)
        for path in paths:
            with self.subTest(path=path):
                protocol = copy.deepcopy(TEMPLATE)
                at(protocol, path)["unknownKey"] = 1
                self.assertFalse(self.validator.is_valid(protocol))

    def test_missing_key_is_refused_at_every_level(self):
        for path in objects(TEMPLATE):
            for key in at(TEMPLATE, path):
                with self.subTest(path=(*path, key)):
                    protocol = copy.deepcopy(TEMPLATE)
                    del at(protocol, path)[key]
                    self.assertFalse(self.validator.is_valid(protocol))

    def test_previously_viewed_data_cannot_be_confirmatory(self):
        protocol = copy.deepcopy(TEMPLATE)
        protocol["data"]["priorAccess"]["designation"] = "confirmatory"
        self.assertFalse(self.validator.is_valid(protocol))


if __name__ == "__main__":
    unittest.main()
