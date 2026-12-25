"""GF-M68 1.1.0: a period whose outcome overlaps one already scored is refused."""
from datetime import date
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.momentum_walk_forward_110 import momentum_walk_forward
from gefi_quant.ranking_walk_forward import momentum_walk_forward as walk_100
from test_m68_momentum_walk_forward import base, period


def with_periods(*rows):
    return {**base(), 'periods': [period(*row) for row in rows]}


SEPARATE = with_periods(('p1', '2027-03-01', '2027-03-02', '2027-03-02'), ('p2', '2027-03-02', '2027-03-03', '2027-03-31'))
OVERLAP = with_periods(('p1', '2027-03-01', '2027-03-02', '2027-03-03'), ('p2', '2027-03-02', '2027-03-03', '2027-03-04'),
                       ('p3', '2027-03-03', '2027-03-04', '2027-03-05'))


class SeparatePeriodTests(unittest.TestCase):
    def test_separate_periods_keep_the_1_0_0_figures(self):
        old, new = walk_100(SEPARATE), momentum_walk_forward(SEPARATE)
        self.assertEqual((old['rankings'], new['refusedPeriods']), (new['rankings'], []))
        self.assertIn('flagged, not corrected', ' '.join(old['limitations']))
        self.assertNotIn('flagged', ' '.join(new['limitations']))

    def test_an_overlapping_period_is_listed_and_not_scored(self):
        result = momentum_walk_forward(OVERLAP)
        self.assertEqual(result['refusedPeriods'], [{'periodId': 'p2', 'reason': 'overlaps_scored_outcome', 'overlaps': 'p1'}])
        for ranking in result['rankings'].values():
            self.assertEqual([p['periodId'] for p in ranking['periods']], ['p1', 'p3'])
            self.assertFalse(any(p['outcomeOverlapsNextRebalance'] for p in ranking['periods']))
        self.assertEqual(result['input'], OVERLAP)

    def test_the_choice_does_not_depend_on_outcomes(self):
        changed = {**OVERLAP, 'periods': [{**p, 'forwardReturns': {'A': '-0.9', 'D': '0.5', 'C': '0', 'B': '0.1'}} for p in OVERLAP['periods']]}
        self.assertEqual(momentum_walk_forward(changed)['refusedPeriods'], momentum_walk_forward(OVERLAP)['refusedPeriods'])

    def test_a_rebalance_inside_a_scored_outcome_is_refused_even_if_its_own_outcome_starts_later(self):
        # The owner's rule is about the next rebalance date, not only about two outcome windows.
        c = with_periods(('p1', '2027-03-01', '2027-03-02', '2027-03-03'), ('p2', '2027-03-02', '2027-03-04', '2027-03-05'), ('p3', '2027-03-03', '2027-03-04', '2027-03-05'))
        self.assertEqual([p['periodId'] for p in momentum_walk_forward(c)['refusedPeriods']], ['p2'])

    def test_an_irregular_calendar_is_compared_with_the_latest_scored_outcome(self):
        c = with_periods(('p1', '2027-03-01', '2027-03-02', '2027-03-10'), ('p2', '2027-03-04', '2027-03-05', '2027-03-20'),
                         ('p3', '2027-03-09', '2027-03-10', '2027-03-11'),  # after p2, still inside p1
                         ('p4', '2027-03-10', '2027-03-11', '2027-03-20'),  # on the day p1 ends, so it is scored
                         ('p5', '2027-03-19', '2027-03-20', '2027-03-21'),  # one day before p4 ends
                         ('p6', '2027-03-29', '2027-03-30', '2027-12-31'))  # the last one has no next rebalance to overlap
        for p in c['periods']:
            later = (date.fromisoformat(p['config']['asOfDate']) - date(2027, 3, 1)).days
            p['config'].update(lookbackDays=365 + later, skipDays=28 + later)  # keep the fixture's price window
        result = momentum_walk_forward(c)
        self.assertEqual([(p['periodId'], p['overlaps']) for p in result['refusedPeriods']], [('p2', 'p1'), ('p3', 'p1'), ('p5', 'p4')])
        self.assertEqual([p['periodId'] for p in result['rankings']['combined']['periods']], ['p1', 'p4', 'p6'])

    def test_too_few_separate_periods_and_invalid_refused_periods(self):
        with self.assertRaisesRegex(NumericalError, 'INSUFFICIENT_SEPARATE_PERIODS'):
            momentum_walk_forward({**OVERLAP, 'periods': OVERLAP['periods'][:2]})
        broken = {**OVERLAP, 'periods': [OVERLAP['periods'][0], {**OVERLAP['periods'][1], 'forwardReturns': {}}, OVERLAP['periods'][2]]}
        with self.assertRaisesRegex(NumericalError, 'INSUFFICIENT_OUTCOMES'):
            momentum_walk_forward(broken)
        self.assertEqual(momentum_walk_forward({**base(), 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
