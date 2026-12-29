"""GF-M35: the registered outcome, and a wrong engine that each criterion must catch."""
import copy
import unittest
from fractions import Fraction as F
from unittest.mock import patch

import gfm_experiments as gfm
import gfm_protocol_versions as versions
from gfm_measures import gf_m35


def report_with(corrupt):
    """Run GF-M35 with every answer passed through `corrupt(input, output)`."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            try:
                out = model(data)
            except gfm.NumericalError as error:
                out = {'errorCode': error.code, 'field': error.field}
            return corrupt(data, copy.deepcopy(out))
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return versions.run_experiment('GF-M35')


def changed(edit):
    def corrupt(data, out):
        if 'errorCode' not in out:
            edit(data, {c['classId']: c for c in out['classes']}, out)
        return out
    return corrupt


def exact(value):
    value = F(value)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


class GfM35Tests(unittest.TestCase):
    def fails(self, corrupt, *criteria):
        report = report_with(corrupt)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual({name: 'failed' for name in criteria}, {name: report['criterionOutcomes'][name] for name in criteria})
        return report

    def test_registered_outcome(self):
        report = versions.run_experiment('GF-M35')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(report['population']['modelExecutions'], 242)
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual([metrics[k]['value'] for k in ('reference-check-agreement', 'computed-executions', 'capped-class-count', 'displayed-fall-count')], [23, 224, 55, 2])
        self.assertEqual(metrics['converted-share']['value'], float(F(121, 505)))
        for name in ('signed-terms-agreement', 'clause-reading-accuracy'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_solution_by_hand(self):
        grid = versions.load_protocol('GF-M35')[0]['population']['perturbationGrid']
        first, second = grid['structures'][:2]
        paid = lambda s, amount: {k: (int(v) if v.denominator == 1 else v, e) for k, (v, e) in gf_m35.solve({**s, 'proceedsMinor': amount}).items()}
        # 100 more than the claims of 300 and 500: only the common class shares it.
        self.assertEqual(paid(first, '900'), {'common': (100, 'common'), 'senior': (300, 'preference'), 'junior': (500, 'preference')})
        # Nobody converts at 2300 (200 shares x 1.5 = the claim of 300). At 2901, 1450 shares of about 2.0007.
        self.assertEqual(paid(first, '2300')['senior'], (300, 'preference'))
        self.assertEqual(paid(first, '2901')['junior'], (F(2901 * 250, 1450), 'converted_common'))
        # At 3000 the capped class stops at 600, the other keeps 200, and 1000 common shares get 2200.
        self.assertEqual(paid(second, '3000'), {'founders': (1320, 'common'), 'staff': (880, 'common'), 'capped': (600, 'preference'), 'double': (200, 'preference')})
        # Claims of one rank share what is short.
        self.assertEqual([paid(second, '3')[k][0] for k in ('capped', 'double', 'staff')], [F(3, 2), F(3, 2), 0])
        self.assertEqual(gf_m35.whole_units({'b': F(1, 2), 'a': F(1, 2), 'c': F(2)}, 3), {'a': 1, 'b': 0, 'c': 2})
        self.assertEqual([gf_m35.half_even(F(n, 2)) for n in (1, 3, 5, 4)], [0, 2, 2, 2])

    def test_a_claim_that_is_one_unit_off(self):
        def edit(_, classes, __):
            for c in classes.values():
                c['preferenceClaimMinor'] = str(int(c['preferenceClaimMinor']) + 1)
        self.fails(changed(edit), 'claim-mismatch-count')

    def test_money_moved_from_one_class_to_another(self):
        def edit(_, classes, __):
            rows = [c for c in classes.values() if gf_m35.exact(c['payoutExactMinor']) > 0]
            if len(rows) > 1:
                rows[0]['payoutExactMinor'] = exact(gf_m35.exact(rows[0]['payoutExactMinor']) / 2)
                rows[1]['payoutExactMinor'] = exact(gf_m35.exact(rows[1]['payoutExactMinor']) + gf_m35.exact(rows[0]['payoutExactMinor']))
        report = self.fails(changed(edit), 'payout-mismatch-count', 'reference-check-agreement')
        self.assertEqual(report['criterionOutcomes']['conservation-residual-max'], 'passed')

    def test_a_tie_that_converts(self):
        def edit(data, classes, _):
            for c in data['classes']:
                kept = classes[c['id']]
                if c['conversionRight'] == 'elect_common' and kept['election'] == 'preference' and any(
                        gf_m35.exact(kept['payoutExactMinor']) * int(o['asConvertedShares']) == gf_m35.exact(classes[o['id']]['payoutExactMinor']) * int(c['asConvertedShares'])
                        and classes[o['id']]['payoutMinor'] != '0' for o in data['classes'] if o['kind'] == 'common'):
                    kept['election'] = 'converted_common'
        report = self.fails(changed(edit), 'election-mismatch-count', 'reference-check-agreement')
        self.assertEqual(report['criterionOutcomes']['payout-mismatch-count'], 'passed')

    def test_a_unit_that_is_lost(self):
        def edit(_, classes, __):
            row = max(classes.values(), key=lambda c: int(c['payoutMinor']))
            row['payoutMinor'] = str(max(0, int(row['payoutMinor']) - 1))
        self.fails(changed(edit), 'conservation-residual-max', 'rounding-mismatch-count')

    def test_a_residual_that_the_engine_reports(self):
        def edit(_, __, out):
            out['conservationResidualMinor'] = '1'
        self.fails(changed(edit), 'conservation-residual-max')

    def test_a_junior_class_paid_before_a_senior_one(self):
        def edit(data, classes, _):
            if 'senior' in classes and int(data['proceedsMinor']) == 300:
                classes['senior']['payoutExactMinor'], classes['junior']['payoutExactMinor'] = exact(0), exact(300)
        report = self.fails(changed(edit), 'seniority-violation-count', 'exact-monotonicity-violation-count')
        # The amount of 300, and the same with the classes reversed.
        self.assertEqual({m['id']: m['value'] for m in report['metrics']}['seniority-violation-count'], 2)

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, _, out):
            out['classes'][0]['election'] = 'common' if data['classes'][0]['kind'] == 'common' else 'preference'
        self.fails(changed(edit), 'order-dependence-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, classes, _):
            if int(data['proceedsMinor']) > 10_000_000:
                for c in classes.values():
                    c['payoutExactMinor'] = exact(gf_m35.exact(c['payoutExactMinor']) + 1)
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_an_unresolved_term_that_is_accepted(self):
        def corrupt(_, out):
            return {'errorCode': 'OTHER', 'field': 'x'} if out.get('errorCode') == 'UNRESOLVED_PREFERENCE_CLAUSE' else out
        report = self.fails(corrupt, 'controlled-refusal-mismatch-count', 'reference-check-agreement')
        self.assertEqual({m['id']: m['value'] for m in report['metrics']}['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
