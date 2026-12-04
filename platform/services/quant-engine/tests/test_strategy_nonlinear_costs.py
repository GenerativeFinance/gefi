import copy
import json
import math
import unittest
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.strategy_nonlinear_costs import construct_with_convex_costs, MAX_CANDIDATES
from gefi_quant.cash import NumericalError
from reference_study import execute

SPEC = Path(__file__).parent / 'reference_studies' / 'strategy-nonlinear-costs-2026-12-04-inputs.json'


def construction():
    # Linear-cost slice-1 baseline (impactCoefficient 0): targets A 160 sh (w .48), B -57 sh (w -.399), C/D 0;
    # D's 25 stale shares are liquidated. ADV A 400, B 200, D 100.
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
        costModel=dict(modelId='synthetic-cost', version='v1', proportionalRate='0.001', impactCoefficient='0',
                       advShares=dict(A='400', B='200', C='1000', D='100')),
        objective=dict(alphaScale='0.1', riskAversion='1'),
        requestedAssurance='none')


def tiers(*pairs, eta='0', exponent='2'):
    return dict(modelId='synthetic-convex', version='v1', impactCoefficient=eta, impactExponent=exponent,
                tiers=[dict(upToParticipation=cap, marginalRate=rate) for cap, rate in pairs])


CONVEX = tiers(('0.1', '0.001'), ('0.2', '0.01'), (None, '0.05'))
LINEAR = tiers((None, '0.001'))
QUADRATIC = tiers((None, '0.001'), eta='0.1', exponent='2')


def run(k=None, model=CONVEX):
    return construct_with_convex_costs(dict(construction=k or construction(), convexCostModel=copy.deepcopy(model),
                                            requestedAssurance='none'))


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def by_asset(rows, key):
    return {row['assetId']: (fr(row[key]) if isinstance(row[key], dict) else row[key]) for row in rows}


class StrategyNonlinearCostsTests(unittest.TestCase):
    def test_convex_tiers_choose_partial_rebalance(self):
        # A: w=.003s, gain(s)=.00018s-3.6e-7s^2; step s->s+10 gains .001764-7.2e-6s and costs .03*rate.
        # Shares 1-40 traded at .001, 41-80 at .01, beyond at .05: 130->140 gains .000828 > .0003 (take),
        # 140->150 gains .000756 < .0015 (stop) -> 140. B: k-th short share gains .00014-4.9e-7(2k-1), costs
        # .007*rate: 40th gains .00010129 > .00007, 41st gains .00010031 < .00035 -> -40.
        r = run()
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        rows = r['costAware']['stages']['search']['assets']
        self.assertEqual(by_asset(rows, 'chosenShares'), dict(A=140, B=-40, C=0, D=0))
        self.assertEqual(by_asset(rows, 'candidateCount'), dict(A=11, B=58, C=0, D=0))  # 60..160 by 10; 0..-57
        self.assertEqual(by_asset(rows, 'status')['D'], 'excluded_baseline_target_kept')
        self.assertEqual(by_asset(rows, 'choiceCertification')['A'], 'exact')
        # A contribution: .06*.42 - .04*.42^2 - 1320/1e6 = .0252-.007056-.00132 = .016824
        self.assertEqual(by_asset(rows, 'chosenObjectiveContribution')['A'], F('0.016824'))
        self.assertIsNone(by_asset(rows, 'chosenObjectiveContribution')['C'])
        self.assertEqual(by_asset(r['costAware']['targets'], 'minusBaselineShares'), dict(A=-20, B=17, C=0, D=0))
        self.assertEqual(fr(r['costAware']['residualCashMinor']), 860000)  # 1e6 - 420000 + 280000
        self.assertEqual(r['modelVersion'], 'strategy-nonlinear-costs-1.0.0')
        self.assertEqual(r['baselineVersion'], 'strategy-construction-1.0.0')

    def test_convex_cost_charged_exactly_once(self):
        # A 80 sh: 40*.001+40*.01 = .44 sh-rate *3000 = 1320; B 40 sh: (20*.001+20*.01)*7000 = 1540;
        # D 25 sh at ADV 100: (10*.001+10*.01+5*.05)*4000 = 1440. Total 4300.
        r = run()
        stages = r['costAware']['stages']
        self.assertEqual(by_asset(stages['costs']['assets'], 'costMinor'), dict(A=1320, B=1540, C=0, D=1440))
        self.assertEqual(fr(stages['costs']['totalCostMinor']), 4300)
        self.assertEqual([fr(stages[s]['costChargedMinor']) for s in ('search', 'constraints', 'costs')], [0, 0, 4300])
        self.assertEqual(stages['search']['costUse'], 'decision_only_not_charged')
        ledger = {row['run']: row for row in r['costChargeLedger']}
        self.assertEqual((fr(ledger['baseline']['chargedMinor']), ledger['baseline']['stagesCharging']), (799, ['costs']))
        self.assertEqual((fr(ledger['costAware']['chargedMinor']), ledger['costAware']['stagesCharging']), (4300, ['costs']))
        # Repricing the baseline is evaluation only: the baseline's own charge stays its linear 300+399+100.
        self.assertEqual(r['comparison']['baselineUnderConvexCost']['costUse'], 'evaluation_only_not_charged')
        self.assertEqual(fr(r['baseline']['stages']['costs']['totalCostMinor']), 799)

    def test_objective_decomposition_against_linear_baseline(self):
        # Cost-aware w .42/-.28: alpha .1*(.42*.6+.28*.2)=.0308, risk (.084)^2+(.028)^2=.00784, cost .0043, net .01866.
        # Baseline w .48/-.399: alpha .03678, risk .01080801; linear cost .000799 -> net .02517299.
        # Baseline repriced: A 100 sh (.04+.4+1)*3000=4320, B 57 sh (.02+.2+.85)*7000=7490, D 1440 -> 13250,
        # net .03678-.01080801-.01325 = .01272199; cost-aware minus baseline = .00593801.
        r = run()
        cmp = r['comparison']
        aware = cmp['costAwareUnderConvexCost']
        self.assertEqual([fr(aware[k]) for k in ('expectedAlpha', 'riskTerm', 'costTerm', 'net')],
                         [F('0.0308'), F('0.00784'), F('0.0043'), F('0.01866')])
        self.assertEqual(fr(cmp['baselineLinearCharged']['net']), F('0.02517299'))
        self.assertEqual(fr(cmp['baselineUnderConvexCost']['repricedCostMinor']), 13250)
        self.assertEqual(by_asset(cmp['baselineUnderConvexCost']['assets'], 'costMinor'), dict(A=4320, B=7490, C=0, D=1440))
        self.assertEqual(fr(cmp['baselineUnderConvexCost']['net']), F('0.01272199'))
        diff = cmp['costAwareMinusBaselineUnderConvexCost']
        self.assertEqual(fr(diff['net']), F('0.00593801'))
        self.assertEqual(fr(diff['costTerm']), F('-0.00895'))
        self.assertEqual(aware, r['costAware']['objective'])
        # Turnover: (240000+280000+100000)/1e6/2 = .31 vs baseline (300000+399000+100000)/1e6/2 = .3995.
        self.assertEqual(fr(r['costAware']['oneWayTurnover']), F('0.31'))
        self.assertEqual(fr(cmp['baselineOneWayTurnover']), F('0.3995'))

    def test_constraint_residuals(self):
        # gross .42+.28 = .7, net .14; slacks 1-.7, .14+.2, .2-.14; A upper slack .5-.42.
        res = run()['costAware']['stages']['constraints']['residuals']
        self.assertEqual([fr(res[k]) for k in ('gross', 'net', 'grossSlack', 'netLowerSlack', 'netUpperSlack')],
                         [F('0.7'), F('0.14'), F('0.3'), F('0.34'), F('0.06')])
        slack = {row['assetId']: row for row in res['boundSlack']}
        self.assertEqual((fr(slack['A']['upperSlack']), fr(slack['B']['lowerSlack'])), (F('0.08'), F('0.22')))

    def test_single_tier_reduces_to_linear_baseline(self):
        # One tier at the baseline rate: A 150->160 gains .000684 > .00003, B 57th share .00008463 > .000007,
        # so the search reaches the baseline targets and the repriced cost equals the linear charge 799.
        r = run(model=LINEAR)
        self.assertEqual(by_asset(r['costAware']['targets'], 'targetShares'), dict(A=160, B=-57, C=0, D=0))
        self.assertEqual(fr(r['costAware']['stages']['costs']['totalCostMinor']), 799)
        self.assertEqual(fr(r['comparison']['baselineUnderConvexCost']['repricedCostMinor']), 799)
        self.assertEqual(fr(r['comparison']['costAwareMinusBaselineUnderConvexCost']['net']), 0)

    def test_quadratic_power_law_impact(self):
        # impact .1*price*q^2/ADV. A (q=s-60) step cost .00003+(20q+100)*7.5e-7: s=110 .000855 < gain .000972,
        # s=120 .001005 > .0009 -> 120; cost 180+2700. B: .000133 >= (2k-1)*3.99e-6 -> k=17; 119+1011.5.
        # D 25 sh: 100 + .1*4000*625/100 = 2600. Total 6610.5. Net .36-.119 = .241 needs maxNet .5.
        k = construction(); k['constraints']['maxNet'] = '0.5'
        r = run(k, QUADRATIC)
        costs = r['costAware']['stages']['costs']
        self.assertEqual(by_asset(r['costAware']['targets'], 'targetShares'), dict(A=120, B=-17, C=0, D=0))
        self.assertEqual(by_asset(costs['assets'], 'impactCostMinor'), dict(A=2700, B=F(2023, 2), C=0, D=2500))
        self.assertEqual(by_asset(costs['assets'], 'tierCostMinor'), dict(A=180, B=119, C=0, D=100))
        self.assertEqual(fr(costs['totalCostMinor']), F(13221, 2))
        self.assertTrue(all(row['impactExactness'] == 'exact_rational' for row in costs['assets']))

    def test_infeasible_cost_aware_run_retained(self):
        # Same quadratic choice under the default band: net .241 > .2 -> reported (slack -.041), not repaired.
        r = run(model=QUADRATIC)
        self.assertEqual(r['computationStatus'], 'infeasible_cost_aware_constraints')
        aware = r['costAware']
        self.assertIsNone(aware['targets'])
        self.assertEqual(aware['proposedShares'], dict(A=120, B=-17, C=0, D=0))
        self.assertEqual([e['code'] for e in aware['stages']['constraints']['explanations']], ['net_exposure_outside_band'])
        self.assertEqual(fr(aware['stages']['constraints']['residuals']['netUpperSlack']), F('-0.041'))
        self.assertEqual(aware['stages']['costs']['status'], 'not_run_infeasible_limits')
        self.assertEqual(fr(aware['stages']['costs']['costChargedMinor']), 0)
        self.assertEqual([row['run'] for row in r['costChargeLedger']], ['baseline'])
        self.assertIsNone(r['comparison']['costAwareUnderConvexCost'])
        # Baseline repriced: A q=100 300+.1*3000*1e4/400=7800, B 399+.1*7000*3249/200=11770.5, D 2600 -> 22170.5.
        self.assertEqual(fr(r['comparison']['baselineUnderConvexCost']['repricedCostMinor']), F(44341, 2))

    def test_no_candidate_within_bounds_and_baseline_infeasible(self):
        # lower A .49: baseline 160 sh (w .48) breaches; every candidate .18..48 is below .49.
        k = construction(); k['constraints']['lower']['A'] = '0.49'
        r = run(k)
        self.assertEqual(r['baseline']['computationStatus'], 'computed_provisional_rounding_breach')
        self.assertEqual(r['computationStatus'], 'infeasible_cost_aware_constraints')
        row = r['costAware']['stages']['search']['assets'][0]
        self.assertEqual((row['status'], row['candidateCount'], row['candidatesWithinBounds']),
                         ('infeasible_no_candidate_within_bounds', 11, 0))
        self.assertEqual(r['costAware']['stages']['costs']['status'], 'not_run_search_infeasible')
        # Bounds force gross >= .8 > .6: slice 1 infeasible; the baseline is kept whole and nothing is charged.
        k = construction(); k['constraints'].update(maxGross='0.6', lower=dict(A='0.4', B='-0.5', C='0', D='0'),
                                                    upper=dict(A='0.5', B='-0.4', C='0', D='0'))
        r = run(k)
        self.assertEqual(r['computationStatus'], 'not_run_baseline_infeasible_constraints')
        self.assertEqual(r['baseline']['stages']['constraints']['status'], 'infeasible')
        self.assertIsNone(r['comparison'])
        self.assertEqual(fr(r['costChargeLedger'][0]['chargedMinor']), 0)

    def test_candidate_limit_unavailable(self):
        # B at price 1: -.4*1e6/1 = -400000 sh -> 400001 candidates > limit; counted, not enumerated.
        k = construction(); k['portfolio']['positions'][1]['priceMinor'] = '1'
        r = run(k)
        self.assertEqual(r['computationStatus'], 'unavailable_candidate_limit')
        self.assertEqual(r['costAware']['assetsOverLimit'], [{'assetId': 'B', 'candidateCount': 400001}])
        self.assertEqual(r['costAware']['maxCandidatesPerAsset'], MAX_CANDIDATES)

    def test_irrational_impact_certified_enclosure(self):
        # Exponent 1.5, ADV A 300: baseline A q=100 impact .1*3000*100*sqrt(1/3) = 30000/sqrt(3) ~ 17320.508.
        k = construction(); k['costModel']['advShares']['A'] = '300'; k['constraints']['maxNet'] = '0.5'
        r = run(k, tiers((None, '0'), eta='0.1', exponent='1.5'))
        row = r['comparison']['baselineUnderConvexCost']['assets'][0]
        lo, hi = (fr(x) for x in row['impactEnclosureMinor'])
        self.assertEqual(row['impactExactness'], 'certified_upper_bound_sqrt_scale_1e-30')
        self.assertTrue((lo / 30000) ** 2 <= F(1, 3) <= (hi / 30000) ** 2)  # exact certificate
        self.assertEqual(hi - lo, F(1, 10 ** 26))  # 30000 / (3 * 1e30)
        self.assertEqual(fr(row['impactCostMinor']), hi)  # charged at the upper bound
        self.assertAlmostEqual(float(hi), 30000 / math.sqrt(3), places=6)
        # Independent float brute force over A's grid 60..160 (gain minus .3*q^1.5/sqrt(300)/1e6) picks 80.
        f = {s: .00018 * s - 3.6e-7 * s * s - 300 * (s - 60) ** 1.5 / math.sqrt(300) / 1e6 for s in range(60, 161, 10)}
        self.assertEqual(max(f, key=f.get), 80)
        search = by_asset(r['costAware']['stages']['search']['assets'], 'chosenShares')
        self.assertEqual(search['A'], 80)
        self.assertEqual(by_asset(r['costAware']['stages']['search']['assets'], 'choiceCertification')['A'],
                         'certified_by_enclosure')
        d = {row['assetId']: row for row in r['costAware']['stages']['costs']['assets']}['D']
        self.assertEqual((fr(d['impactCostMinor']), d['impactExactness']), (5000, 'exact_rational'))  # .1*4000*25*.5

    def test_invalid_inputs(self):
        cases = [('COST_NOT_CONVEX', lambda c: c['convexCostModel']['tiers'][1].update(marginalRate='0.0005')),
                 ('TIER_UNBOUNDED', lambda c: c['convexCostModel']['tiers'][2].update(upToParticipation='0.5')),
                 ('TIER_UNBOUNDED', lambda c: c['convexCostModel']['tiers'][0].update(upToParticipation=None)),
                 ('TIER_ORDER', lambda c: c['convexCostModel']['tiers'][1].update(upToParticipation='0.1')),
                 ('RATE_DOMAIN', lambda c: c['convexCostModel']['tiers'][2].update(marginalRate='1.5')),
                 ('IMPACT_EXPONENT_POLICY', lambda c: c['convexCostModel'].update(impactExponent='3')),
                 ('NEGATIVE_DOMAIN', lambda c: c['convexCostModel'].update(impactCoefficient='-0.1')),
                 ('INPUT_FIELDS', lambda c: c['convexCostModel']['tiers'].clear()),
                 ('BASELINE_COST_NOT_LINEAR', lambda c: c['construction']['costModel'].update(impactCoefficient='0.1')),
                 ('ASSURANCE_POLICY', lambda c: c['construction'].update(requestedAssurance='proof_required')),
                 ('LOOK_AHEAD', lambda c: c['construction']['signals'][0].update(asOf='2026-12-02')),
                 ('INPUT_FIELDS', lambda c: c.pop('convexCostModel'))]
        for code, mutate in cases:
            c = dict(construction=construction(), convexCostModel=copy.deepcopy(CONVEX), requestedAssurance='none')
            mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as ctx:
                construct_with_convex_costs(c)
            self.assertEqual(ctx.exception.code, code)

    def test_immutability_determinism_and_proof_required(self):
        c = dict(construction=construction(), convexCostModel=copy.deepcopy(CONVEX), requestedAssurance='none')
        before = copy.deepcopy(c)
        first = construct_with_convex_costs(c)
        self.assertEqual(c, before)
        self.assertEqual(first, construct_with_convex_costs(copy.deepcopy(before)))
        self.assertEqual(first['experimentStatus'], 'not_run')
        json.dumps(first, allow_nan=False)
        c['requestedAssurance'] = 'proof_required'
        r = construct_with_convex_costs(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_spec_executes(self):
        spec = json.loads(SPEC.read_text())
        self.assertEqual(spec['profile'], 'strategy-nonlinear-costs-2026-12-04')
        self.assertEqual(len(execute(spec)), 7)


if __name__ == '__main__':
    unittest.main()
