import copy
import json
import math
import unittest
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.strategy_outcomes import strategy_outcomes
from gefi_quant.cash import NumericalError
from reference_study import execute

STUDIES = Path(__file__).parent / 'reference_studies'
SIGMA = [['0.04', '0.01'], ['0.01', '0.01']]  # vols .2/.1, correlation .01/(.2*.1) = .5; det .0003 >= 0


def construction(decision, nav, prices, held, scores, adv):
    return dict(
        decisionDate=decision, signalPolicy=dict(horizonDays=20, maxSignalAgeDays=5),
        signals=[dict(assetId=a, score=scores[a], asOf=decision, horizonDays=20) for a in 'XY'],
        portfolio=dict(currency='USD', navMinor=nav, positions=[
            dict(assetId=a, priceMinor=prices[a], lotSize=1, currentShares=held[a]) for a in 'XY']),
        riskModel=dict(modelId='synthetic-vol', version='v1', annualisedVol=dict(X='0.2', Y='0.1')),
        targetGross='1',
        constraints=dict(lower=dict(X='-1', Y='-1'), upper=dict(X='1', Y='1'), maxGross='1', minNet='-0.1', maxNet='0.1'),
        costModel=dict(modelId='synthetic-cost', version='v1', proportionalRate='0.001', impactCoefficient='0.01',
                       advShares=adv),
        objective=dict(alphaScale='0.1', riskAversion='2'), requestedAssurance='none')


def period(pid, k, start, end, returns, yf='0.25', sigma=SIGMA):
    return dict(periodId=pid, construction=k,
                covarianceModel=dict(modelId='synthetic-cov', version='v1', asOf=k['decisionDate'], assetIds=['X', 'Y'],
                                     covariance=copy.deepcopy(sigma)),
                realised=dict(startDate=start, endDate=end, returns=returns), periodYearFraction=yf)


# P1: scores .4/-.2, vols .2/.1 -> score/vol 2/-2 -> w .5/-.5; 500 X @1000, -250 Y @2000; returns .1/.05.
P1 = period('p1', construction('2026-01-02', '1000000', dict(X='1000', Y='2000'), dict(X='0', Y='0'),
                               dict(X='0.4', Y='-0.2'), dict(X='2000', Y='1000')),
            '2026-01-05', '2026-03-31', dict(X='0.1', Y='0.05'))
# P2: carried NAV 1e6*(1+.019) = 1019000, prices 1000*1.1, 2000*1.05; holds P1 targets 500/-250.
P2 = period('p2', construction('2026-04-01', '1019000', dict(X='1100', Y='2100'), dict(X='500', Y='-250'),
                               dict(X='0.4', Y='-0.2'), dict(X='148', Y='32')),
            '2026-04-02', '2026-06-30', dict(X='-0.05', Y='0.02'))
# P3: score/vol 1/-2 -> w 1/3,-2/3, net -1/3 < minNet -.1 -> infeasible. NAV 1019000-35974 = 983026.
P3 = period('p3', construction('2026-07-01', '983026', dict(X='1045', Y='2142'), dict(X='463', Y='-242'),
                               dict(X='0.2', Y='-0.2'), dict(X='1000', Y='1000')),
            '2026-07-02', '2026-09-30', dict(X='0.03', Y='0.01'))


def config(*periods):
    return dict(periods=copy.deepcopy(list(periods)), requestedAssurance='none')


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def error_code(c):
    try:
        strategy_outcomes(c)
    except NumericalError as e:
        return e.code
    return None


class StrategyOutcomesTests(unittest.TestCase):
    def test_covariance_objective_two_by_two(self):
        # w=(.5,-.5): w'Sw = .25*.04 + .25*.01 - 2*.25*.01 = .0075; riskAversion 2 -> .015.
        # Slice-1 diagonal term 2*((.5*.2)^2+(.5*.1)^2) = .025; difference -.01 = off-diagonal 2*(-.005).
        o = strategy_outcomes(config(P1))['periods'][0]['objectiveRisk']
        self.assertEqual(fr(o['covarianceRiskTerm']), F(3, 200))
        self.assertEqual(fr(o['slice1DiagonalRiskTerm']), F(1, 40))
        self.assertEqual(fr(o['differenceCovarianceMinusSlice1']), F(-1, 100))
        self.assertEqual(fr(o['covarianceOffDiagonalPart']), F(-1, 100))
        self.assertEqual(fr(o['diagonalMismatchCovarianceMinusSlice1']), 0)
        # alpha .1*(.5*.4+.5*.2) = .03; cost 6000/1e6 = .006; nets .03-.015-.006 = .009 and .03-.025-.006 = -.001.
        self.assertEqual(fr(o['netWithCovariance']), F(9, 1000))
        self.assertEqual(fr(o['netSlice1Diagonal']), F(-1, 1000))

    def test_predicted_vol_and_single_period_outcome(self):
        # predicted variance .0075*.25 = .001875; gross (500000*.1 - 500000*.05)/1e6 = .025;
        # costs X 500+.01*1000*500*.5 = 3000, Y 500+.01*2000*250*.5 = 3000 -> 6000; net .025-.006 = .019.
        r = strategy_outcomes(config(P1))
        p = r['periods'][0]
        self.assertEqual(fr(p['prediction']['predictedVariance']), F(3, 1600))
        self.assertAlmostEqual(p['prediction']['predictedVol'], 0.04330127018922193, places=14)
        self.assertEqual((fr(p['outcome']['grossReturn']), fr(p['outcome']['netReturn'])), (F(1, 40), F(19, 1000)))
        self.assertEqual((fr(p['outcome']['costMinor']), fr(p['outcome']['grossPnlMinor'])), (6000, 25000))
        self.assertEqual((p['outcomeStatus'], p['holdingsContinuity']), ('evaluated', 'initial_holdings_declared'))
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual(r['aggregate']['volComparisonStatus'], 'unavailable_fewer_than_two_evaluated_periods')
        self.assertEqual((r['modelVersion'], r['constructionVersion']), ('strategy-outcomes-1.0.0', 'strategy-construction-1.0.0'))

    def test_two_period_continuity_and_nav_carry(self):
        # P2 shares: trunc(509500/1100) = 463 (509300), trunc(-509500/2100) = -242 (-508200).
        # Trades -37 X, +8 Y (|q|/adv = 1/4): X 40.7+203.5, Y 16.8+84 -> cost 345.
        # gross (509300*-.05 - 508200*.02)/1019000 = -35629/1019000; net -(35629+345)/1019000.
        r = strategy_outcomes(config(P1, P2))
        p = r['periods'][1]
        self.assertEqual(p['holdingsContinuity'], 'matches_previous_targets')
        self.assertEqual([t['targetShares'] for t in p['construction']['targets']], [463, -242])
        self.assertEqual(fr(p['outcome']['costMinor']), 345)
        self.assertEqual(fr(p['outcome']['grossReturn']), F(-35629, 1019000))
        self.assertEqual(fr(p['outcome']['netReturn']), F(-35974, 1019000))
        self.assertEqual(fr(p['navContinuity']['carriedNavMinor']), 1019000)
        self.assertEqual(fr(p['navContinuity']['declaredMinusCarriedMinor']), 0)
        # Declared NAV off by 1000 is reported, not rejected.
        c = config(P1, P2); c['periods'][1]['construction']['portfolio']['navMinor'] = '1020000'
        self.assertEqual(fr(strategy_outcomes(c)['periods'][1]['navContinuity']['declaredMinusCarriedMinor']), 1000)

    def test_infeasible_period_retained_and_counted(self):
        r = strategy_outcomes(config(P1, P2, P3))
        p3 = r['periods'][2]
        self.assertEqual((p3['constructionStatus'], p3['outcomeStatus']), ('infeasible_constraints', 'not_evaluated_infeasible_constraints'))
        self.assertIsNone(p3['outcome']); self.assertIsNone(p3['prediction']); self.assertIsNone(p3['objectiveRisk'])
        self.assertEqual(fr(p3['navContinuity']['declaredMinusCarriedMinor']), 0)  # 1019000-35974 = 983026
        a = r['aggregate']
        self.assertEqual((a['periodCount'], a['evaluatedPeriodCount'], a['notEvaluatedPeriodCount']), (3, 2, 1))
        self.assertEqual(a['countsByConstructionStatus'], {'computed_provisional': 2, 'infeasible_constraints': 1})
        self.assertEqual(a['notEvaluatedPeriodIds'], ['p3'])
        self.assertEqual(r['computationStatus'], 'computed_provisional_with_unevaluated_periods')
        # Means over the two evaluated periods: (25475-35629)/1019000/2 and (19361-35974)/1019000/2.
        self.assertEqual(fr(a['meanGrossReturn']), F(-10154, 2038000))
        self.assertEqual(fr(a['meanNetReturn']), F(-16613, 2038000))
        self.assertEqual(fr(a['totalCostMinor']), 6345)

    def test_realised_versus_predicted_vol(self):
        # Two returns: sample std = |g1-g2|/sqrt(2) = (25475+35629)/1019000/sqrt(2).
        # P2 w = (5093,-5082)/10190: w'Sw*10190^2 = .04*5093^2 + .01*5082^2 - .02*5093*5082 = 778160.68.
        a = strategy_outcomes(config(P1, P2, P3))['aggregate']
        realised = 61104 / 1019000 / math.sqrt(2)
        predicted = (math.sqrt(0.001875) + math.sqrt(0.25 * 778160.68 / 10190 ** 2)) / 2
        self.assertAlmostEqual(a['realisedVol'], realised, places=13)
        self.assertAlmostEqual(a['meanPredictedVol'], predicted, places=13)
        self.assertAlmostEqual(a['realisedToPredictedVolRatio'], realised / predicted, places=12)
        self.assertEqual((a['volComparisonStatus'], a['periodLengthsEqual']), ('computed', True))
        c = config(P1, P2); c['periods'][1]['periodYearFraction'] = '0.5'
        self.assertEqual(strategy_outcomes(c)['aggregate']['volComparisonStatus'], 'computed_unequal_period_lengths')

    def test_holdings_carry_after_infeasible_and_continuity_errors(self):
        # P3 made no trades, so P4 must hold P3's declared holdings 463/-242, not anything else.
        p4 = period('p4', construction('2026-10-01', '1000000', dict(X='1000', Y='2000'), dict(X='463', Y='-242'),
                                       dict(X='0.4', Y='-0.2'), dict(X='1000', Y='1000')),
                    '2026-10-02', '2026-12-31', dict(X='0', Y='0'))
        r = strategy_outcomes(config(P1, P2, P3, p4))
        self.assertEqual(r['periods'][3]['holdingsContinuity'], 'matches_previous_untraded_holdings')
        self.assertEqual(r['periods'][3]['navContinuity']['status'], 'unavailable_previous_period_not_evaluated')
        bad = config(P1, P2); bad['periods'][1]['construction']['portfolio']['positions'][0]['currentShares'] = '499'
        self.assertEqual(error_code(bad), 'HOLDINGS_CONTINUITY')
        bad = config(P1, P2, P3, p4); bad['periods'][3]['construction']['portfolio']['positions'][0]['currentShares'] = '0'
        self.assertEqual(error_code(bad), 'HOLDINGS_CONTINUITY')

    def test_diagonal_mismatch_reported_separately(self):
        # Sigma_XX .05 vs slice-1 vol^2 .04: mismatch 2*.25*.01 = .005; total diff .005 - .01 = -.005.
        c = config(P1); c['periods'][0]['covarianceModel']['covariance'][0][0] = '0.05'
        o = strategy_outcomes(c)['periods'][0]['objectiveRisk']
        self.assertEqual(fr(o['diagonalMismatchCovarianceMinusSlice1']), F(1, 200))
        self.assertEqual(fr(o['differenceCovarianceMinusSlice1']), F(-1, 200))

    def test_covariance_validation(self):
        cases = [('COVARIANCE_ASYMMETRIC', [['0.04', '0.01'], ['0.02', '0.01']]),
                 ('COVARIANCE_NOT_PSD', [['0.01', '0.02'], ['0.02', '0.01']]),  # det .0001-.0004 < 0
                 ('COVARIANCE_NOT_PSD', [['-0.01', '0'], ['0', '0.01']]),
                 ('COVARIANCE_DIMENSION', [['0.04', '0.01']]),
                 ('INVALID_DECIMAL', [[0.04, '0.01'], ['0.01', '0.01']])]
        for code, sigma in cases:
            with self.subTest(code=code):
                self.assertEqual(error_code(config(period('p1', P1['construction'], '2026-01-05', '2026-03-31',
                                                          P1['realised']['returns'], sigma=sigma))), code)
        singular = [['0.04', '0.02'], ['0.02', '0.01']]  # det 0: PSD, accepted; w'Sw = .25*(.04+.01-.04) = .0025
        r = strategy_outcomes(config(period('p1', P1['construction'], '2026-01-05', '2026-03-31',
                                            P1['realised']['returns'], sigma=singular)))
        self.assertEqual(fr(r['periods'][0]['prediction']['portfolioVarianceAnnualised']), F(1, 400))
        for code, mutate in [('LOOK_AHEAD', lambda m: m.update(asOf='2026-01-03')),
                             ('MISSING_ASSET', lambda m: m.update(assetIds=['X'], covariance=[['0.04']])),
                             ('UNKNOWN_ASSET', lambda m: m.update(assetIds=['X', 'Z'])),
                             ('DUPLICATE_ASSET', lambda m: m.update(assetIds=['X', 'X']))]:
            c = config(P1); mutate(c['periods'][0]['covarianceModel'])
            self.assertEqual(error_code(c), code)

    def test_period_and_realised_validation(self):
        cases = [('LOOK_AHEAD', lambda c: c['periods'][0]['realised'].update(startDate='2026-01-02')),
                 ('PERIOD_ORDER', lambda c: c['periods'][0]['realised'].update(endDate='2026-01-04')),
                 ('SIMPLE_RETURN_RANGE', lambda c: c['periods'][0]['realised']['returns'].update(X='-1.5')),
                 ('MISSING_ASSET', lambda c: c['periods'][0]['realised']['returns'].pop('Y')),
                 ('YEAR_FRACTION_DOMAIN', lambda c: c['periods'][0].update(periodYearFraction='0')),
                 ('PERIOD_ORDER', lambda c: c['periods'][0]['realised'].update(endDate='2026-04-02')),  # overlaps P2 decision
                 ('DUPLICATE_PERIOD', lambda c: c['periods'][1].update(periodId='p1')),
                 ('ASSURANCE_POLICY', lambda c: c['periods'][1]['construction'].update(requestedAssurance='proof_required')),
                 ('LOOK_AHEAD', lambda c: c['periods'][1]['construction']['signals'][0].update(asOf='2026-04-02')),
                 ('INPUT_FIELDS', lambda c: c.update(periods=[]))]
        for code, mutate in cases:
            c = config(P1, P2); mutate(c)
            with self.subTest(code=code):
                self.assertEqual(error_code(c), code)

    def test_no_evaluated_periods(self):
        c = config(P1); c['periods'][0]['construction']['signals'][0]['score'] = '0'
        c['periods'][0]['construction']['signals'][1]['score'] = '0'
        r = strategy_outcomes(c)
        self.assertEqual(r['computationStatus'], 'unavailable_no_evaluated_periods')
        self.assertEqual(r['periods'][0]['outcomeStatus'], 'not_evaluated_unavailable_no_eligible_signal')
        self.assertEqual(r['aggregate']['countsByConstructionStatus'], {'unavailable_no_eligible_signal': 1})
        self.assertIsNone(r['aggregate']['meanGrossReturn'])
        self.assertEqual(r['aggregate']['volComparisonStatus'], 'unavailable_no_evaluated_periods')

    def test_immutability_determinism_and_proof_required(self):
        c = config(P1, P2, P3); before = copy.deepcopy(c)
        first = strategy_outcomes(c)
        self.assertEqual(c, before)
        self.assertEqual(first, strategy_outcomes(copy.deepcopy(before)))
        self.assertEqual(first['experimentStatus'], 'not_run')
        c['requestedAssurance'] = 'proof_required'
        r = strategy_outcomes(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_inputs_execute(self):
        for name, n in (('strategy-construction-2026-12-04', 7), ('strategy-outcomes-2026-12-04', 7)):
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), n)


if __name__ == '__main__':
    unittest.main()
