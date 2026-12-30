"""GF-M04: the registered outcome, the recomputation by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal as D, localcontext
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.reference_common import NumericalError
from gefi_quant.yield_curve_forecast import curve_forecast
from gfm_measures import gf_m04 as m
from wrong_engine import WrongEngineCase, changed, kept_answer

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/yield-curve-forecast-hand-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M04.json').read_text())['population']['perturbationGrid']
FIRST = json.loads((ROOT / 'evaluation/results/gfm04-yield-curve-forecast/first-result.json').read_text())


def each_term(edit):
    return changed(lambda data, out: [edit(data, row) for row in out.get('points', [])])


def answer_to(change, keep=()):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'points' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**kept_answer(curve_forecast, other), **{key: out[key] for key in ('configurationSha256', *keep)}}
        except NumericalError:
            return out
    return corrupt


class GfM04Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M04'

    @classmethod
    def setUpClass(cls):
        # The recomputation of an input does not depend on the answer of the engine, so all faults share it.
        kept, real = {}, m.recompute

        def once(data):
            key = json.dumps(data, sort_keys=True)
            if key not in kept:
                kept[key] = real(data)
            return kept[key]
        cls.enterClassContext(patch.object(m, 'recompute', once))

    def test_registered_outcome(self):
        self.passes(217, reference_check_agreement=60, computed_executions=69, compared_term_count=348, largest_earlier_miss_bp=300, real_rate_forecast_error=None)

    def test_the_failed_first_attempt_is_kept(self):
        self.assertEqual((FIRST['status'], [name for name, outcome in FIRST['criterionOutcomes'].items() if outcome != 'passed']), ('failed', ['rate-mismatch-count']))

    def test_a_line_through_pairs_by_hand(self):
        # 1 -> 3, 3 -> 2, 2 -> 6: the slope is -1/2 and the centre is (2, 11/3), so 6 gives 11/3 - 2.
        value, method = m.following([D(1), D(3), D(2), D(6)], 1)
        self.assertEqual((round(value, 12), method), (round(D(5) / 3, 12), 'direct_ar1'))
        self.assertEqual(m.following([D(1), D(3), D(2)], 1), (D(2), 'random_walk'))
        self.assertEqual(m.following([D(1)] * 6, 1), (D(1), 'random_walk'))

    def test_growth_and_the_fit_by_hand(self):
        with localcontext() as context:
            context.prec = 80
            self.assertEqual([m.growth(D('0.1'), 24, way) for way in ('annual', 'semiannual', 'simple')], [D('1.21'), D('1.21550625'), D('1.2')])
            for way in ('annual', 'semiannual', 'continuous', 'simple'):
                self.assertLess(abs(m.earned(m.growth(D('0.07'), 30, way), 30, way) - D('0.07')), D('1e-70'))
            wanted = [D('0.03'), D('-0.02'), D('0.05')]
            rates = [m.dot(m.shapes(term, D('0.1')), wanted) for term in (3, 12, 36, 60, 120)]
            for own, value in zip(m.fit([3, 12, 36, 60, 120], rates, D('0.1')), wanted):
                self.assertLess(abs(own - value), D('1e-70'))

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if len(data['curves']) == 36 else out, 'status-mismatch-count')

    def test_a_forecast_for_the_month_after(self):
        self.fails(changed(lambda _, out: 'points' in out and out.update(targetPeriod='2030-01')), 'status-mismatch-count')

    def test_factors_that_never_move(self):
        self.fails(answer_to(lambda data: data.update(curves=data['curves'][-3:], minHistory=2), ('interval', 'historyCurves')), 'factor-mismatch-count', 'rate-mismatch-count')

    def test_a_method_with_the_wrong_name(self):
        self.fails(changed(lambda _, out: 'factors' in out and out['factors']['slope'].update(method='direct_ar1')), 'factor-mismatch-count')

    def test_a_last_decimal_that_is_cut_off(self):
        self.fails(each_term(lambda _, row: row.update(forecastRatePercent=str(D(row['forecastRatePercent']) - D('0.000000000001')))), 'rate-mismatch-count')

    def test_an_unchanged_rate_of_the_fitted_curve(self):
        self.fails(each_term(lambda _, row: row.update(unchangedRatePercent=str(D(row['unchangedRatePercent']) + D(row['originFitResidualBp']) / 100))), 'rate-mismatch-count')

    def test_a_band_from_all_misses_but_the_last(self):
        self.fails(answer_to(lambda data: data.update(minHistory=data['minHistory'] + 1)), 'band-mismatch-count')

    def test_a_band_of_another_level(self):
        self.fails(answer_to(lambda data: data.update(intervalLevel='0.6')), 'band-mismatch-count')

    def test_a_band_that_is_made_up_when_too_few_misses_are_known(self):
        self.fails(each_term(lambda _, row: row['intervalLowPercent'] is None and row.update(intervalLowPercent=row['forecastRatePercent'], intervalHighPercent=row['forecastRatePercent'])), 'band-mismatch-count')

    def test_a_discount_factor_of_the_curve_of_today(self):
        def edit(data, row):
            rate = D(row['unchangedRatePercent']) / 100
            row['forecastDiscountFactor'] = f"{1 / m.growth(rate, row['tenorMonths'], data['curves'][-1]['compounding']):.18f}"
        self.fails(each_term(edit), 'discount-mismatch-count')

    def test_an_implied_rate_beyond_the_last_term(self):
        self.fails(each_term(lambda _, row: row['forwardImpliedRatePercent'] is None and row.update(forwardImpliedRatePercent=row['unchangedRatePercent'])), 'implied-rate-mismatch-count')

    def test_an_implied_rate_that_is_the_rate_of_today(self):
        self.fails(each_term(lambda _, row: row['forwardImpliedRatePercent'] and row.update(forwardImpliedRatePercent=row['unchangedRatePercent'])), 'implied-rate-mismatch-count')

    def test_an_answer_that_depends_on_the_unit(self):
        self.fails(changed(lambda data, out: 'points' in out and data['curves'][0]['unit'] == 'bp' and out['points'][0].update(changeFromOriginBp='0.1')), 'quote-unit-mismatch-count')

    def test_a_forecast_that_is_pulled_to_a_usual_level(self):
        def edit(_, row):
            row['forecastRatePercent'] = str(D(row['forecastRatePercent']) * D('0.99') + D('0.03'))
        self.fails(each_term(edit), 'level-shift-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
