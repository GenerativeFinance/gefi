import copy
from fractions import Fraction
import unittest
from unittest.mock import patch

import gfm_experiments as gfm
from gfm_measures import gf_m64


def outcomes_with(corrupt):
    """Run GF-M64 with every computed output passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            if out.get('computationStatus') == 'computed_provisional':
                out = corrupt(copy.deepcopy(out))
            return out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M64')


def refusal_mismatches(run):
    """IDs of the registered refusal inputs, rebuilt with the measure's own refusal() helper, whose code differs.

    The registered metric only counts these; naming them pins which input carries the single mismatch."""
    protocol, _ = gfm.load_protocol('GF-M64')
    grid = protocol['population']['perturbationGrid']
    spec = gfm.load_study(protocol)
    base = gf_m64.with_put(gfm.cases_of(spec, {grid['base']})[grid['base']], grid['atmPut'])
    observed, mismatched = {}, set()
    for item in grid['refusals']:
        out = observed[item['id']] = run(gf_m64.refusal(base, item['id']))
        code = out.get('code') if item['id'] == 'proof-required' else out.get('errorCode')
        if code != item['expectedErrorCode'] or (item['id'] == 'proof-required' and out.get('computationStatus') != 'blocked'):
            mismatched.add(item['id'])
    return mismatched, observed, grid['refusals']


def swapped_refusals(model):
    """An in-memory runner that refuses a crossed quote and computes the forward-shift -1 input instead."""
    def wrapped(data):
        if any(Fraction(q['bid']) > Fraction(q['ask']) for q in data['quotes']):
            return {'errorCode': 'CROSSED_QUOTE', 'field': 'quotes'}
        if any(h['forwardShift'] == '-1' for h in data['hedgeScenarios']):
            data = {**copy.deepcopy(data), 'hedgeScenarios': [{'id': 'wipe', 'forwardShift': '-0.5', 'volShift': '0'}]}
        return model(data)
    return wrapped


def priced(out):
    return [row for row in out['quotes'] if row.get('modelPrice') is not None]


class GfM64Tests(unittest.TestCase):
    def test_registered_outcome_keeps_the_crossed_quote_failure(self):
        report = gfm.run_experiment('GF-M64')
        failed = {k for k, v in report['criterionOutcomes'].items() if v != 'passed'}
        # The producer excludes a crossed c90 row (code CROSSED_QUOTE) and still computes; the registered
        # expectation was a whole-request refusal. Kept as measured, not amended.
        self.assertEqual(failed, {'controlled-refusal-mismatch-count'})
        self.assertEqual(report['status'], 'failed')
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['controlled-refusal-mismatch-count']['value'], 1)
        self.assertEqual(metrics['reference-check-agreement']['value'], 18)
        self.assertEqual(metrics['fit-separation-mismatch-count']['value'], 0)
        for name in ('market-mispricing-frequency', 'realised-hedged-pnl', 'executable-edge'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_the_single_refusal_mismatch_is_the_crossed_quote(self):
        spec = gfm.load_study(gfm.load_protocol('GF-M64')[0])
        mismatched, observed, registered = refusal_mismatches(gfm.Runner(spec))
        self.assertEqual(len(registered), 11)
        self.assertEqual(mismatched, {'crossed-quote'})
        # As measured: the crossed c90 row is excluded per quote and the request still computes.
        crossed = observed['crossed-quote']
        self.assertEqual(crossed['computationStatus'], 'computed_provisional')
        self.assertNotIn('errorCode', crossed)
        self.assertEqual([(r['id'], r.get('code')) for r in crossed['quotes'] if r['classification'] == 'excluded'],
                         [('c90', 'CROSSED_QUOTE')])
        for item in registered:
            if item['id'] not in ('crossed-quote', 'proof-required'):
                self.assertEqual(observed[item['id']]['errorCode'], item['expectedErrorCode'], item['id'])
        self.assertEqual((observed['proof-required']['computationStatus'], observed['proof-required']['code']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_the_count_alone_does_not_say_which_refusal_mismatched(self):
        # A runner that refuses the crossed quote but computes the forward-shift -1 input keeps the registered count
        # at 1, so the protocol outcome cannot tell the two apart; the per-ID assertion above does.
        real = gfm.Runner.__init__

        def swapped(self, spec):
            real(self, spec)
            self.function = swapped_refusals(self.function)
        with patch.object(gfm.Runner, '__init__', swapped):
            report = gfm.run_experiment('GF-M64')
            spec = gfm.load_study(gfm.load_protocol('GF-M64')[0])
            mismatched, observed, _ = refusal_mismatches(gfm.Runner(spec))
        metrics = {m['id']: m['value'] for m in report['metrics']}
        self.assertEqual(metrics['controlled-refusal-mismatch-count'], 1)
        self.assertEqual({k for k, v in report['criterionOutcomes'].items() if v != 'passed'}, {'controlled-refusal-mismatch-count'})
        self.assertEqual(observed['crossed-quote']['errorCode'], 'CROSSED_QUOTE')
        self.assertEqual(observed['forward-shift-minus-one']['computationStatus'], 'computed_provisional')
        self.assertEqual(mismatched, {'forward-shift-minus-one'})
        self.assertNotEqual(mismatched, {'crossed-quote'})

    def test_a_model_price_off_by_a_cent_fails_the_price_check(self):
        def corrupt(out):
            for row in priced(out)[:1]:
                row['modelPrice'] += 0.01
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['model-price-mismatch-count'], 'failed')

    def test_a_put_delta_with_the_call_sign_fails_the_greeks(self):
        def corrupt(out):
            for row in priced(out):
                if row['id'].startswith('p') and row.get('greeks'):
                    row['greeks']['deltaForward'] = abs(row['greeks']['deltaForward'])
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['greeks-mismatch-count'], 'failed')

    def test_a_swapped_role_fails_the_fit_separation(self):
        def corrupt(out):
            for row in out['quotes'][:1]:
                row['role'] = 'holdout' if row.get('role') == 'calibration' else 'calibration'
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['fit-separation-mismatch-count'], 'failed')

    def test_an_rmse_beyond_the_residual_tolerance_fails_the_fit(self):
        def corrupt(out):
            if out['fit'].get('holdoutRmse') is not None:
                out['fit']['holdoutRmse'] += 1e-8
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['fit-separation-mismatch-count'], 'failed')

    def test_ignoring_costs_fails_the_classification(self):
        def corrupt(out):
            for row in priced(out):
                row['classification'] = row['classification'].replace('_not_surviving_costs', '')
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['classification-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
