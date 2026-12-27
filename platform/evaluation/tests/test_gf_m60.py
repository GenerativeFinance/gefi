"""GF-M60: the registered outcome, a bond pair by hand, and a wrong engine that each criterion must catch."""
from datetime import date
from decimal import Decimal as D
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gfm_measures import gf_m60 as m
import wrong_engine
from wrong_engine import WrongEngineCase, refused_as_other

HALF_YEARLY = {'couponRate': '0.04', 'frequency': 2, 'maturity': '2027-08-31', 'dayCount': '30/360'}
ATTEMPT = json.loads((Path(__file__).parents[1] / 'results/gfm60-bond-pair/first-result.json').read_text())


def changed(edit):
    return wrong_engine.changed(lambda data, out: edit(data, out) if 'paths' in out else None)  # a blocked answer has no result


def every_mark(edit):
    return changed(lambda data, out: [edit(row) for path in out['paths'] for row in path['marks']])


def every_path(edit):
    return changed(lambda data, out: [edit(path) for path in out['paths']])


class GfM60Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M60'

    def test_registered_outcome(self):
        self.passes(201, reference_check_agreement=25, computed_executions=173, converged_count=116, widened_count=339, coupon_payment_count=1926, observed_convergence_rate=None, executable_net_return=None)

    def test_the_first_attempt_is_kept_and_its_faults_were_in_the_measure(self):
        self.assertEqual(ATTEMPT['status'], 'failed')
        self.assertEqual(sorted(k for k, v in ATTEMPT['criterionOutcomes'].items() if v != 'passed'), ['path-order-dependence-count', 'split-interval-mismatch-count'])
        limits = {'pricePer100': '0', 'hedgeFaceRelative': '0'}
        for value in (0.1, 5e-9, 1.2345678901234567e-5):  # more than 50 digits when written out
            self.assertFalse(m.differs({'amount': value}, {'amount': value}, limits, D(0)))
        self.assertTrue(m.differs({'amount': 0.1}, {'amount': 0.10000000000000002}, limits, D(0)))

    def test_coupon_days_and_accrual_by_hand(self):
        # Half a year before 31 August is the last day of February. From there 30/360 counts 3 days more to the 31st.
        self.assertEqual([d.isoformat() for d in m.coupon_days(HALF_YEARLY, date(2026, 3, 1))], ['2026-02-28', '2026-08-31', '2027-02-28', '2027-08-31'])
        share, amount, left = m.accrued(HALF_YEARLY, date(2026, 3, 1))
        self.assertEqual((share, amount, left[0].isoformat()), (F(3, 183), F(6, 183), '2026-08-31'))
        self.assertEqual(m.accrued({**HALF_YEARLY, 'dayCount': 'ACT/ACT_ICMA'}, date(2026, 3, 1))[0], F(1, 184))
        # On a coupon date the coupon is paid and nothing is accrued.
        self.assertEqual(m.accrued(HALF_YEARLY, date(2026, 8, 31))[0], 0)

    def test_prices_by_hand(self):
        when = date(2026, 8, 31)
        self.assertEqual(m.price(HALF_YEARLY, when, D('0.04')).quantize(D('1e-20')), 100)
        self.assertEqual(m.price(HALF_YEARLY, when, D(0)), 104)  # two coupons of 2 and the repayment
        self.assertLess(abs(m.price(HALF_YEARLY, when, D('0.06')) - (2 / D('1.03') + 102 / D('1.03') ** 2)), D('1e-20'))
        self.assertGreater(m.basis_point(HALF_YEARLY, when, D('0.04')), 0)

    def test_a_ledger_by_hand(self):
        zero = {'couponRate': '0', 'frequency': 1, 'maturity': '2027-01-01', 'dayCount': '30/360'}
        funding = {'repoRate': '0.04', 'reverseRepoRate': '0.038', 'longHaircut': '0.02', 'shortHaircut': '0.02'}
        own = m.ledger({'long': zero, 'short': zero, 'settlement': '2026-01-01', 'hedgeLotFace': '1000', 'costs': {'entryBpsOfPrice': '1', 'exitBpsOfPrice': '2'},
                        'entry': {'longFace': '1000000', 'longYield': '0.25', 'shortYield': '0.25', 'targetSpreadBps': '0', **funding},
                        'paths': [{'id': 'p', 'marks': [{'date': '2026-07-01', 'longYield': '0.25', 'shortYield': '0.25', **funding}]}]})
        # Both sides are worth 800,000. The loan is 784,000 and the short cash 800,000, for 181 of 360 days.
        self.assertEqual((own['lots'], own['margin'], own['cost']), (1000, 32000, 160))
        path = own['paths'][0]
        self.assertLess(abs(path['marks'][0]['interest'] + D(960) * 181 / 360), D('1e-20'))
        self.assertLess(abs(path['net'] - (path['marks'][0]['interest'] - 160 - path['leave'])), D('1e-20'))
        self.assertEqual((path['label'], path['flows']), ('converged', []))

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data.get('hedgeLotFace') == '1000' and data['settlement'] == '2026-06-30' else out, 'accrual-mismatch-count')

    def test_accrued_interest_on_the_wrong_count(self):
        def edit(data, out):
            days = (date.fromisoformat(data['settlement']) - date(2026, 1, 1)).days
            out['legs']['long']['accruedFraction'] = {'numerator': str(days), 'denominator': '365'}
        self.fails(changed(edit), 'accrual-mismatch-count')

    def test_a_clean_price_that_is_the_dirty_one(self):
        self.fails(changed(lambda _, out: out['legs']['long'].update(cleanPrice=out['legs']['long']['dirtyPrice'])), 'price-mismatch-count')

    def test_a_price_that_is_off_by_a_millionth(self):
        self.fails(every_mark(lambda row: row.update(dirtyShort=row['dirtyShort'] + 1e-6)), 'price-mismatch-count')

    def test_a_hedge_that_is_rounded_down(self):
        def edit(_, out):
            short = out['legs']['short']
            short['lots'] = int(short['exactHedgeFace'] / out['hedge']['lotFace'])
        self.fails(changed(edit), 'hedge-mismatch-count')

    def test_residual_risk_that_is_called_zero(self):
        self.fails(changed(lambda _, out: out['hedge'].update(residualDv01=0.0)), 'hedge-mismatch-count')

    def test_a_short_coupon_that_is_received(self):
        self.fails(every_path(lambda path: [flow.update(amount=abs(flow['amount'])) for flow in path['cashFlows']]), 'cash-flow-mismatch-count')

    def test_a_coupon_that_is_lost(self):
        self.fails(every_path(lambda path: path['cashFlows'] and path['cashFlows'].pop()), 'cash-flow-mismatch-count')

    def test_financing_at_the_rate_of_the_later_mark(self):
        def edit(data, out):
            for path, supplied in zip(out['paths'], data['paths']):
                loan = out['legs']['long']['face'] * out['legs']['long']['dirtyPrice'] / 100 * (1 - float(data['entry']['longHaircut']))
                days = (date.fromisoformat(supplied['marks'][0]['date']) - date.fromisoformat(data['settlement'])).days
                extra = loan * (float(supplied['marks'][0]['repoRate']) - float(data['entry']['repoRate'])) * days / 360
                path['marks'][0]['financingToDate'] -= extra
                path['marks'][0]['cumulativePnl'] -= extra
        self.fails(changed(edit), 'path-result-mismatch-count')

    def test_a_net_outcome_without_exit_costs(self):
        self.fails(every_path(lambda path: path.update(netOutcome=path['netOutcome'] - path['decomposition']['exitCost'])), 'path-result-mismatch-count')

    def test_a_decline_that_forgets_the_entry_cost(self):
        self.fails(changed(lambda _, out: [path.update(maxDrawdown=max(0.0, path['maxDrawdown'] - out['entryCost'])) for path in out['paths']]), 'path-result-mismatch-count')

    def test_a_margin_call_that_is_the_whole_demand(self):
        self.fails(every_mark(lambda row: row.update(marginCall=row['marginDemand'])), 'margin-mismatch-count')

    def test_the_label_fault_of_the_earlier_version(self):
        def edit(data, out):
            e = data['entry']
            first = (float(e['longYield']) - float(e['shortYield'])) * 10000
            for path, supplied in zip(out['paths'], data['paths']):
                last = (float(supplied['marks'][-1]['longYield']) - float(supplied['marks'][-1]['shortYield'])) * 10000
                path['convergence'] = 'converged' if last <= float(e['targetSpreadBps']) else 'non_convergence_widened' if last > first else 'non_convergence_partial'
        self.fails(changed(edit), 'label-mismatch-count')

    def test_a_fixed_fee_that_does_not_grow_with_the_face(self):
        self.fails(every_path(lambda path: path.update(netOutcome=path['netOutcome'] - 25)), 'path-result-mismatch-count', 'scale-mismatch-count')

    def test_a_charge_for_every_mark(self):
        self.fails(changed(lambda data, out: [path.update(netOutcome=path['netOutcome'] - len(path['marks'])) for path in out['paths']]), 'split-interval-mismatch-count')

    def test_a_result_that_depends_on_the_first_path(self):
        self.fails(changed(lambda data, out: out['paths'][0].update(netOutcome=out['paths'][0]['netOutcome'] + 1)), 'path-order-dependence-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('NONPOSITIVE_DV01'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
