"""GF-M07: the registered outcome, a cash ladder by hand, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import gf_m07 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

PLAIN = {'inflowMultiplier': '1', 'outflowMultiplier': '1', 'inflowDelayDays': 0, 'collateralHaircut': '0'}


def ladder(flows, collateral=(), scenario=PLAIN, order='inflows_before_outflows', cash='100', held='0'):
    return {'currency': 'USD', 'asOfDate': '2024-02-28', 'horizonEndExclusive': '2024-03-03', 'openingCashMinor': cash, 'openingRestrictedMinor': held, 'settlementOrder': order, 'scenario': scenario,
            'flows': m.flows_of([dict(zip(('id', 'settlementDate', 'kind', 'account', 'amountMinor'), f)) for f in flows], 'USD'), 'collateral': m.collateral_of(list(collateral), 'USD')}


class GfM07Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M07'

    def test_registered_outcome(self):
        self.passes(532, reference_check_agreement=17, computed_executions=511, unmet_count=323, restricted_unmet_count=57, monetized_count=146, observed_run_off_error=None, regulatory_ratio_agreement=None)

    def test_a_ladder_by_hand(self):
        # 100 + 50 - 80 = 70 on the leap day. The next day 71 are due: one is missing, and nothing after it is paid.
        own = m.recompute(ladder([('in', '2024-02-29', 'inflow', 'free', '50'), ('bill', '2024-02-29', 'outflow', 'free', '80'), ('next', '2024-03-01', 'outflow', 'free', '71'), ('small', '2024-03-02', 'outflow', 'free', '1')]))
        self.assertEqual(own['first'], {'id': 'next', 'date': '2024-03-01', 'account': 'free', 'requiredMinor': '71', 'availableMinor': '70', 'gapMinor': '1', 'sourceId': 'source-next'})
        self.assertEqual((own['closing'], own['covered'], own['settled'], [e[2] for e in own['open']]), (['70', '0'], 2, ['bill', 'in'], ['next', 'small']))
        self.assertEqual([d['contractualCoverageRatio'] for d in own['days']], [None, {'numerator': '15', 'denominator': '8'}, {'numerator': '70', 'denominator': '71'}])

    def test_the_order_of_one_day_by_hand(self):
        flows = [('in', '2024-02-29', 'inflow', 'free', '50'), ('out', '2024-02-29', 'outflow', 'free', '120')]
        self.assertIsNone(m.recompute(ladder(flows))['first'])
        self.assertEqual(m.recompute(ladder(flows, order='outflows_before_inflows'))['first']['gapMinor'], '20')

    def test_restricted_cash_by_hand(self):
        own = m.recompute(ladder([('claim', '2024-02-29', 'outflow', 'restricted', '6'), ('release', '2024-03-01', 'release_restricted', 'restricted', '4')], held='10'))
        self.assertEqual((own['closing'], own['first']), (['104', '0'], None))

    def test_stress_and_rounding_by_hand(self):
        self.assertEqual([m.half_even(F(v, 2)) for v in (1, 3, 5, 7)], [0, 2, 2, 4])
        bill = {'id': 'bill', 'faceMinor': '7', 'pledged': False, 'maturityDate': '2024-02-29', 'monetizationDate': '2024-02-29'}
        # 7 x (1 - 0.25) x 0.5 = 2.625 is rounded down to 2, and arrives a day late.
        own = m.recompute(ladder([], [bill], {'inflowMultiplier': '0.5', 'outflowMultiplier': '1', 'inflowDelayDays': 1, 'collateralHaircut': '0.25'}))
        self.assertEqual((own['assets'], own['closing']), ({'bill': ['2', '2024-03-01', 'monetized_once']}, ['102', '0']))
        late = m.recompute(ladder([], [bill], {**PLAIN, 'inflowDelayDays': 3}))
        self.assertEqual((late['assets']['bill'][1:], late['open']), (['2024-03-03', 'after_horizon'], []))

    def test_an_unmet_obligation_that_is_not_reported(self):
        found = self.fails(changed(lambda _, out: out.update(computationStatus='computed_provisional')), 'state-mismatch-count')
        self.assertEqual(found['state-mismatch-count'], 323)

    def test_a_gap_that_is_one_minor_unit_too_small(self):
        def edit(_, out):
            if out['firstUnmetObligation']:
                out['firstUnmetObligation']['gapMinor'] = str(int(out['firstUnmetObligation']['gapMinor']) - 1)
        self.fails(changed(edit), 'state-mismatch-count', 'gap-sufficiency-mismatch-count')

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['openingCashMinor'] == '100003' else out, 'state-mismatch-count')

    def test_a_closing_balance_that_is_off_by_one(self):
        self.fails(changed(lambda _, out: out.update(closingFreeMinor=str(int(out['closingFreeMinor']) + 1))), 'balance-mismatch-count')

    def test_restricted_cash_that_is_shown_as_free(self):
        def edit(_, out):
            for day in out['periods']:
                day['free']['closingMinor'] = str(int(day['free']['closingMinor']) + int(day['restricted']['closingMinor']))
        self.fails(changed(edit), 'balance-mismatch-count')

    def test_a_ratio_against_what_was_paid(self):
        def edit(_, out):
            for day in out['periods']:
                if day['free']['paidOutflowsMinor'] == '0':
                    day['contractualCoverageRatio'] = None
        self.fails(changed(edit), 'balance-mismatch-count')

    def test_a_missing_day(self):
        self.fails(changed(lambda _, out: out['periods'].pop()), 'balance-mismatch-count')

    def test_pledged_collateral_that_is_called_available(self):
        def edit(_, out):
            for row in out['collateral']:
                row['state'] = row['state'].replace('pledged_capacity_unavailable', 'scheduled')
        self.fails(changed(edit), 'collateral-mismatch-count')

    def test_collateral_without_its_haircut(self):
        def edit(_, out):
            for row in out['collateral']:
                row['proceedsMinor'] = row['faceMinor']
        self.fails(changed(edit), 'collateral-mismatch-count')

    def test_a_collateral_row_that_is_left_out(self):
        self.fails(changed(lambda _, out: out['collateral'] and out['collateral'].pop()), 'collateral-mismatch-count')

    def test_an_open_event_that_is_lost(self):
        self.fails(changed(lambda _, out: out['unprocessedEvents'] and out['unprocessedEvents'].pop()), 'event-accounting-mismatch-count')

    def test_an_open_event_with_its_amount_before_stress(self):
        def edit(data, out):
            supplied = {r['id']: r['amountMinor'] for r in data['flows']}
            for event in out['unprocessedEvents']:
                event['amountMinor'] = supplied.get(event['id'], event['amountMinor'])
        self.fails(changed(edit), 'event-accounting-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_list(self):
        def edit(data, out):
            if data['flows'] and data['flows'][0]['id'] == 'rent':
                out['daysCovered'] += 1
        self.fails(changed(edit), 'list-order-dependence-count')

    def test_a_day_that_depends_on_the_horizon(self):
        def edit(data, out):
            if data['horizonEndExclusive'] == '2024-03-21':
                out['periods'][0]['free']['openingMinor'] += '0'
        self.fails(changed(edit), 'horizon-prefix-mismatch-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('FUTURE_POLICY'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
