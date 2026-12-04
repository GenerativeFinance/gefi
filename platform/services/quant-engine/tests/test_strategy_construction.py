import copy
import unittest
from fractions import Fraction as F
from gefi_quant.strategy_construction import construct_strategy
from gefi_quant.cash import NumericalError


def config():
    # A, B valid; C incompatible horizon (10d vs 20d); D stale (11 days old > 5).
    return dict(
        decisionDate='2026-12-01',
        signalPolicy=dict(horizonDays=20, maxSignalAgeDays=5),
        signals=[dict(assetId='A', score='0.6', asOf='2026-11-30', horizonDays=20),
                 dict(assetId='B', score='-0.2', asOf='2026-12-01', horizonDays=20),
                 dict(assetId='C', score='0.5', asOf='2026-12-01', horizonDays=10),
                 dict(assetId='D', score='0.9', asOf='2026-11-20', horizonDays=20)],
        portfolio=dict(currency='USD', navMinor='1000000', positions=[
            dict(assetId='A', priceMinor='3000', lotSize=10, currentShares='60'),
            dict(assetId='B', priceMinor='7000', lotSize=1, currentShares='0'),
            dict(assetId='C', priceMinor='2000', lotSize=1, currentShares='0'),
            dict(assetId='D', priceMinor='4000', lotSize=1, currentShares='25')]),
        riskModel=dict(modelId='synthetic-vol', version='v1', annualisedVol=dict(A='0.2', B='0.1', C='0.3', D='0.25')),
        targetGross='1',
        constraints=dict(lower=dict(A='-0.5', B='-0.5', C='0', D='0'), upper=dict(A='0.5', B='0.5', C='0', D='0'),
                         maxGross='1', minNet='-0.2', maxNet='0.2'),
        costModel=dict(modelId='synthetic-cost', version='v1', proportionalRate='0.001', impactCoefficient='0.1',
                       advShares=dict(A='400', B='228', C='1000', D='100')),
        objective=dict(alphaScale='0.1', riskAversion='1'),
        requestedAssurance='none')


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def by_asset(rows, key):
    return {row['assetId']: (fr(row[key]) if isinstance(row[key], dict) else row[key]) for row in rows}


class StrategyConstructionTests(unittest.TestCase):
    def test_signal_validation_exclusions_retained(self):
        r = construct_strategy(config())
        s1 = {row['assetId']: row for row in r['stages']['signalValidation']['assets']}
        self.assertEqual([s1[a]['status'] for a in 'ABCD'], ['valid', 'valid', 'incompatible_horizon', 'stale_signal'])
        self.assertEqual(s1['D']['ageDays'], 11)
        self.assertEqual(by_asset(r['stages']['riskScaling']['assets'], 'status'),
                         dict(A='eligible', B='eligible', C='excluded_incompatible_horizon', D='excluded_stale_signal'))
        self.assertIsNone(by_asset(r['stages']['riskScaling']['assets'], 'rawWeight')['C'])
        self.assertEqual(len(r['positionChanges']), 4)

    def test_hand_computed_risk_scaling(self):
        # score/vol: A .6/.2 = 3, B -.2/.1 = -2; sum|.| = 5 -> A 3/5, B -2/5, gross exactly 1.
        r = construct_strategy(config())
        raw = by_asset(r['stages']['riskScaling']['assets'], 'rawWeight')
        self.assertEqual((raw['A'], raw['B']), (F(3, 5), F(-2, 5)))
        self.assertEqual(abs(raw['A']) + abs(raw['B']), 1)
        self.assertEqual(r['stageVersions']['riskScaling'], 'risk-scaling-1.0.0')
        self.assertEqual(r['modelVersion'], 'strategy-construction-1.0.0')

    def test_clipping_then_gross_scaling(self):
        # Clip A .6 -> .5 (upper); B -.4 unchanged; gross .9 <= 1 so scale factor 1.
        r = construct_strategy(config())
        s3 = r['stages']['constraints']
        self.assertEqual(s3['status'], 'feasible')
        self.assertEqual(by_asset(s3['assets'], 'clippedWeight'), dict(A=F(1, 2), B=F(-2, 5), C=0, D=0))
        self.assertEqual(fr(s3['grossScaleFactor']), 1)
        # maxGross .6: factor .6/.9 = 2/3 -> A 1/3, B -4/15; net 1/15 within [-.2,.2].
        c = config(); c['constraints']['maxGross'] = '0.6'
        s3 = construct_strategy(c)['stages']['constraints']
        self.assertEqual(fr(s3['grossScaleFactor']), F(2, 3))
        w = by_asset(s3['assets'], 'constrainedWeight')
        self.assertEqual((w['A'], w['B']), (F(1, 3), F(-4, 15)))
        self.assertEqual(fr(s3['residuals']['grossSlack']), 0)
        self.assertEqual(fr(s3['residuals']['net']), F(1, 15))

    def test_infeasible_lower_bounds_retained_with_explanations(self):
        # A in [.4,.5], B in [-.5,-.4]: minimum gross .8 > maxGross .6 (proven); scaling breaks both bounds.
        c = config(); c['constraints'].update(maxGross='0.6', lower=dict(A='0.4', B='-0.5', C='0', D='0'),
                                              upper=dict(A='0.5', B='-0.4', C='0', D='0'))
        r = construct_strategy(c)
        self.assertEqual(r['computationStatus'], 'infeasible_constraints')
        self.assertIsNone(r['targets'])
        codes = [(e['code'], e['provenInfeasible']) for e in r['stages']['constraints']['explanations']]
        self.assertIn(('bounds_imply_gross_above_max', True), codes)
        self.assertEqual(codes.count(('bound_violated_after_gross_scaling', False)), 2)
        self.assertEqual(fr(r['stages']['constraints']['explanations'][0]['minimumGrossFromBounds']), F(4, 5))
        self.assertEqual(by_asset(r['stages']['riskScaling']['assets'], 'rawWeight')['A'], F(3, 5))
        self.assertEqual(by_asset(r['stages']['constraints']['assets'], 'clippedWeight')['A'], F(1, 2))
        self.assertTrue(r['stages']['sizing']['status'].startswith('not_run'))
        self.assertTrue(r['stages']['costs']['status'].startswith('not_run'))

    def test_bounds_force_net_outside_band(self):
        # Upper bounds A .1, B -.1 cap net at 0 < minNet .05.
        c = config(); c['constraints'].update(minNet='0.05', upper=dict(A='0.1', B='-0.1', C='0', D='0'))
        r = construct_strategy(c)
        codes = {e['code'] for e in r['stages']['constraints']['explanations']}
        self.assertEqual(codes, {'bounds_force_net_outside_band', 'net_exposure_outside_band'})
        self.assertEqual(r['stages']['constraints']['status'], 'infeasible')
        # Stale D is fixed at zero; a lower bound of .01 makes that structurally impossible.
        c = config(); c['constraints']['lower']['D'] = '0.01'; c['constraints']['upper']['D'] = '0.1'
        e = construct_strategy(c)['stages']['constraints']['explanations']
        self.assertEqual([(x['code'], x.get('assetId')) for x in e], [('excluded_asset_bound_excludes_zero', 'D')])

    def test_lot_rounding_toward_zero_and_cash_identity(self):
        # A .5*1e6/3000 = 166.67 sh -> 16 lots of 10 = 160 sh = 480000; B -.4*1e6/7000 = -57.14 -> -57 sh = -399000.
        r = construct_strategy(config())
        s4 = r['stages']['sizing']
        self.assertEqual(by_asset(s4['assets'], 'targetShares'), dict(A=160, B=-57, C=0, D=0))
        self.assertEqual(by_asset(s4['assets'], 'targetExposureMinor'), dict(A=480000, B=-399000, C=0, D=0))
        self.assertEqual(fr(r['residualCashMinor']), 919000)  # 1e6 - 480000 + 399000
        self.assertEqual(sum(fr(t['targetExposureMinor']) for t in r['targets']) + fr(r['residualCashMinor']), 1000000)
        self.assertEqual(fr(s4['budgetIdentityResidualMinor']), 0)
        self.assertTrue(s4['grossWithinMax'])
        ch = {row['assetId']: row for row in r['positionChanges']}
        self.assertEqual(fr(ch['A']['lotRoundingDelta']), F(-1, 50))  # .48 - .5
        self.assertEqual(fr(ch['A']['rawToFinalDelta']), F(-3, 25))  # .48 - .6
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        c = config(); c['constraints']['lower']['A'] = '0.49'  # final .48 breaches the lower bound
        r = construct_strategy(c)
        self.assertEqual(r['computationStatus'], 'computed_provisional_rounding_breach')
        self.assertEqual(r['stages']['sizing']['roundingBreaches'], ['A'])

    def test_costs_charged_once_on_final_trades(self):
        # Trades A +100, B -57, D -25 (liquidating the stale holding), C 0.
        # A: 300000*.001 + .1*3000*100*sqrt(100/400)=300+15000; B: 399+.1*7000*57*.5=399+19950; D: 100+5000.
        r = construct_strategy(config())
        costs = r['stages']['costs']
        self.assertEqual(by_asset(costs['assets'], 'costMinor'), dict(A=15300, B=20349, C=0, D=5100))
        self.assertEqual(fr(costs['totalCostMinor']), 40749)
        self.assertEqual(sum(by_asset(costs['assets'], 'costMinor').values()), fr(costs['totalCostMinor']))
        for name in ('signalValidation', 'riskScaling', 'constraints', 'sizing'):
            self.assertEqual(fr(r['stages'][name]['costChargedMinor']), 0)
        self.assertEqual(sum(fr(s['costChargedMinor']) for s in r['stages'].values()), 40749)
        self.assertTrue(all(row['sqrtExactness'] == 'exact_rational' for row in costs['assets']))
        self.assertEqual(fr(r['objective']['costTerm']), F(40749, 1000000))

    def test_irrational_impact_declared_and_turnover(self):
        # one-way turnover = (300000+399000+100000)/1e6/2 = .3995
        r = construct_strategy(config())
        self.assertEqual(fr(r['oneWayTurnover']), F(3995, 10000))
        c = config(); c['costModel']['advShares']['A'] = '300'  # sqrt(1/3) is irrational
        row = construct_strategy(c)['stages']['costs']['assets'][0]
        self.assertEqual(row['sqrtExactness'], 'decimal_sqrt_50_significant_digits')
        self.assertAlmostEqual(float(fr(row['impactCostMinor'])), 30000 / 3 ** .5, places=8)

    def test_objective_decomposition(self):
        # final w A .48, B -.399. alpha=.1*(.48*.6+.399*.2)=.03678; risk=(.48*.2)^2+(.399*.1)^2=.01080801;
        # cost=.040749; net=-.01477701 (uneconomic after costs).
        o = construct_strategy(config())['objective']
        self.assertEqual(fr(o['expectedAlpha']), F('0.03678'))
        self.assertEqual(fr(o['riskTerm']), F('0.01080801'))
        self.assertEqual(fr(o['net']), F('-0.01477701'))
        self.assertEqual(o['riskModelScope'], 'diagonal_volatility_only')

    def test_missing_risk_estimate_and_no_eligible_signal(self):
        c = config(); del c['riskModel']['annualisedVol']['B']
        r = construct_strategy(c)
        self.assertEqual(by_asset(r['stages']['riskScaling']['assets'], 'status')['B'], 'missing_risk_estimate')
        self.assertEqual(by_asset(r['stages']['riskScaling']['assets'], 'rawWeight')['A'], 1)
        c = config(); c['signals'][0]['score'] = '0'; c['signals'][1]['score'] = '0'
        r = construct_strategy(c)
        self.assertEqual(r['computationStatus'], 'unavailable_no_eligible_signal')
        self.assertIsNone(r['targets'])
        self.assertEqual(r['stages']['costs']['status'], 'not_run_no_signal')

    def test_invalid_inputs(self):
        cases = [('LOOK_AHEAD', lambda c: c['signals'][0].update(asOf='2026-12-02')),
                 ('UNKNOWN_ASSET', lambda c: c['signals'][0].update(assetId='Z')),
                 ('UNKNOWN_ASSET', lambda c: c['riskModel']['annualisedVol'].update(Z='0.1')),
                 ('DUPLICATE_SIGNAL', lambda c: c['signals'].append(dict(c['signals'][0]))),
                 ('NONPOSITIVE_VOLATILITY', lambda c: c['riskModel']['annualisedVol'].update(A='0')),
                 ('BOUNDS_ORDER', lambda c: c['constraints']['lower'].update(A='0.6')),
                 ('NET_BAND_ORDER', lambda c: c['constraints'].update(minNet='0.3')),
                 ('MISSING_ASSET', lambda c: c['costModel']['advShares'].pop('A')),
                 ('NONPOSITIVE_DOMAIN', lambda c: c['portfolio']['positions'][0].update(priceMinor='0')),
                 ('INVALID_DECIMAL', lambda c: c['signals'][0].update(score=0.6)),
                 ('INPUT_FIELDS', lambda c: c.pop('objective'))]
        for code, mutate in cases:
            c = config(); mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as ctx:
                construct_strategy(c)
            self.assertEqual(ctx.exception.code, code)

    def test_immutability_determinism_and_proof_required(self):
        c = config(); before = copy.deepcopy(c)
        first = construct_strategy(c)
        self.assertEqual(c, before)
        self.assertEqual(first, construct_strategy(copy.deepcopy(before)))
        self.assertEqual(first['experimentStatus'], 'not_run')
        c['requestedAssurance'] = 'proof_required'
        r = construct_strategy(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))


if __name__ == '__main__':
    unittest.main()
