import copy
import json
import unittest
from pathlib import Path
from gefi_quant.cash import NumericalError
from gefi_quant.vc_portfolio import vc_portfolio
from gefi_quant.vc_portfolio_net import vc_portfolio_net
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')


def R(n, d):
    return {'numerator': str(n), 'denominator': str(d)}


def position(pid, events, mark, currency='USD', sector='tech'):
    return {'id': pid, 'currency': currency, 'minorDigits': 2, 'sector': sector, 'vintage': 2026,
            'events': [dict(id=i, date=d, kind=k, shares=s, amountMinor=a) for i, d, k, s, a in events],
            'mark': dict(id=mark[0], date=mark[1], valueMinor=mark[2], companyFullyDilutedUnits=mark[3])}


def portfolio():
    # Slice-1 follow-on/partial-exit case plus one LP distribution of 200 on 2026-12-15.
    # cash = 1000 - 200 - 150 + 120 - 200 = 570; holdings 480; fund NAV 1050; paid-in 1000.
    return {'currency': 'USD', 'minorDigits': 2, 'startDate': '2026-01-01', 'asOfDate': '2027-01-01',
            'openingCashMinor': '1000', 'fundingEvents': [],
            'lpDistributions': [{'id': 'd1', 'date': '2026-12-15', 'amountMinor': '200'}],
            'maxMarkAgeDays': 0, 'stalePolicy': 'block', 'fxQuotes': [],
            'accountingPolicy': 'whole_as_converted_units_no_fund_fees',
            'positions': [position('A', [('seed', '2026-01-01', 'invest', '100', '200'),
                                         ('follow', '2026-06-01', 'invest', '50', '150'),
                                         ('exit', '2026-12-01', 'sell', '30', '120')],
                                   ('m1', '2027-01-01', '480', '1000'))]}


def fee(i, d, kind, amount, currency='USD'):
    return {'id': i, 'date': d, 'kind': kind, 'amountMinor': amount, 'currency': currency, 'sourceRef': 'gl-2026'}


FOUR = [fee('mf', '2026-03-31', 'management_fee', '50'), fee('ex', '2026-06-30', 'fund_expense', '25'),
        fee('ci', '2026-12-15', 'carried_interest', '40'), fee('cb', '2026-12-31', 'carry_clawback', '10')]
NO_BENCH = {'cohortId': None, 'vintage': None, 'valuationPolicy': None, 'dataPermission': None}


def config(ledger=FOUR, bench=NO_BENCH, pf=None, assurance='none'):
    return {'portfolio': pf or portfolio(), 'feeLedger': copy.deepcopy(ledger), 'benchmark': dict(bench),
            'requestedAssurance': assurance}


class VcPortfolioNetTests(unittest.TestCase):
    def test_four_kind_bridge_hand_arithmetic(self):
        r = vc_portfolio_net(config())
        # netP = 1000 + 50 + 25 = 1075; netD = 200 - 40 + 10 = 170; NAV 1050.
        self.assertEqual(r['netStatus'], 'computed_provisional')
        self.assertEqual((r['amounts']['netPaidInMinor'], r['amounts']['netDistributedMinor'],
                          r['amounts']['netNavMinor']), ('1075', '170', '1050'))
        self.assertEqual(r['netMetrics']['dpi'], R(34, 215))    # 170/1075
        self.assertEqual(r['netMetrics']['rvpi'], R(42, 43))    # 1050/1075
        self.assertEqual(r['netMetrics']['tvpi'], R(244, 215))  # 1220/1075
        self.assertEqual(r['netMetrics']['decompositionResidual'], R(0, 1))
        # fee: -(1250*50)/(1000*1075) = -5/86; expense -5/172; carry -40/1075; clawback 10/1075.
        b = r['tvpiBridge']
        self.assertEqual(b['grossTvpi'], R(5, 4))
        self.assertEqual(b['components'], {'managementFees': R(-5, 86), 'fundExpenses': R(-5, 172),
                                           'carriedInterest': R(-8, 215), 'carryClawback': R(2, 215)})
        # 5/4 - 5/86 - 5/172 - 8/215 + 2/215 = (1075 - 50 - 25 - 32 + 8)/860 = 976/860 = 244/215.
        self.assertEqual(b['netTvpi'], R(244, 215))
        self.assertEqual(b['residual'], R(0, 1))
        self.assertEqual(r['amounts']['paidInResidualMinor'], '0')
        self.assertEqual(r['amounts']['distributedResidualMinor'], '0')

    def test_gross_is_unchanged_slice1_output(self):
        r = vc_portfolio_net(config())
        self.assertEqual(r['gross'], vc_portfolio(portfolio()))
        # Slice-1 fund TVPI (1050 + 200)/1000 = 5/4 matches the bridge start point.
        self.assertEqual(r['gross']['fundMetrics']['tvpi'], {'status': 'finite', **R(5, 4)})
        self.assertEqual(r['tvpiBridge']['grossTvpi'], R(5, 4))
        self.assertEqual((r['model'], r['modelVersion'], r['experimentStatus']),
                         ('GF-M33', 'vc-portfolio-net-1.0.0', 'not_run'))
        self.assertEqual(r['bridgePolicy'], 'recorded_entries_lp_perspective_v1')
        self.assertEqual([e['id'] for e in r['feeLedger']], ['mf', 'ex', 'ci', 'cb'])

    def test_empty_ledger_is_explicit_and_equals_gross(self):
        r = vc_portfolio_net(config(ledger=[]))
        self.assertEqual(r['netStatus'], 'computed_provisional_empty_fee_ledger')
        # DPI 200/1000, RVPI 1050/1000, TVPI 1250/1000.
        self.assertEqual((r['netMetrics']['dpi'], r['netMetrics']['rvpi'], r['netMetrics']['tvpi']),
                         (R(1, 5), R(21, 20), R(5, 4)))
        self.assertTrue(all(v == R(0, 1) for v in r['tvpiBridge']['components'].values()))

    def test_carry_equal_to_distributions_boundary(self):
        r = vc_portfolio_net(config(ledger=[fee('ci', '2026-12-15', 'carried_interest', '200')]))
        # netD = 0; DPI 0; TVPI 1050/1000 = 21/20; carry component -200/1000 = -1/5 = 21/20 - 5/4.
        self.assertEqual(r['netMetrics']['dpi'], R(0, 1))
        self.assertEqual(r['netMetrics']['tvpi'], R(21, 20))
        self.assertEqual(r['tvpiBridge']['components']['carriedInterest'], R(-1, 5))
        self.assertEqual(r['tvpiBridge']['residual'], R(0, 1))

    def test_infeasible_carry_and_clawback_keep_records(self):
        r = vc_portfolio_net(config(ledger=[fee('ci', '2026-12-15', 'carried_interest', '201')]))
        self.assertEqual(r['netStatus'], 'infeasible_net_carry_exceeds_gross_distributions')
        self.assertIsNone(r['netMetrics']['tvpi'])
        self.assertIsNone(r['amounts']['netDistributedMinor'])
        self.assertEqual(r['amounts']['carriedInterestMinor'], '201')
        self.assertEqual(r['tvpiBridge']['status'], 'not_applicable_infeasible_net_carry_exceeds_gross_distributions')
        r = vc_portfolio_net(config(ledger=[fee('cb', '2026-12-31', 'carry_clawback', '10')]))
        self.assertEqual(r['netStatus'], 'infeasible_clawback_exceeds_recorded_carry')
        self.assertEqual(r['feeLedger'][0]['effect'], 'increase_net_distributions')

    def test_zero_paid_in_unavailable(self):
        pf = portfolio()
        pf.update(openingCashMinor='0', lpDistributions=[], positions=[])
        r = vc_portfolio_net(config(ledger=[], pf=pf))
        self.assertEqual(r['netMetrics']['status'], 'unavailable_zero_paid_in')
        self.assertEqual(r['tvpiBridge']['status'], 'unavailable_zero_gross_paid_in')
        self.assertEqual(r['cashFlowCoverage']['status'], 'unavailable_no_positions')
        self.assertIsNone(r['cashFlowCoverage']['share'])
        self.assertIsNone(r['staleMarks']['countShare'])
        # A recorded fee of 100 with nothing else gives net paid-in 100 and all net multiples 0;
        # gross TVPI stays undefined, so the bridge is still unavailable.
        r = vc_portfolio_net(config(ledger=[fee('mf', '2026-03-31', 'management_fee', '100')], pf=pf))
        self.assertEqual(r['netMetrics']['tvpi'], R(0, 1))
        self.assertEqual(r['tvpiBridge']['status'], 'unavailable_zero_gross_paid_in')

    def test_fee_ledger_validation(self):
        cases = [([fee('mf', '2027-01-02', 'management_fee', '1')], 'LOOK_AHEAD'),
                 ([fee('mf', '2025-12-31', 'management_fee', '1')], 'FEE_BEFORE_START'),
                 ([fee('mf', '2026-03-31', 'management_fee', '1', 'EUR')], 'FEE_CURRENCY_MISMATCH'),
                 ([fee('mf', '2026-03-31', 'performance_fee', '1')], 'FEE_KIND'),
                 ([fee('mf', '2026-03-31', 'management_fee', '-1')], 'NEGATIVE_DOMAIN'),
                 ([fee('mf', '2026-03-31', 'management_fee', '1.5')], 'INVALID_AMOUNT'),
                 ([fee('mf', '2026-03-31', 'management_fee', '1')] * 2, 'DUPLICATE_FEE_ENTRY'),
                 ([{**fee('mf', '2026-03-31', 'management_fee', '1'), 'rate': '0.02'}], 'INPUT_FIELDS'),
                 ([{**fee('mf', '2026-03-31', 'management_fee', '1'), 'sourceRef': None}], 'INVALID_ID')]
        for ledger, code in cases:
            with self.assertRaises(NumericalError) as caught:
                vc_portfolio_net(config(ledger=ledger))
            self.assertEqual(caught.exception.code, code)
        # An entry dated exactly on asOf is allowed.
        r = vc_portfolio_net(config(ledger=[fee('mf', '2027-01-01', 'management_fee', '1')]))
        self.assertEqual(r['amounts']['netPaidInMinor'], '1001')

    def test_benchmark_comparability_flags(self):
        r = vc_portfolio_net(config())
        self.assertEqual(r['benchmark']['status'], 'unavailable_no_approved_cohort')
        self.assertEqual(r['benchmark']['flags'], ['cohort_missing', 'vintage_missing',
                                                   'valuation_policy_missing', 'data_permission_missing'])
        full = {'cohortId': 'vc-2026', 'vintage': 2026, 'valuationPolicy': 'ipev-2022'}
        r = vc_portfolio_net(config(bench={**full, 'dataPermission': 'none'}))
        self.assertEqual((r['benchmark']['status'], r['benchmark']['flags']),
                         ('unavailable_no_approved_cohort', ['data_permission_not_approved']))
        r = vc_portfolio_net(config(bench={**full, 'dataPermission': 'approved'}))
        self.assertEqual(r['benchmark']['status'], 'comparable_flags_only_no_peer_statistics')
        self.assertEqual(r['benchmark']['flags'], [])
        self.assertIsNone(r['benchmark']['peerStatistics'])
        for bad, code in [({**full, 'dataPermission': 'yes'}, 'BENCHMARK_PERMISSION'),
                          ({**full, 'vintage': '2026', 'dataPermission': None}, 'INVALID_INTEGER'),
                          ({'cohortId': None}, 'INPUT_FIELDS')]:
            with self.assertRaises(NumericalError) as caught:
                vc_portfolio_net(config(bench=bad))
            self.assertEqual(caught.exception.code, code)

    def test_cash_flow_coverage_reasons(self):
        pf = portfolio()
        pf['fxQuotes'] = [dict(id='q0', currency='EUR', date='2026-02-01', baseMinorPerForeignMinorNumerator='1',
                               baseMinorPerForeignMinorDenominator='4'),
                          dict(id='q1', currency='EUR', date='2027-01-01', baseMinorPerForeignMinorNumerator='1',
                               baseMinorPerForeignMinorDenominator='4')]
        pf['positions'] += [
            position('B', [('b1', '2026-02-01', 'invest', '10', '0')], ('mb', '2027-01-01', '0', '100')),
            position('C', [], ('mc', '2027-01-01', '0', '100')),
            # 1 EUR minor x 1/4 = 0.25 rounds half-even to 0 base minor: incomplete in base currency.
            position('D', [('d1', '2026-02-01', 'invest', '1', '1')], ('md', '2027-01-01', '0', '100'), 'EUR')]
        cov = vc_portfolio_net(config(pf=pf))['cashFlowCoverage']
        self.assertEqual((cov['completePositions'], cov['positionCount'], cov['share']), (1, 4, R(1, 4)))
        self.assertEqual([p['reasons'] for p in cov['positions']],
                         [[], ['zero_amount_invest:b1'], ['no_invest_event'], ['zero_amount_invest:d1']])

    def test_stale_mark_shares(self):
        pf = portfolio()
        pf['stalePolicy'] = 'allow_with_warning'
        pf['positions'].append(position('B', [('b1', '2026-02-01', 'invest', '10', '100')],
                                        ('mb', '2026-12-01', '300', '100'), sector='bio'))
        r = vc_portfolio_net(config(pf=pf))
        s = r['staleMarks']
        # B marked 31 days before asOf with max age 0: 1 of 2 positions; NAV 300/(480+300) = 5/13.
        self.assertEqual((s['stalePositions'], s['positionCount'], s['countShare']), (1, 2, R(1, 2)))
        self.assertEqual(s['holdingNavShare'], R(5, 13))
        self.assertEqual(r['metricResiduals']['grossCashResidualMinor'], '0')
        self.assertEqual(r['metricResiduals']['tvpiBridgeResidual'], R(0, 1))

    def test_slice1_errors_propagate_and_assurance(self):
        pf = portfolio()
        pf['positions'][0]['mark']['date'] = '2026-12-31'
        with self.assertRaises(NumericalError) as caught:
            vc_portfolio_net(config(pf=pf))
        self.assertEqual(caught.exception.code, 'STALE_MARK')
        with self.assertRaises(NumericalError) as caught:
            vc_portfolio_net(config(assurance='maybe'))
        self.assertEqual(caught.exception.code, 'ASSURANCE_POLICY')
        r = vc_portfolio_net(config(assurance='proof_required'))
        self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))

    def test_input_not_mutated(self):
        c = config()
        before = copy.deepcopy(c)
        vc_portfolio_net(c)
        self.assertEqual(c, before)

    def test_reference_study_specs_execute(self):
        for name, count in [('vc-portfolio-s04-2026-12-04', 7), ('vc-portfolio-net-2026-12-04', 8)]:
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
