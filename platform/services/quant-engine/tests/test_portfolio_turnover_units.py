"""GF-M02 (#115) turnover and concentration units, pinned against hand values and the retained final attempt.

one-way turnover = sum |w - w_current| / 2, a fraction of net asset value; exposures are capital x weight in minor
units. The retained attempt is read only: its descriptive turnover and maximum weight must be fractions, and its
recorded comparison with the feasible equal-weight baseline stays as measured.
"""
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.portfolio_optimiser import portfolio_optimiser
from test_portfolio_optimiser import base, weights

FINAL = Path(__file__).resolve().parents[3] / "evaluation" / "results" / "gfm02-min-variance" / "final-attempt-1.json"


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


class PortfolioTurnoverUnitTests(unittest.TestCase):
    def test_one_way_turnover_is_half_the_absolute_weight_change(self):
        c = base()
        c['limits'].update(currentWeights=['0.5', '0.5'], maxTurnover='0.1')
        r = portfolio_optimiser(c)
        w = weights(r)
        self.assertEqual(w, [F(3, 5), F(2, 5)])
        self.assertEqual(fr(r['oneWayTurnover']), F(1, 10))
        self.assertEqual(fr(r['oneWayTurnover']), sum(abs(x - F(1, 2)) for x in w) / 2)
        # Fraction of NAV: 1/10 of 1300 minor units changes hands one way.
        capital = F(c['capitalMinor'])
        traded = sum(abs(fr(x['exposureMinor']) - capital * F(1, 2)) for x in r['weights']) / 2
        self.assertEqual(traded, capital * fr(r['oneWayTurnover']))
        self.assertEqual(traded, 130)

    def test_unconstrained_move_reports_its_turnover_and_no_current_reports_none(self):
        c = base()
        c['limits'].update(currentWeights=['0.5', '0.5'], maxTurnover=None)
        r = portfolio_optimiser(c)
        w = weights(r)
        self.assertEqual(w, [F(9, 13), F(4, 13)])
        self.assertEqual(fr(r['oneWayTurnover']), F(5, 26))
        self.assertIsNone(portfolio_optimiser(base())['oneWayTurnover'])

    def test_exposures_are_capital_times_weight_in_minor_units(self):
        c = base()
        r = portfolio_optimiser(c)
        capital = F(c['capitalMinor'])
        for x, w in zip(r['weights'], weights(r)):
            self.assertEqual(fr(x['exposureMinor']), capital * w)
        self.assertEqual(sum(weights(r)), 1)

    def test_retained_final_attempt_reports_fractions_and_its_measured_comparison(self):
        record = json.loads(FINAL.read_bytes())
        holdout = record['holdout']
        self.assertTrue(0 <= holdout['meanOneWayTurnover'] <= 1)
        self.assertTrue(0 < holdout['meanMaxWeight'] <= 1)
        self.assertEqual(holdout['plantOutcomes']['turnover_cap:optimal'], 40)
        metrics = record['metrics']
        self.assertEqual(metrics['turnover-cap-violation-count']['value'], 0)
        reduction = metrics['variance-reduction']
        self.assertEqual((reduction['unit'], reduction['denominator']), ('fraction', 40))
        self.assertGreater(reduction['interval']['lower'], 0)
        self.assertEqual(record['contract']['criterionOutcomes']['variance-reduction'], 'passed')


if __name__ == '__main__':
    unittest.main()
