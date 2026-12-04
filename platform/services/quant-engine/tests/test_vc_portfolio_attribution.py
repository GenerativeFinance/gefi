import copy
import json
import unittest
from pathlib import Path
from gefi_quant.cash import NumericalError
from gefi_quant.vc_portfolio_net import vc_portfolio_net
from gefi_quant.vc_portfolio_attribution import vc_portfolio_attribution
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')
POLICY = 'position_value_gain_over_lp_paid_in_v1'
ZERO = {'numerator': '0', 'denominator': '1'}


def R(n, d=1):
    return {'numerator': str(n), 'denominator': str(d)}


def position(pid, events, mark, currency='USD', sector='tech', vintage=2026):
    return {'id': pid, 'currency': currency, 'minorDigits': 2, 'sector': sector, 'vintage': vintage,
            'events': [dict(id=i, date=d, kind=k, shares=s, amountMinor=a) for i, d, k, s, a in events],
            'mark': dict(id=mark[0], date=mark[1], valueMinor=mark[2], companyFullyDilutedUnits=mark[3])}


def portfolio(positions, opening='1000', funding=(), distributions=(), fx=(), stale='allow_with_warning'):
    return {'currency': 'USD', 'minorDigits': 2, 'startDate': '2026-01-01', 'asOfDate': '2027-01-01',
            'openingCashMinor': opening,
            'fundingEvents': [dict(id=i, date=d, amountMinor=a) for i, d, a in funding],
            'lpDistributions': [dict(id=i, date=d, amountMinor=a) for i, d, a in distributions],
            'maxMarkAgeDays': 30, 'stalePolicy': stale,
            'fxQuotes': [dict(id=i, currency='EUR', date=d, baseMinorPerForeignMinorNumerator=n,
                              baseMinorPerForeignMinorDenominator=m) for i, d, n, m in fx],
            'accountingPolicy': 'whole_as_converted_units_no_fund_fees', 'positions': positions}


def three_positions(stale='allow_with_warning'):
    """A: follow-on + partial exit; B: written off; C: EUR holding with a 61-day-old mark.
    P = 1000 + 500 = 1500, D = 300. Base amounts: A I=200+150=350 R=120 H=480; B I=100 R=0 H=0;
    C I=400*3/2=600, H=600*6/5=720 (mark 2026-11-01, age 61 > 30 days, stale)."""
    return portfolio(
        [position('A', [('seed', '2026-01-01', 'invest', '100', '200'),
                        ('follow', '2026-06-01', 'invest', '50', '150'),
                        ('exit', '2026-12-01', 'sell', '30', '120')], ('mA', '2027-01-01', '480', '1000')),
         position('B', [('b1', '2026-02-01', 'invest', '10', '100'), ('bw', '2026-09-01', 'write_off', '10', '0')],
                  ('mB', '2027-01-01', '0', '100'), sector='bio', vintage=2025),
         position('C', [('c1', '2026-03-01', 'invest', '20', '400')], ('mC', '2026-11-01', '600', '200'),
                  currency='EUR', vintage=2025)],
        funding=[('f1', '2026-06-01', '500')], distributions=[('d1', '2026-12-15', '300')],
        fx=[('q1', '2026-03-01', '3', '2'), ('q2', '2026-11-01', '6', '5')], stale=stale)


def fee(i, d, kind, amount):
    return {'id': i, 'date': d, 'kind': kind, 'amountMinor': amount, 'currency': 'USD', 'sourceRef': 'gl-2026'}


FOUR = [fee('mf', '2026-03-31', 'management_fee', '50'), fee('ex', '2026-06-30', 'fund_expense', '25'),
        fee('ci', '2026-12-15', 'carried_interest', '40'), fee('cb', '2026-12-31', 'carry_clawback', '10')]
NO_BENCH = {'cohortId': None, 'vintage': None, 'valuationPolicy': None, 'dataPermission': None}


def config(pf=None, ledger=FOUR, policy=POLICY, assurance='none'):
    return {'portfolio': pf or three_positions(), 'feeLedger': copy.deepcopy(list(ledger)),
            'benchmark': dict(NO_BENCH), 'attributionPolicy': policy, 'requestedAssurance': assurance}


def rows(result):
    return {r['positionId']: r for r in result['positions']}


class VcPortfolioAttributionTests(unittest.TestCase):
    def test_position_multiples_and_contributions(self):
        r = vc_portfolio_attribution(config())
        p = rows(r)
        # A: (120 + 480)/350 = 12/7, realised 120/350 = 12/35, unrealised 480/350 = 48/35.
        self.assertEqual(p['A']['multiples'], {'status': 'computed_provisional', 'moic': R(12, 7),
                                               'realisedMultiple': R(12, 35), 'unrealisedMultiple': R(48, 35),
                                               'sliceOneTvpiResidual': ZERO})
        # B written off: 0/100 for all multiples; C: 720/600 = 6/5, nothing realised.
        self.assertEqual(p['B']['multiples']['moic'], ZERO)
        self.assertEqual((p['C']['multiples']['moic'], p['C']['multiples']['realisedMultiple']), (R(6, 5), ZERO))
        # Gains: A 120+480-350 = 250, B -100, C 720-600 = 120; over P = 1500: 1/6, -1/15, 2/25.
        self.assertEqual([p[k]['gainMinor'] for k in 'ABC'], ['250', '-100', '120'])
        self.assertEqual([p[k]['fundTvpiGainContribution'] for k in 'ABC'], [R(1, 6), R(-1, 15), R(2, 25)])
        # Portfolio MOIC contributions over I = 1050: A 120/1050 = 4/35 and 480/1050 = 16/35; C 720/1050 = 24/35.
        self.assertEqual(p['A']['portfolioMoicContribution'], {'realised': R(4, 35), 'unrealised': R(16, 35)})
        self.assertEqual(p['C']['portfolioMoicContribution'], {'realised': ZERO, 'unrealised': R(24, 35)})
        self.assertEqual(p['C']['lineage'], {'markId': 'mC', 'markAgeDays': 61, 'eventIds': ['c1']})
        self.assertTrue(p['C']['stale'])

    def test_portfolio_split_keeps_marks_distinct_from_proceeds(self):
        r = vc_portfolio_attribution(config())
        # I = 1050, R = 120, H = 1200: MOIC 1320/1050 = 44/35 = 4/35 realised + 40/35 (= 8/7) estimated.
        # Stale estimate: C's 720/1050 = 24/35.
        self.assertEqual(r['totals']['investedMinor'], '1050')
        self.assertEqual(r['totals']['gainMinor'], '270')
        self.assertEqual(r['portfolio'], {'status': 'computed_provisional', 'moic': R(44, 35),
                                          'realisedMultiple': R(4, 35), 'unrealisedMultiple': R(8, 7),
                                          'staleUnrealisedMultiple': R(24, 35), 'splitResidual': ZERO,
                                          'contributionResidual': ZERO})

    def test_portfolio_to_fund_identities(self):
        f = vc_portfolio_attribution(config())['fundLink']
        # cash = 1500 - 300 + 120 - 1050 = 270; fund NAV 1470; TVPI (300 + 1470)/1500 = 59/50.
        # 1 + 9/50 (= 270/1500) = 59/50 and 1 + (1050/1500)(44/35 - 1) = 1 + 7/10 * 9/35 = 59/50.
        self.assertEqual((f['status'], f['grossTvpi'], f['deploymentRatio'], f['positionGainContribution']),
                         ('computed_provisional', R(59, 50), R(7, 10), R(9, 50)))
        self.assertEqual((f['cashIdentityResidualMinor'], f['holdingNavResidualMinor']), ('0', '0'))
        self.assertEqual(f['gainDecompositionResidual'], ZERO)
        self.assertEqual(f['deploymentIdentity'], {'status': 'computed_provisional', 'residual': ZERO})
        self.assertEqual(f['sliceOneTvpiResidual'], ZERO)

    def test_net_chain_reuses_recorded_fee_bridge(self):
        r = vc_portfolio_attribution(config())
        c = r['netChain']
        # Net P' = 1575, D' = 300 - 40 + 10 = 270, NAV 1470: net TVPI 1740/1575 = 116/105.
        # Bridge: fee -(1770*50)/(1500*1575) = -59/1575, expense -59/3150, carry -40/1575, clawback 10/1575;
        # sum = (-118 - 59 - 80 + 20)/3150 = -79/1050; 1 + 9/50 - 79/1050 = 1 + 110/1050 = 116/105.
        self.assertEqual((c['status'], c['positionGainContribution'], c['feeAndCarryContribution'],
                          c['netTvpi'], c['residual']),
                         ('computed_provisional', R(9, 50), R(-79, 1050), R(116, 105), ZERO))
        # Empty ledger: no fee/carry contribution, net TVPI equals gross 59/50.
        c = vc_portfolio_attribution(config(ledger=[]))['netChain']
        self.assertEqual((c['feeAndCarryContribution'], c['netTvpi'], c['residual']), (ZERO, R(59, 50), ZERO))

    def test_concentration_by_nav_and_cost(self):
        k = vc_portfolio_attribution(config())['concentration']
        nav, cost = k['holding_nav'], k['invested_cost']
        # NAV 1200: A 480 = 2/5, B 0 (retained), C 720 = 3/5; HHI 4/25 + 9/25 = 13/25.
        self.assertEqual(nav['position']['shares'], {'A': R(2, 5), 'B': ZERO, 'C': R(3, 5)})
        self.assertEqual((nav['position']['hhi'], nav['position']['effectiveCount']), (R(13, 25), R(25, 13)))
        self.assertEqual((nav['position']['largestShare'], nav['position']['largestKeys']), (R(3, 5), ['C']))
        self.assertEqual(nav['sector']['shares'], {'bio': ZERO, 'tech': R(1)})
        self.assertEqual(nav['vintage']['amountsMinor'], {'2025': '720', '2026': '480'})
        # Cost 1050: A 350 = 1/3, B 100 = 2/21, C 600 = 4/7; HHI (49 + 4 + 144)/441 = 197/441.
        self.assertEqual(cost['position']['hhi'], R(197, 441))
        # Sector tech 950 = 19/21, bio 2/21: HHI 365/441; vintage 2025 700 = 2/3, 2026 1/3: HHI 5/9.
        self.assertEqual((cost['sector']['hhi'], cost['vintage']['hhi']), (R(365, 441), R(5, 9)))
        self.assertTrue(all(d['shareResidual'] == ZERO for b in k.values() for d in b.values()))

    def test_full_write_off_leaves_nav_concentration_unavailable(self):
        pf = portfolio([position('A', [('a1', '2026-01-01', 'invest', '10', '100'),
                                       ('aw', '2026-06-01', 'write_off', '10', '0')], ('mA', '2027-01-01', '0', '10'))],
                       opening='100')
        r = vc_portfolio_attribution(config(pf=pf, ledger=[]))
        # P = 100, I = 100, cash 0, NAV 0: TVPI 0 = 1 + (-100/100) = 1 + 1 * (0 - 1).
        self.assertEqual((r['fundLink']['grossTvpi'], r['fundLink']['positionGainContribution']), (ZERO, R(-1)))
        self.assertEqual(r['fundLink']['deploymentIdentity']['residual'], ZERO)
        self.assertEqual(r['portfolio']['moic'], ZERO)
        nav = r['concentration']['holding_nav']['sector']
        self.assertEqual((nav['status'], nav['amountsMinor'], nav['shares'], nav['hhi']),
                         ('unavailable_zero_holding_nav', {'tech': '0'}, None, None))
        self.assertEqual(r['concentration']['invested_cost']['sector']['shares'], {'tech': R(1)})

    def test_recycled_proceeds_deployment_above_one(self):
        pf = portfolio([position('A', [('a1', '2026-01-01', 'invest', '10', '100'),
                                       ('a2', '2026-03-01', 'sell', '10', '150')], ('mA', '2027-01-01', '0', '10')),
                        position('B', [('b1', '2026-04-01', 'invest', '5', '120')], ('mB', '2027-01-01', '200', '50'))],
                       opening='100')
        r = vc_portfolio_attribution(config(pf=pf, ledger=[]))
        # I = 220 > P = 100; cash 100 + 150 - 220 = 30, NAV 230: TVPI 23/10, MOIC 350/220 = 35/22.
        # 1 + (11/5)(13/22) = 1 + 13/10; gains A 50/100 = 1/2, B 80/100 = 4/5.
        self.assertEqual((r['fundLink']['grossTvpi'], r['fundLink']['deploymentRatio']), (R(23, 10), R(11, 5)))
        self.assertEqual(r['portfolio']['moic'], R(35, 22))
        self.assertEqual(r['portfolio']['realisedMultiple'], R(15, 22))
        self.assertEqual([x['fundTvpiGainContribution'] for x in r['positions']], [R(1, 2), R(4, 5)])
        self.assertEqual(r['fundLink']['deploymentIdentity']['residual'], ZERO)

    def test_zero_paid_in_and_zero_invested_are_unavailable(self):
        pf = portfolio([], opening='0')
        r = vc_portfolio_attribution(config(pf=pf, ledger=[]))
        self.assertEqual(r['portfolio']['status'], 'unavailable_zero_invested')
        self.assertIsNone(r['portfolio']['moic'])
        self.assertEqual(r['fundLink']['status'], 'unavailable_zero_paid_in')
        self.assertEqual(r['fundLink']['deploymentIdentity']['status'], 'unavailable_zero_paid_in')
        self.assertEqual((r['netChain']['status'], r['netChain']['reason']),
                         ('not_computed', 'unavailable_zero_gross_paid_in'))
        self.assertEqual(r['concentration']['invested_cost']['vintage']['status'], 'unavailable_zero_invested_cost')
        self.assertEqual(r['concentration']['holding_nav']['position']['amountsMinor'], {})
        # Paid in but nothing invested: TVPI 1000/1000 = 1, identity not applicable.
        r = vc_portfolio_attribution(config(pf=portfolio([]), ledger=[]))
        self.assertEqual((r['fundLink']['grossTvpi'], r['fundLink']['deploymentRatio']), (R(1), ZERO))
        self.assertEqual(r['fundLink']['deploymentIdentity']['status'], 'not_applicable_zero_invested')

    def test_zero_cost_position_retained_and_ties_kept(self):
        pf = portfolio([position('A', [('a1', '2026-01-01', 'invest', '10', '200')], ('mA', '2027-01-01', '300', '100')),
                        position('B', [('b1', '2026-01-01', 'invest', '10', '100')], ('mB', '2027-01-01', '300', '100')),
                        position('Z', [], ('mZ', '2027-01-01', '0', '100'))])
        r = vc_portfolio_attribution(config(pf=pf, ledger=[]))
        z = rows(r)['Z']
        self.assertEqual(z['multiples']['status'], 'unavailable_zero_invested')
        self.assertIsNone(z['multiples']['moic'])
        self.assertEqual(z['fundTvpiGainContribution'], ZERO)  # gain 0 over P = 1000
        nav = r['concentration']['holding_nav']['position']
        # NAV 600: A 1/2, B 1/2, Z 0; HHI 1/2, effective count 2, tie retained.
        self.assertEqual((nav['largestShare'], nav['largestKeys'], nav['hhi'], nav['effectiveCount']),
                         (R(1, 2), ['A', 'B'], R(1, 2), R(2)))
        # MOIC 600/300 = 2; TVPI (700 + 600)/1000 = 13/10 = 1 + (3/10)(2 - 1); gains 1/10 + 1/5.
        self.assertEqual((r['portfolio']['moic'], r['fundLink']['grossTvpi']), (R(2), R(13, 10)))
        self.assertEqual(r['fundLink']['positionGainContribution'], R(3, 10))

    def test_infeasible_net_status_keeps_gross_attribution(self):
        r = vc_portfolio_attribution(config(ledger=[fee('ci', '2026-12-15', 'carried_interest', '301')]))
        self.assertEqual((r['netChain']['status'], r['netChain']['reason']),
                         ('not_computed', 'not_applicable_infeasible_net_carry_exceeds_gross_distributions'))
        self.assertIsNone(r['netChain']['netTvpi'])
        self.assertEqual(r['fundLink']['grossTvpi'], R(59, 50))
        self.assertEqual(r['lineage']['feeLedgerIds'], ['ci'])

    def test_validation_and_propagated_errors(self):
        cases = [(config(policy='gain_over_nav'), 'ATTRIBUTION_POLICY'),
                 ({k: v for k, v in config().items() if k != 'attributionPolicy'}, 'INPUT_FIELDS'),
                 (config(assurance='maybe'), 'ASSURANCE_POLICY'),
                 (config(pf=three_positions(stale='block')), 'STALE_MARK'),
                 (config(ledger=[fee('mf', '2027-01-02', 'management_fee', '1')]), 'LOOK_AHEAD')]
        for c, code in cases:
            with self.assertRaises(NumericalError) as caught:
                vc_portfolio_attribution(c)
            self.assertEqual(caught.exception.code, code)

    def test_proof_required_blocked(self):
        r = vc_portfolio_attribution(config(policy='anything', assurance='proof_required'))
        self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus'], r['modelVersion']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run', 'vc-portfolio-attribution-1.0.0'))

    def test_embeds_unchanged_net_report_and_lineage(self):
        c = config()
        r = vc_portfolio_attribution(c)
        self.assertEqual(r['netReport'], vc_portfolio_net({k: c[k] for k in
                                                           ('portfolio', 'feeLedger', 'benchmark', 'requestedAssurance')}))
        self.assertEqual(r['lineage']['baseVersions'], ['vc-portfolio-1.0.0', 'vc-portfolio-net-1.0.0'])
        self.assertEqual((r['lineage']['fxQuoteIdsUsed'], r['lineage']['markIds']), (['q1', 'q2'], ['mA', 'mB', 'mC']))
        # NAV-basis sector/vintage amounts equal slice 1's own aggregates.
        gross = r['netReport']['gross']
        self.assertEqual(r['concentration']['holding_nav']['sector']['amountsMinor'], gross['sectorNavMinor'])
        self.assertEqual(r['concentration']['holding_nav']['vintage']['amountsMinor'], gross['vintageNavMinor'])
        self.assertEqual((r['model'], r['experimentStatus'], r['attributionPolicy']), ('GF-M33', 'not_run', POLICY))

    def test_input_not_mutated(self):
        c = config()
        before = copy.deepcopy(c)
        vc_portfolio_attribution(c)
        self.assertEqual(c, before)

    def test_reference_study_spec_executes(self):
        name = 'vc-portfolio-attribution-2026-12-04'
        spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
        self.assertEqual((spec['profile'], spec['module'], spec['entry']),
                         (name, 'vc_portfolio_attribution', 'vc_portfolio_attribution'))
        self.assertEqual(len(execute(spec)), 8)


if __name__ == '__main__':
    unittest.main()
