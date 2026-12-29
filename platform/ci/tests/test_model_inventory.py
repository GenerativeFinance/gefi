"""ci/model_inventory.py reports what the repository holds, and says so when something is missing (#113)."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import model_inventory as inventory


class ModelInventory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = inventory.inventory()
        cls.register = inventory.load('docs/financial/model-evidence-register.json')

    def test_every_model_and_declared_version_is_listed_with_its_engine(self):
        self.assertEqual([row['id'] for row in self.rows], [model['experimentId'] for model in self.register['models']])
        versions = [version for row in self.rows for version in row['versions']]
        self.assertEqual(len(versions), self.register['totals']['declaredVersions'])
        for version in versions:
            with self.subTest(version['version']):
                self.assertTrue(version['method'], 'the engine file or its description was not found')
                self.assertTrue(version['tests'], 'no test imports the engine file')

    def test_every_module_of_one_import_line_counts(self):
        tests = inventory.tests_by_module()
        for module in ('claim_image_eval', 'claim_image_eval_110'):
            with self.subTest(module):
                self.assertIn('test_gfm12_decision_authority_110.py', tests[module])
        self.assertNotIn('i110', tests)

    def test_only_a_model_with_an_api_version_has_a_page_that_runs_it(self):
        routed = {model['experimentId'] for model in self.register['models'] if model['routedApiVersions']}
        self.assertEqual({row['id'] for row in self.rows if row['page'] != 'recorded results only'}, routed)

    def test_an_input_with_two_forms_has_the_fields_of_both(self):
        text, untyped = {'type': 'string'}, {'description': 'anything'}
        form = {'additionalProperties': False, 'required': ['a']}
        schema = {'oneOf': [{**form, 'properties': {'a': text, 'b': text}}, {**form, 'properties': {'a': untyped, 'c': text}}]}
        self.assertEqual(inventory.inputs_of(schema), {'fields': ['a', 'b', 'c'], 'typed': 2, 'closed': True, 'required': 1})
        self.assertEqual([version['version'] for row in self.rows for version in row['versions'] if not version['input']['fields']], [])

    def test_gaps(self):
        version = {'version': 'a-1.0.0', 'relation': 'admitted_version', 'input': {'fields': ['x'], 'typed': 1}}
        row = {'evidence': 'experiment_passed', 'routed': ['a-1_0_0'], 'versions': [version]}
        cases = [({}, []), ({'versions': []}, ['no declared version']), ({'routed': []}, ['no API version']),
                 ({'evidence': 'experiment_failed'}, ['its experiment failed']),
                 ({'versions': [{**version, 'input': {'fields': ['x'], 'typed': 0}}]}, ['inputs without types']),
                 ({'versions': [{**version, 'relation': 'revision_of_admitted'}]}, ['the passed experiment measured an earlier version']),
                 ({'versions': [{**version, 'relation': 'separate_producer'}]}, ['the passed experiment measured another calculation of this model'])]
        for change, expected in cases:
            with self.subTest(expected):
                self.assertEqual(inventory.gaps({**row, **change}), expected)

    def test_the_report_has_one_line_for_each_model_and_version(self):
        text = inventory.report(self.rows, 'abc')
        lines = [line for line in text.splitlines() if line.startswith('| GF-M')]
        self.assertEqual(len(lines), len(self.rows) + sum(len(row['versions']) for row in self.rows))
        json.dumps(self.rows)


if __name__ == '__main__':
    unittest.main()
