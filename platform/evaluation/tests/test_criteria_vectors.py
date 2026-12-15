"""#1239: every Python copy of the shared criteria rule against the hand-written vectors in
packages/schemas/src/domain/criteria-vectors.v1.json (the TypeScript rule is held to the same file).

Test code only: the copies are digest-pinned by retained results and are not edited. Each copy is checked on the
vectors its support table says it supports; for any other operator the table states what it does instead, and the
behaviour is observed, not assumed.

Two checks would gate future pull requests and are informational until the owners decide (#1239 owner decision 1):
the support-table drift check (a module starts or stops reading a criterion's "operator" key) and the static
protocol check (a protocol registers lt/gt while its study imports one of the two older copies). They print their
findings; set GEFI_CRITERIA_CHECKS_ENFORCED=1 to make them fail. Each is proven against a scratch fault below.
"""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
VECTORS = json.loads((EVALUATION.parent / 'packages/schemas/src/domain/criteria-vectors.v1.json').read_text())
ENFORCED = os.environ.get('GEFI_CRITERIA_CHECKS_ENFORCED') == '1'
ALL = ('gte', 'lte', 'lt', 'gt', 'eq')

# Fixed text search for modules that read a criterion's operator key.
OPERATOR_READ = re.compile(r"""\[['"]operator['"]\]|\.get\(['"]operator['"]""")

# Every non-test module in evaluation/ that matches OPERATOR_READ. "copy" entries implement the #73 rule on
# Criterion-shaped input and are run against the vectors; the rest use their own operator vocabulary or project
# onto the rule. "otherwise": what the module does with an operator it does not support.
SUPPORT = {
    'gfm_experiments.py': {'kind': 'copy', 'function': 'evaluate', 'supports': ('gte', 'lte', 'eq'), 'otherwise': 'equality',
                           'intervals': False, 'note': 'point values only; lt/gt fall back to eq (#1239)'},
    'cashflow_generator_experiment.py': {'kind': 'copy', 'function': 'criterion_outcome', 'supports': ('gte', 'lte', 'eq'),
                                         'otherwise': 'equality', 'intervals': True,
                                         'note': 'lt/gt fall back to eq (#1239); also has an own-vocabulary decision (eq, le, within, interval_below_zero; raises)'},
    'gfm05_research_handoff.py': {'kind': 'copy', 'function': 'criterion_outcome', 'supports': ALL, 'otherwise': 'n/a', 'intervals': True},
    'gfm51_retained_readback.py': {'kind': 'copy', 'function': 'outcome', 'supports': ('gte', 'eq'), 'otherwise': 'raises', 'intervals': True,
                                   'note': 'a null value, unit mismatch or missing metric is inconclusive before the operator is read'},
    'credit_mortgage_retained_acceptance.py': {'kind': 'copy', 'function': 'projected_status', 'supports': ('gte', 'lte', 'eq'),
                                               'otherwise': 'equality', 'intervals': True,
                                               'note': 'does not compare units; a missing metric raises KeyError'},
    'credit_calibration_experiment.py': {'kind': 'own', 'supports': ('eq', 'interval_below_zero', 'interval_above_zero', 'interval_within')},
    'credit_mortgage_strict_projection.py': {'kind': 'projection', 'supports': ('eq', 'interval_within', 'interval_below_zero', 'interval_above_zero'),
                                             'otherwise': 'raises', 'note': 'projects interval_*_zero onto lt/gt at 0'},
    'execution_holdout_study.py': {'kind': 'own', 'supports': ('eq', 'gte', 'lte'), 'otherwise': 'KeyError'},
    'gfm02_regime_distribution.py': {'kind': 'caller', 'note': 'drops lt criteria before gfm_experiments.evaluate (reviewed workaround)'},
    'gfm06_policy_threshold_sensitivity.py': {'kind': 'own', 'supports': ('eq',), 'otherwise': 'raises'},
    'gfm64_dated_paper_hedge.py': {'kind': 'own', 'supports': ('eq', 'le', 'gt'), 'otherwise': 'KeyError', 'note': 'own Decimal rule'},
    'mortgage_competing_risk_experiment.py': {'kind': 'own', 'supports': ('eq', 'interval_below_zero'), 'otherwise': 'raises'},
    'record_irrbb_fixed_floating_replay.py': {'kind': 'own', 'supports': ('lte', 'eq'), 'otherwise': 'equality', 'note': 'plan metrics, Decimal'},
    'securitization_stress_experiment.py': {'kind': 'own', 'supports': ('eq', 'ge'), 'otherwise': 'KeyError'},
    'working_capital_forecast_experiment.py': {'kind': 'own', 'supports': ('interval_below_zero', 'eq', 'le'), 'otherwise': 'raises'},
}
OLDER_COPIES = {
    'gfm_experiments.py': re.compile(r'from gfm_experiments import[^\n]*\bevaluate\b|gfm_experiments\.evaluate|^import gfm_experiments', re.M),
    'cashflow_generator_experiment.py': re.compile(
        r'from cashflow_generator_experiment import[^\n]*\b(criterion_outcome|contract_status)\b|cashflow_generator_experiment\.(criterion_outcome|contract_status)'),
}
# Registered studies that use lt and remove those criteria before calling an older copy (#1239).
REVIEWED_WORKAROUNDS = {'gfm02-regime-distribution-v1.json', 'gfm04-joint-scenarios-v1.json',
                        'gfm05-missing-quantity-v1.json', 'gfm38-receipt-timing-v1.json'}


def operator_modules(folder=EVALUATION):
    return sorted(p.name for p in folder.glob('*.py') if OPERATOR_READ.search(p.read_text()))


def strict_protocol_findings(evaluation=EVALUATION, workarounds=REVIEWED_WORKAROUNDS):
    """Protocols registering lt/gt whose study module imports an older copy, outside the reviewed list."""
    modules = {p.name: p.read_text() for p in evaluation.glob('*.py')}

    def operators(node):
        if isinstance(node, dict):
            found = {node['operator']} if isinstance(node.get('operator'), str) else set()
            return found.union(*(operators(v) for v in node.values()))
        if isinstance(node, list):
            return set().union(*(operators(v) for v in node))
        return set()

    findings = []
    for folder in ('protocols', 'gfm_protocols'):
        for path in sorted((evaluation / folder).glob('*.json')):
            strict = operators(json.loads(path.read_text())) & {'lt', 'gt'}
            if not strict or path.name in workarounds:
                continue
            # A GF-M protocol is run by gfm_experiments.py itself; a study protocol by the modules that name it.
            users = ['gfm_experiments.py'] if folder == 'gfm_protocols' else [n for n, s in modules.items() if path.name in s]
            for user in users:
                copies = [c for c, pattern in OLDER_COPIES.items() if user == c or pattern.search(modules[user])]
                if copies:
                    findings.append((f'{folder}/{path.name}', sorted(strict), user, copies))
    return findings


def report(name, findings):
    if findings:
        print(f'[informational #1239] {name}: {findings}', file=sys.stderr)


def adapters():
    sys.path.insert(0, str(EVALUATION))
    sys.path.insert(0, str(EVALUATION.parent / 'services/quant-engine'))
    import cashflow_generator_experiment
    import credit_mortgage_retained_acceptance
    import gfm05_research_handoff
    import gfm51_retained_readback
    import gfm_experiments

    def criterion(v):
        return {'id': 'c', 'metricId': VECTORS['defaults']['metricId'], 'unit': VECTORS['defaults']['unit'], **v['criterion']}

    def metric(v):
        m = v['metric']
        return None if m is None else {'id': VECTORS['defaults']['metricId'], 'value': m['value'],
                                       'unit': m.get('unit', VECTORS['defaults']['unit']), 'interval': m['interval']}

    def point_copy(v):
        m = metric(v)
        return gfm_experiments.evaluate([criterion(v)], [] if m is None else [m])[0]

    def projected(v):
        m = metric(v)
        if m is None:
            raise KeyError(VECTORS['defaults']['metricId'])
        interval = {'lower': m['interval'][0], 'upper': m['interval'][1]} if m['interval'] else None
        return credit_mortgage_retained_acceptance.projected_status([criterion(v)], {m['id']: {**m, 'interval': interval}})

    return {
        'gfm_experiments.py': point_copy,
        'cashflow_generator_experiment.py': lambda v: cashflow_generator_experiment.criterion_outcome(criterion(v), metric(v)),
        'gfm05_research_handoff.py': lambda v: gfm05_research_handoff.criterion_outcome(criterion(v), metric(v)),
        'gfm51_retained_readback.py': lambda v: gfm51_retained_readback.outcome(criterion(v), metric(v) or {'value': None, 'unit': None}),
        'credit_mortgage_retained_acceptance.py': projected,
    }


def as_eq(vector):
    return {**vector, 'criterion': {**vector['criterion'], 'operator': 'eq'}}


def expected_of(vector):
    return next(v['expected'] for v in VECTORS['vectors'] if v['criterion'] == vector['criterion'] and v['metric'] == vector['metric'])


class CriteriaVectorTests(unittest.TestCase):
    def setUp(self):
        self.copies = adapters()

    def applicable(self, name, vector):
        entry = SUPPORT[name]
        if vector['metric'] is not None and vector['metric']['interval'] is not None and not entry['intervals']:
            return False
        if name == 'credit_mortgage_retained_acceptance.py' and (vector['metric'] is None or 'unit' in (vector['metric'] or {})):
            return False  # does not compare units; a missing metric raises (recorded in the table)
        return True

    def test_each_copy_matches_every_vector_it_supports(self):
        for name, call in self.copies.items():
            supported = SUPPORT[name]['supports']
            mismatches = []
            for v in VECTORS['vectors']:
                if v['criterion']['operator'] in supported and self.applicable(name, v):
                    got = call(v)
                    if got != v['expected']:
                        mismatches.append((v['id'], got, v['expected']))
            with self.subTest(copy=name):
                self.assertEqual(mismatches, [])

    def test_unsupported_operators_behave_as_the_table_says(self):
        for name, call in self.copies.items():
            entry = SUPPORT[name]
            for v in VECTORS['vectors']:
                op = v['criterion']['operator']
                if op in entry['supports'] or not self.applicable(name, v):
                    continue
                with self.subTest(copy=name, vector=v['id']):
                    if entry['otherwise'] == 'raises' and v['id'].endswith(('null-value', 'unit-mismatch', 'missing-metric')):
                        self.assertEqual(call(v), 'inconclusive')
                    elif entry['otherwise'] == 'raises':
                        with self.assertRaises(ValueError):
                            call(v)
                    else:
                        self.assertEqual(entry['otherwise'], 'equality')
                        self.assertEqual(call(v), call(as_eq(v)))

    def test_the_four_disagreements_of_the_older_copies(self):
        # Fifteen points (each operator; -1, 0, +1; threshold 0): both older copies differ from the rule on 4.
        points = [v for v in VECTORS['vectors'] if v['metric'] and v['metric']['interval'] is None and 'unit' not in v['metric']
                  and v['criterion']['threshold'] == 0 and v['metric']['value'] in (-1, 0, 1) and v['id'].endswith(('minus-one', 'point-zero', 'plus-one'))]
        self.assertEqual(len(points), 15)
        for name in ('gfm_experiments.py', 'cashflow_generator_experiment.py'):
            differ = sorted((v['id'], self.copies[name](v), v['expected']) for v in points if self.copies[name](v) != v['expected'])
            self.assertEqual(differ, [('gt-0-point-plus-one', 'failed', 'passed'), ('gt-0-point-zero', 'passed', 'inconclusive'),
                                      ('lt-0-point-minus-one', 'failed', 'passed'), ('lt-0-point-zero', 'passed', 'inconclusive')], name)

    def test_support_table_covers_exactly_the_modules_that_read_operator(self):
        found = operator_modules()
        drift = {'added': sorted(set(found) - set(SUPPORT)), 'removed': sorted(set(SUPPORT) - set(found))}
        report('support-table drift', drift if drift['added'] or drift['removed'] else None)
        if ENFORCED:
            self.assertEqual(drift, {'added': [], 'removed': []})
        # The drift check itself detects a new module (scratch fault, never committed).
        with tempfile.TemporaryDirectory() as scratch:
            folder = Path(scratch)
            (folder / 'new_study.py').write_text("def decide(c):\n    return c['operator'] == 'eq'\n")
            self.assertEqual(operator_modules(folder), ['new_study.py'])

    def test_static_protocol_check(self):
        findings = strict_protocol_findings()
        report('strict operator with an older copy', findings)
        if ENFORCED:
            self.assertEqual(findings, [])
        # Without the reviewed list, today's four workaround studies are exactly what the check would flag.
        flagged = {f[0] for f in strict_protocol_findings(workarounds=set())}
        self.assertEqual(flagged, {f'protocols/{n}' for n in REVIEWED_WORKAROUNDS})
        # Scratch fault: add lt to a copy of a GF-M protocol, which gfm_experiments.evaluate scores.
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            (root / 'protocols').mkdir()
            (root / 'gfm_protocols').mkdir()
            (root / 'gfm_experiments.py').write_text('def evaluate(criteria, metrics):\n    pass\n')
            protocol = json.loads((EVALUATION / 'gfm_protocols/GF-M38.json').read_text())
            protocol['criteria'][0] = {**protocol['criteria'][0], 'operator': 'lt'}
            (root / 'gfm_protocols/GF-M38.json').write_text(json.dumps(protocol))
            self.assertEqual(strict_protocol_findings(root), [('gfm_protocols/GF-M38.json', ['lt'], 'gfm_experiments.py', ['gfm_experiments.py'])])


if __name__ == '__main__':
    unittest.main()
