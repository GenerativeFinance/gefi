"""Every declared model version names the test that re-executes it (#1240 step 4, ci/declared-version-replays.json).

Static checks only: the replays themselves run in the groups that collect the named tests. A new declaration without a
row, a row whose test was renamed, or a row whose evidence moved fails here and names the version.
"""
import ast
import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / 'services/quant-engine/declarations'
COLLECTED = ('evaluation/tests/', 'services/quant-engine/tests/', 'services/quant-engine/declaration-tests/')
KINDS = {'retained-output', 'worked-example', 'hand-fixture'}
ROWS = json.loads((PLATFORM / 'ci/declared-version-replays.json').read_text())['rows']


def declared_entries():
    """Version name to declared entry point, for each declaration file (examples are not declarations)."""
    out = {}
    for path in DECLARATIONS.glob('*.json'):
        if not path.stem.endswith('-example'):
            producer = json.loads(path.read_text())['producer']
            out[path.stem] = producer['entry'] if isinstance(producer, dict) else producer
    return out


def has_method(test_id):
    """Whether unittest collects the test: a test* method of a TestCase in a test_*.py file, written there or in a base class
    of the same file."""
    path, _, name = test_id.partition('::')
    file, (cls, _, method) = PLATFORM / path, name.partition('.')
    if not path.startswith(COLLECTED) or not file.is_file():
        return False
    if not file.match('test_*.py') or not method.startswith('test'):
        return False
    classes = {node.name: node for node in ast.parse(file.read_text()).body if isinstance(node, ast.ClassDef)}
    if cls not in classes:
        return False
    owners, outside = [cls], set()
    for owner in owners:
        bases = [ast.unparse(base) for base in classes[owner].bases]
        owners += [base for base in bases if base in classes and base not in owners]
        outside |= set(bases) - set(classes)
    if not {'unittest.TestCase', 'TestCase'} & outside:
        return False
    return any(isinstance(item, ast.FunctionDef) and item.name == method
               for owner in owners for item in classes[owner].body)


def findings(rows, entries):
    out = []
    versions = [row['version'] for row in rows]
    out += [f'{v}: declared but has no row' for v in sorted(set(entries) - set(versions))]
    out += [f'{v}: row without a declaration' for v in sorted(set(versions) - set(entries))]
    out += [f'{v}: more than one row' for v in sorted({v for v in versions if versions.count(v) > 1})]
    for row in rows:
        version = row['version']
        if version in entries and row['entry'] != entries[version]:
            out.append(f'{version}: the declaration names {entries[version]}, the row {row["entry"]}')
        if not (PLATFORM / row['evidence']).is_file():
            out.append(f'{version}: evidence {row["evidence"]} does not exist')
        if not has_method(row['test']):
            out.append(f'{version}: no collected test {row["test"]}')
        if row['kind'] not in KINDS:
            out.append(f'{version}: unknown kind {row["kind"]}')
        if row['kind'] == 'hand-fixture' and not row.get('reason'):
            out.append(f'{version}: say why no retained output is replayed')
    return out


class DeclaredVersionReplays(unittest.TestCase):
    def test_every_declaration_names_an_existing_replay(self):
        self.assertEqual(findings(ROWS, declared_entries()), [])

    def test_each_fault_is_reported_with_its_version(self):
        entries = declared_entries()
        first = ROWS[0]['version']

        def changed(**fields):
            rows = copy.deepcopy(ROWS)
            rows[0].update(fields)
            return findings(rows, entries)
        hand = next(i for i, row in enumerate(ROWS) if row['kind'] == 'hand-fixture')
        unexplained = copy.deepcopy(ROWS)
        del unexplained[hand]['reason']
        cases = {
            'no row': (findings(ROWS[1:], entries), f'{first}: declared but has no row'),
            'new declaration': (findings(ROWS, {**entries, 'new-model-1.0.0': 'gefi_quant.new.new'}),
                                'new-model-1.0.0: declared but has no row'),
            'stale row': (findings(ROWS, {k: v for k, v in entries.items() if k != first}),
                          f'{first}: row without a declaration'),
            'duplicate': (findings([*ROWS, ROWS[0]], entries), f'{first}: more than one row'),
            'renamed test': (changed(test=ROWS[0]['test'] + '_renamed'), f'{first}: no collected test'),
            'uncollected folder': (changed(test='ci/tests/test_declared_version_replays.py::DeclaredVersionReplays.'
                                                'test_every_declaration_names_an_existing_replay'),
                                   f'{first}: no collected test'),
            'moved evidence': (changed(evidence='nowhere.json'), f'{first}: evidence nowhere.json does not exist'),
            'other entry': (changed(entry='gefi_quant.cash.project_cash'), f'{first}: the declaration names'),
            'unexplained hand fixture': (findings(unexplained, entries), ': say why no retained output is replayed'),
        }
        for name, (found, expected) in cases.items():
            with self.subTest(fault=name):
                self.assertEqual(len(found), 1, found)
                self.assertIn(expected, found[0])

    def test_only_methods_that_unittest_collects_count(self):
        source = ('import unittest\n\n\nclass Plain:\n    def test_a(self):\n        pass\n\n\n'
                  'class Case(unittest.TestCase):\n    def test_a(self):\n        pass\n\n'
                  '    def not_a_test(self):\n        pass\n\n\n'
                  'class Shared:\n    def test_b(self):\n        pass\n\n\n'
                  'class Inherits(Shared, unittest.TestCase):\n    pass\n\n\n'
                  'class Again(Inherits):\n    pass\n\n\nclass Child(Case):\n    pass\n\n\nclass FromPlain(Plain):\n    pass\n')
        folder = COLLECTED[0]
        with tempfile.TemporaryDirectory() as root, mock.patch(f'{__name__}.PLATFORM', Path(root)):
            (Path(root) / folder).mkdir(parents=True)
            for file in ('test_probe.py', 'helper_probe.py'):
                (Path(root) / folder / file).write_text(source)
            for collected in ('Case.test_a', 'Inherits.test_b', 'Again.test_b', 'Child.test_a'):
                self.assertTrue(has_method(f'{folder}test_probe.py::{collected}'))
            for uncollected in ('helper_probe.py::Case.test_a', 'test_probe.py::Case.not_a_test',
                                'test_probe.py::Plain.test_a', 'helper_probe.py::Plain.not_a_test',
                                'test_probe.py::Shared.test_b', 'test_probe.py::Inherits.test_a',
                                'test_probe.py::FromPlain.test_a', 'test_probe.py::Child.test_b'):
                with self.subTest(test=uncollected):
                    self.assertFalse(has_method(folder + uncollected))


if __name__ == '__main__':
    unittest.main()
