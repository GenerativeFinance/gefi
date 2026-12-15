"""Import-closure ratchet over the model-version declarations (#1240 step 1, ci/import_closure_ratchet.py).

The fault cases run on a scratch copy of services/quant-engine (gefi_quant/ and declarations/); the repository is never
modified. Expected findings are derived by hand from the producers' import lines, cited at each case.
"""
import contextlib
import hashlib
import io
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import import_closure_ratchet as ratchet_module  # noqa: E402
from import_closure_ratchet import ALLOWLIST, IMPORT_CLOSURE_RATCHET_ENFORCED, describe, ratchet  # noqa: E402

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'

# #1240 findings table, copied from the issue text (not from the ratchet's output): the four declarations that leave out
# real calculation modules, each also leaving out gefi_quant/__init__.py.
ISSUE_TABLE = {
    'securitization-stress-1.1.0.json': {'cap_table.py', 'cash.py', 'dated_returns.py', 'debt.py', 'discounting.py',
                                         'reference_common.py', 'waterfall.py'},
    'lp-treasury-1.0.0.json': {'cash.py', 'reference_common.py'},
    'mbo-1.1.0.json': {'cap_table.py'},
    'working-capital-schedule-1.0.0.json': {'cash.py'},
}


def codes(findings, name):
    return sorted((f['code'], tuple(f['modules'])) for f in findings if f['declaration'] == name)


class ScratchCopy:
    """platform/services/quant-engine/{gefi_quant,declarations} copied to a temporary platform root."""

    def __init__(self):
        self.root = Path(tempfile.mkdtemp(prefix='gefi-ratchet-'))
        self.quant = self.root / 'services/quant-engine'
        for folder in ('gefi_quant', 'declarations'):
            shutil.copytree(QUANT / folder, self.quant / folder, ignore=shutil.ignore_patterns('__pycache__'))

    def read(self, name):
        return json.loads((self.quant / 'declarations' / name).read_text())

    def write(self, name, body):
        (self.quant / 'declarations' / name).write_text(json.dumps(body, indent=2))

    def pin(self, module):
        path = f'services/quant-engine/gefi_quant/{module}'
        return {'path': path, 'sha256': hashlib.sha256((self.root / path).read_bytes()).hexdigest()}

    def close(self):
        shutil.rmtree(self.root, ignore_errors=True)


class AllowlistTest(unittest.TestCase):
    def test_allowlist_is_the_seventeen_of_1240(self):
        # #1240: 17 incomplete declarations; thirteen leave out only gefi_quant/__init__.py, four the table's modules.
        self.assertEqual(len(ALLOWLIST), 17)
        for name, modules in ISSUE_TABLE.items():
            self.assertEqual(set(ALLOWLIST[name]), {f'gefi_quant/{m}' for m in modules | {'__init__.py'}}, name)
        others = {name: modules for name, modules in ALLOWLIST.items() if name not in ISSUE_TABLE}
        self.assertEqual(len(others), 13)
        self.assertEqual(set(others.values()), {('gefi_quant/__init__.py',)})

    def test_informational_during_the_pilot(self):
        # #1240 step 1: findings are reported and do not fail until the owner decides after the 30-PR pilot.
        self.assertIs(IMPORT_CLOSURE_RATCHET_ENFORCED, False)


class RepositoryTest(unittest.TestCase):
    def test_repository_declarations_against_the_allowlist(self):
        report = ratchet(PLATFORM)
        totals = report['totals']
        # Reported on every run so the pilot record can quote it; on 7ea8ec55: 96 pinned producers, 17 incomplete, 0 findings.
        print(f"\nimport-closure ratchet: {totals['pinnedProducers']} pinned producers, {totals['closureIncomplete']} "
              f"incomplete, {totals['allowlisted']} allowlisted, {totals['findings']} findings", file=sys.stderr)
        for finding in report['findings']:
            print(f'import_closure_ratchet_finding:{describe(finding)}', file=sys.stderr)
        if IMPORT_CLOSURE_RATCHET_ENFORCED:
            self.assertEqual(report['findings'], [])
        # The ratchet reads the same set model-declarations.mts computes a closure for: every pinned producer.
        self.assertGreater(totals['pinnedProducers'], 0)
        self.assertEqual(totals['allowlisted'], len(ALLOWLIST))


class FaultTest(unittest.TestCase):
    def setUp(self):
        self.copy = ScratchCopy()
        self.addCleanup(self.copy.close)
        self.baseline = ratchet(self.copy.root)['findings']

    def fault(self, allowlist=ALLOWLIST):
        """Findings the fault adds to the copy's baseline, so a later declaration elsewhere cannot change the outcome
        (the repository's own state is reported, not asserted, by RepositoryTest during the pilot)."""
        after = ratchet(self.copy.root, allowlist)['findings']
        return [f for f in after if f not in self.baseline]

    def test_new_declaration_that_omits_an_imported_module(self):
        # debt-1.0.0 pins gefi_quant/__init__.py and cash.py; debt.py imports `from .cash import ...` and cash.py imports
        # only the standard library, so its closure is {__init__.py, cash.py}. A new declaration that pins only
        # __init__.py leaves out cash.py.
        body = self.copy.read('debt-1.0.0.json')
        body['producer']['dependencies'] = [d for d in body['producer']['dependencies'] if not d['path'].endswith('/cash.py')]
        body['producer']['version'], body['producer']['modelVersionId'] = 'debt-9.0.0', 'debt-9_0_0'
        self.copy.write('debt-9.0.0.json', body)
        found = self.fault()
        self.assertEqual(found, [{'code': 'closure_incomplete', 'declaration': 'debt-9.0.0.json',
                                  'producer': 'gefi_quant/debt.py', 'modules': ['gefi_quant/cash.py']}])
        self.assertEqual(describe(found[0]), 'closure_incomplete:debt-9.0.0.json:gefi_quant/cash.py')

    def test_removing_a_pin_from_a_complete_declaration(self):
        # Same closure as above; removing the __init__.py pin from the complete debt-1.0.0 leaves out exactly that file.
        body = self.copy.read('debt-1.0.0.json')
        body['producer']['dependencies'] = [d for d in body['producer']['dependencies'] if not d['path'].endswith('/__init__.py')]
        self.copy.write('debt-1.0.0.json', body)
        self.assertEqual(codes(self.fault(), 'debt-1.0.0.json'), [('closure_incomplete', ('gefi_quant/__init__.py',))])

    def test_allowlisted_declaration_that_becomes_complete_is_flagged_until_removed(self):
        # runway.py imports `from .cash import ...`; runway-1.0.0 pins cash.py only, so adding __init__.py completes it.
        body = self.copy.read('runway-1.0.0.json')
        body['producer']['dependencies'].append(self.copy.pin('__init__.py'))
        self.copy.write('runway-1.0.0.json', body)
        flagged = [{'code': 'allowlisted_now_complete', 'declaration': 'runway-1.0.0.json',
                    'producer': 'gefi_quant/runway.py', 'modules': ['gefi_quant/__init__.py']}]
        self.assertEqual(self.fault(), flagged)
        # Still flagged on the next run; only removing the entry clears it.
        self.assertEqual(self.fault(), flagged)
        narrowed = {k: v for k, v in ALLOWLIST.items() if k != 'runway-1.0.0.json'}
        self.assertEqual(self.fault(narrowed), [])

    def test_partly_completed_entry_must_be_narrowed(self):
        # securitization.py imports `from .cash import ...`; pinning cash.py leaves the other seven allowed modules missing.
        body = self.copy.read('securitization-stress-1.1.0.json')
        body['producer'].setdefault('dependencies', []).append(self.copy.pin('cash.py'))
        self.copy.write('securitization-stress-1.1.0.json', body)
        self.assertEqual(codes(self.fault(), 'securitization-stress-1.1.0.json'),
                         [('allowlist_module_now_pinned', ('gefi_quant/cash.py',))])

    def test_allowlisted_declaration_cannot_widen_its_omission(self):
        # runway-1.0.0 is allowed to leave out __init__.py only; dropping its cash.py pin (runway.py imports `.cash`) is new.
        body = self.copy.read('runway-1.0.0.json')
        body['producer']['dependencies'] = []
        self.copy.write('runway-1.0.0.json', body)
        self.assertEqual(codes(self.fault(), 'runway-1.0.0.json'),
                         [('closure_incomplete_beyond_allowlist', ('gefi_quant/cash.py',))])

    def test_entry_for_a_missing_declaration(self):
        (self.copy.quant / 'declarations/spin-off-1.0.0.json').unlink()
        self.assertEqual(codes(self.fault(), 'spin-off-1.0.0.json'),
                         [('allowlist_unknown', ('gefi_quant/__init__.py',))])

    def test_cli_reports_without_failing_until_enforced(self):
        body = self.copy.read('debt-1.0.0.json')
        body['producer']['dependencies'] = []
        self.copy.write('debt-1.0.0.json', body)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(ratchet_module.main([str(self.copy.root)]), 0)
            with mock.patch.object(ratchet_module, 'IMPORT_CLOSURE_RATCHET_ENFORCED', True):
                self.assertEqual(ratchet_module.main([str(self.copy.root)]), 1)
        self.assertIn('import_closure_ratchet_finding:closure_incomplete:debt-1.0.0.json:'
                      'gefi_quant/__init__.py,gefi_quant/cash.py', err.getvalue())
        report = json.JSONDecoder().raw_decode(out.getvalue())[0]
        self.assertEqual([f for f in report['findings'] if f not in self.baseline],
                         [{'code': 'closure_incomplete', 'declaration': 'debt-1.0.0.json', 'producer': 'gefi_quant/debt.py',
                           'modules': ['gefi_quant/__init__.py', 'gefi_quant/cash.py']}])


if __name__ == '__main__':
    unittest.main()
