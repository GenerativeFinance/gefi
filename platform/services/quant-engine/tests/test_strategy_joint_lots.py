"""Independent finite-grid arithmetic fixtures; never consume retained final books."""
from copy import deepcopy
from fractions import Fraction as F
from itertools import product
import json
import random
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.strategy_joint_lots import construct_joint_lots
from gefi_quant.strategy_nonlinear_costs import construct_with_convex_costs


def config():
    return dict(construction=dict(decisionDate='2040-01-02', signalPolicy=dict(horizonDays=20, maxSignalAgeDays=5),
        signals=[dict(assetId=a, score=s, asOf='2040-01-01', horizonDays=20) for a,s in [('A','1'),('B','0.2')]],
        portfolio=dict(currency='USD',navMinor='10000',positions=[dict(assetId=a,priceMinor='100',lotSize=1,currentShares='0') for a in ('A','B')]),
        riskModel=dict(modelId='synthetic-diagonal',version='1',annualisedVol={'A':'0.2','B':'0.2'}),
        targetGross='0.6', constraints=dict(lower={'A':'0','B':'0'},upper={'A':'0.5','B':'0.5'},maxGross='0.6',minNet='0.6',maxNet='0.6'),
        costModel=dict(modelId='adv-only',version='1',proportionalRate='0',impactCoefficient='0',advShares={'A':'1000','B':'1000'}),
        objective=dict(alphaScale='0.1',riskAversion='1'), requestedAssurance='none'),
        convexCostModel=dict(modelId='synthetic-convex',version='1',tiers=[dict(upToParticipation=None,marginalRate='0.04')],impactCoefficient='0',impactExponent='2'),
        covarianceModel=dict(modelId='synthetic-full',version='1',asOf='2040-01-01',assetIds=['A','B'],covariance=[['0.04','0'],['0','0.04']]),
        jointPolicy=dict(maxJointCandidates=20000,maxOneWayTurnover='1',maxTradeShares={'A':'100','B':'100'},minPostCostCashMinor='0'),
        requestedAssurance='none')


def fraction(value):
    return F(int(value['numerator']),int(value['denominator']))


def oracle(c, bound):
    """Independent broad signed-integer domain, fee integral and dense quadratic form.

    Small unit fixtures only. No producer residual, domain helper or objective used.
    """
    k=c['construction']; p=k['portfolio']; nav=F(p['navMinor']); positions={r['assetId']:r for r in p['positions']}
    ids=sorted(positions); scores={r['assetId']:F(r['score']) for r in k['signals']}
    cm=c['convexCostModel']; cv=c['covarianceModel']; names=cv['assetIds']; choices=[]
    for values in product(range(-bound,bound+1),repeat=len(ids)):
        weights={a:F(s)*F(positions[a]['priceMinor'])/nav for a,s in zip(ids,values)}
        if any(s%positions[a]['lotSize'] and s!=int(positions[a]['currentShares']) for a,s in zip(ids,values)):continue
        if any(not F(k['constraints']['lower'][a])<=w<=F(k['constraints']['upper'][a]) for a,w in weights.items()):continue
        if any(abs(s-int(positions[a]['currentShares']))>int(c['jointPolicy']['maxTradeShares'][a]) for a,s in zip(ids,values)):continue
        if sum(map(abs,weights.values()))>min(F(k['targetGross']),F(k['constraints']['maxGross'])):continue
        if not F(k['constraints']['minNet'])<=sum(weights.values())<=F(k['constraints']['maxNet']):continue
        turnover=sum(abs(s-int(positions[a]['currentShares']))*F(positions[a]['priceMinor']) for a,s in zip(ids,values))/(2*nav)
        if turnover>F(c['jointPolicy']['maxOneWayTurnover']):continue
        fee=F(0)
        for a,s in zip(ids,values):
            q=abs(s-int(positions[a]['currentShares'])); price=F(positions[a]['priceMinor']);adv=F(k['costModel']['advShares'][a]);used=F(0)
            for band in cm['tiers']:
                end=F(q) if band['upToParticipation'] is None else min(F(q),F(band['upToParticipation'])*adv)
                fee+=max(F(0),end-used)*F(band['marginalRate'])*price;used=end
            fee+=F(cm['impactCoefficient'])*price*q*q/adv
        cash=nav-sum(weights.values())*nav-fee
        if cash<F(c['jointPolicy']['minPostCostCashMinor']):continue
        variance=sum(weights[a]*weights[b]*F(cv['covariance'][names.index(a)][names.index(b)]) for a in ids for b in ids)
        objective=F(k['objective']['alphaScale'])*sum(weights[a]*scores[a] for a in ids)-F(k['objective']['riskAversion'])*variance-fee/nav
        choices.append(dict(shares=values,net=objective,cost=fee,cash=cash,variance=variance,turnover=turnover))
    return min(choices,key=lambda x:(-x['net'],x['turnover'],x['shares'])) if choices else None


class JointLotsTests(unittest.TestCase):
    def test_hand_joint_recovery_and_once_charged_cash(self):
        c=config(); old=construct_with_convex_costs({k:c[k] for k in ('construction','convexCostModel','requestedAssurance')})
        self.assertEqual(old['costAware']['status'],'infeasible_portfolio_limits')
        out=construct_joint_lots(c)
        self.assertEqual(out['computationStatus'],'computed')
        self.assertEqual([r['targetShares'] for r in out['targets']],[50,10])
        self.assertEqual(fraction(out['costs']['costChargedMinor']),240)
        self.assertEqual(fraction(out['objective']['postCostCashMinor']),3760)
        self.assertEqual(fraction(out['objective']['preCostCashMinor']),4000)
        self.assertEqual(fraction(out['objective']['net']),F(176,10000))
        self.assertEqual(fraction(out['objective']['annualisedVariance']),F(104,10000))
        self.assertEqual(fraction(out['objective']['oneWayTurnover']),F(3,10))
        self.assertEqual(fraction(out['constraints']['residuals']['budgetIdentityResidualMinor']),0)
        self.assertEqual(fraction(out['constraints']['costChargedMinor'])+fraction(out['search']['costChargedMinor']),0)
        self.assertEqual(int(out['search']['candidateCount']),2601)

    def test_independent_seeded_small_grids(self):
        rng=random.Random(1877501)
        for i in range(30):
            c=config();k=c['construction'];k['portfolio']['navMinor']='1000'
            for p in k['portfolio']['positions']:p['currentShares']=str(rng.randint(-2,2));p['lotSize']=rng.choice([1,2,3])
            for s in k['signals']:
                numerator=rng.randint(-4,4)
                s['score']=f'{"-" if numerator<0 else ""}{abs(numerator)//10}.{abs(numerator)%10}'
            k['constraints'].update(lower={'A':'-0.5','B':'-0.5'},upper={'A':'0.5','B':'0.5'},minNet='-0.4',maxNet='0.4')
            c['jointPolicy'].update(maxTradeShares={'A':'4','B':'4'},maxOneWayTurnover=rng.choice(['0.1','0.3','1']),minPostCostCashMinor=rng.choice(['0','600','1000']))
            c['convexCostModel'].update(tiers=[dict(upToParticipation='0.002',marginalRate='0.01'),dict(upToParticipation=None,marginalRate='0.04')],impactCoefficient='0.2')
            covariance=rng.choice(['-0.02','0','0.02'])
            c['covarianceModel']['covariance']=[['0.04',covariance],[covariance,'0.09']]
            expected=oracle(c,5);out=construct_joint_lots(c)
            with self.subTest(case=i):
                if expected is None:self.assertEqual(out['computationStatus'],'infeasible');continue
                self.assertEqual(out['computationStatus'],'computed')
                self.assertEqual(tuple(r['targetShares'] for r in out['targets']),expected['shares'])
                for key,actual in [('net','net'),('cost','costChargedMinor'),('cash','postCostCashMinor'),('variance','annualisedVariance'),('turnover','oneWayTurnover')]:
                    obj=out['costs'] if key=='cost' else out['objective']
                    self.assertEqual(fraction(obj[actual]),expected[key])
                search=out['search'];self.assertEqual(search['enumeratedCandidates'],int(search['candidateCount']))
                self.assertEqual(search['enumeratedCandidates'],search['feasibleCandidates']+sum(search['rejections'].values()))

    def test_correlated_singular_psd_risk_is_not_diagonal(self):
        c=config();k=c['construction'];k['constraints'].update(lower={'A':'-0.3','B':'-0.3'},upper={'A':'0.3','B':'0.3'},minNet='0',maxNet='0')
        k['signals'][1]['score']='-1';c['convexCostModel']['tiers'][0]['marginalRate']='0'
        c['covarianceModel']['covariance']=[['0.04','0.04'],['0.04','0.04']]
        out=construct_joint_lots(c)
        self.assertEqual([r['targetShares'] for r in out['targets']],[30,-30])
        self.assertEqual(fraction(out['objective']['annualisedVariance']),0)
        self.assertGreater(sum(fraction(r['finalWeight'])**2*F('.04') for r in out['targets']),0)

    def test_post_cost_cash_can_make_full_investment_infeasible(self):
        c=config();c['jointPolicy']['minPostCostCashMinor']='3900'
        out=construct_joint_lots(c)
        self.assertEqual(out['computationStatus'],'infeasible')
        self.assertGreater(out['search']['rejections']['post_cost_cash'],0)
        self.assertIsNone(out['targets']);self.assertIsNone(out['objective'])
        self.assertEqual(fraction(out['costs']['costChargedMinor']),0)

    def test_turnover_liquidity_and_empty_domain(self):
        for change in [lambda c:c['jointPolicy'].update(maxOneWayTurnover='0.29'),
                       lambda c:c['jointPolicy'].update(maxTradeShares={'A':'5','B':'5'})]:
            c=config();change(c);self.assertEqual(construct_joint_lots(c)['computationStatus'],'infeasible')
        c=config();k=c['construction'];k['constraints']['lower']['A']='0.011';k['constraints']['upper']['A']='0.019'
        k['constraints']['lower']['B']='-1000000';k['constraints']['upper']['B']='1000000'
        c['jointPolicy']['maxTradeShares']['B']='1000000000'
        with patch('gefi_quant.strategy_joint_lots._cost_row',side_effect=AssertionError('must not allocate/cost')):
            out=construct_joint_lots(c)
        self.assertEqual(out['computationStatus'],'infeasible');self.assertEqual(out['search']['candidateCount'],'0')
        self.assertEqual(out['search']['enumeratedCandidates'],0)

    def test_work_and_share_limits_refuse_before_cost_evaluation(self):
        c=config();c['jointPolicy']['maxJointCandidates']=2
        with patch('gefi_quant.strategy_joint_lots._cost_row',side_effect=AssertionError('must not cost')):
            out=construct_joint_lots(c)
        self.assertEqual(out['reason'],'JOINT_CANDIDATE_LIMIT');self.assertIsNone(out['targets'])
        c=config();k=c['construction'];k['constraints'].update(lower={'A':'1000000','B':'1000000'},upper={'A':'1000000','B':'1000000'})
        for p in k['portfolio']['positions']:p['currentShares']='1000000000'
        # Liquidation distance cannot reach those bounds; a genuine empty grid, not a false resource certificate.
        self.assertEqual(construct_joint_lots(c)['computationStatus'],'infeasible')
        c=config();k=c['construction'];k['portfolio']['navMinor']='1000000000000'
        k['constraints'].update(lower={'A':'0.002','B':'0.002'},upper={'A':'0.002','B':'0.002'})
        for p in k['portfolio']['positions']:p.update(priceMinor='1',currentShares='1000000000')
        c['jointPolicy']['maxTradeShares']={'A':'1000000000','B':'1000000000'}
        with patch('gefi_quant.strategy_joint_lots._cost_row',side_effect=AssertionError('must not cost')):
            out=construct_joint_lots(c)
        self.assertEqual(out['reason'],'JOINT_TARGET_SHARE_DOMAIN')
        self.assertEqual(out['search']['enumeratedCandidates'],0)

    def test_three_asset_grid_against_independent_oracle(self):
        c=config();k=c['construction'];k['portfolio']['navMinor']='1000'
        k['portfolio']['positions'].append(dict(assetId='C',priceMinor='100',lotSize=1,currentShares='0'))
        k['signals'].append(dict(assetId='C',score='-0.2',asOf='2040-01-01',horizonDays=20))
        k['riskModel']['annualisedVol']['C']='0.2';k['costModel']['advShares']['C']='1000'
        k['constraints'].update(lower={a:'-0.2' for a in 'ABC'},upper={a:'0.2' for a in 'ABC'},minNet='-0.3',maxNet='0.3')
        c['jointPolicy']['maxTradeShares']['C']='4'
        c['covarianceModel'].update(assetIds=['A','B','C'],covariance=[['0.04','0','0'],['0','0.04','0'],['0','0','0.04']])
        out=construct_joint_lots(c);expected=oracle(c,2)
        self.assertEqual(tuple(r['targetShares'] for r in out['targets']),expected['shares'])
        self.assertEqual(fraction(out['objective']['net']),expected['net'])
        self.assertEqual(out['search']['enumeratedCandidates'],125)

    def test_objective_turnover_and_lexicographic_ties(self):
        c=config();k=c['construction'];k['portfolio']['navMinor']='1000'
        k['objective']['riskAversion']='0'
        for s in k['signals']:s['score']='0'
        c['convexCostModel']['tiers'][0]['marginalRate']='0'
        k['constraints'].update(minNet='0.2',maxNet='0.2')
        out=construct_joint_lots(c)
        self.assertEqual([r['targetShares'] for r in out['targets']],[0,2])
        k['portfolio']['positions'][0]['currentShares']='1';k['portfolio']['positions'][1]['currentShares']='1'
        out=construct_joint_lots(c)
        self.assertEqual([r['targetShares'] for r in out['targets']],[1,1])
        self.assertEqual(fraction(out['objective']['oneWayTurnover']),0)

    def test_full_supported_twenty_thousand_point_budget(self):
        c=config();k=c['construction'];k['portfolio'].update(navMinor='1000000',positions=k['portfolio']['positions'][:1])
        k['signals']=k['signals'][:1];k['targetGross']='1'
        k['riskModel']['annualisedVol'].pop('B');k['costModel']['advShares'].pop('B')
        k['constraints'].update(lower={'A':'-0.9999'},upper={'A':'1'},maxGross='1',minNet='-1',maxNet='1')
        c['jointPolicy']['maxTradeShares']={'A':'10000'}
        c['covarianceModel'].update(assetIds=['A'],covariance=[['0.04']])
        out=construct_joint_lots(c)
        self.assertEqual(out['search']['candidateCount'],'20000')
        self.assertEqual(out['search']['enumeratedCandidates'],20000)
        # Positive-side derivative .1-.04-2*.04*w=0 gives exactly w=.75;
        # the negative side and cash-infeasible upper tail cannot improve it.
        self.assertEqual(out['targets'][0]['targetShares'],7500)
        self.assertEqual(fraction(out['objective']['net']),F('.0225'))
        self.assertEqual(fraction(out['objective']['postCostCashMinor']),220000)

    def test_excluded_frozen_holdings_still_have_risk_and_no_invented_alpha(self):
        for reason,change in [
            ('missing_signal',lambda k:k.update(signals=k['signals'][1:])),
            ('stale_signal',lambda k:k['signals'][0].update(asOf='2039-01-01')),
            ('incompatible_horizon',lambda k:k['signals'][0].update(horizonDays=21)),
            ('missing_risk_estimate',lambda k:k['riskModel']['annualisedVol'].pop('A'))]:
            c=config();k=c['construction'];k['portfolio']['positions'][0]['currentShares']='20';change(k)
            out=construct_joint_lots(c)
            with self.subTest(reason=reason):
                self.assertEqual(out['targets'][0]['targetShares'],20)
                self.assertEqual(out['targets'][0]['tradeShares'],0)
                self.assertEqual(out['signalEligibility'][0]['status'],reason)
                self.assertEqual(fraction(out['objective']['expectedAlpha']),F('.008'))
                self.assertEqual(fraction(out['objective']['annualisedVariance']),F('.008'))
        c=config();k=c['construction'];k['signals']=k['signals'][1:]
        k['signals'][0]['asOf']='2039-01-01'
        out=construct_joint_lots(c)
        self.assertEqual(out['reason'],'NO_ELIGIBLE_SIGNAL');self.assertIsNone(out['targets'])

    def test_odd_lot_hold_zero_turnover_and_order_stability(self):
        c=config();k=c['construction'];k['portfolio']['navMinor']='1000'
        for p in k['portfolio']['positions']:p['currentShares']='1';p['lotSize']=2
        k['constraints'].update(minNet='0.2',maxNet='0.2')
        c['jointPolicy']['maxOneWayTurnover']='0'
        c['covarianceModel']['covariance']=[['0.04','0.01'],['0.01','0.09']]
        out=construct_joint_lots(c)
        self.assertEqual([r['targetShares'] for r in out['targets']],[1,1])
        self.assertEqual(fraction(out['costs']['costChargedMinor']),0)
        self.assertEqual(fraction(out['objective']['annualisedVariance']),F('.0015'))
        c=deepcopy(c);c['construction']['portfolio']['positions'].reverse();c['construction']['signals'].reverse()
        c['covarianceModel']['assetIds'].reverse()
        c['covarianceModel']['covariance']=[['0.09','0.01'],['0.01','0.04']]
        other=construct_joint_lots(c)
        self.assertEqual({k:v for k,v in out.items() if k!='configurationSha256'},
                         {k:v for k,v in other.items() if k!='configurationSha256'})

    def test_future_signal_and_risk_non_psd_and_profile_refusals(self):
        variants=[(lambda c:c['construction']['signals'][0].update(asOf='2040-01-03'),'LOOK_AHEAD'),
                  (lambda c:c['covarianceModel'].update(asOf='2040-01-03'),'LOOK_AHEAD'),
                  (lambda c:c['covarianceModel'].update(covariance=[['0.04','0.1'],['0.1','0.04']]),'COVARIANCE_NOT_PSD'),
                  (lambda c:c['covarianceModel'].update(covariance=[['0.04','0.1'],['0','0.04']]),'COVARIANCE_ASYMMETRIC'),
                  (lambda c:c['convexCostModel'].update(impactExponent='1.5'),'JOINT_QUADRATIC_PROFILE_REQUIRED'),
                  (lambda c:c['jointPolicy'].update(maxJointCandidates=True),'INVALID_INTEGER'),
                  (lambda c:c['jointPolicy'].update(maxTradeShares={'A':'-1','B':'1'}),'JOINT_LIQUIDITY_DOMAIN'),
                  (lambda c:c['jointPolicy']['maxTradeShares'].update(C='1'),'JOINT_LIQUIDITY_KEYS'),
                  (lambda c:c['jointPolicy'].update(maxOneWayTurnover='-1'),'NEGATIVE_DOMAIN'),
                  (lambda c:c['construction']['portfolio'].update(positions=c['construction']['portfolio']['positions']*2),'JOINT_ASSET_LIMIT'),
                  (lambda c:c['construction']['costModel'].update(proportionalRate='0.1'),'BASELINE_COST_MUST_BE_ZERO')]
        for change,code in variants:
            c=config();change(c)
            with self.subTest(code=code):
                with self.assertRaises(NumericalError) as error:construct_joint_lots(c)
                self.assertEqual(error.exception.code,code)

    def test_zero_alpha_is_not_missing_and_proof_immutability(self):
        c=config();before=deepcopy(c);result=construct_joint_lots(c)
        self.assertEqual(c,before);self.assertEqual(result,construct_joint_lots(c));json.dumps(result,allow_nan=False)
        for s in c['construction']['signals']:s['score']='0'
        self.assertEqual(construct_joint_lots(c)['computationStatus'],'computed')
        c['requestedAssurance']='proof_required'
        out=construct_joint_lots(c)
        self.assertEqual(out['computationStatus'],'blocked');self.assertEqual(out['code'],'UNSUPPORTED_CAPABILITY')


if __name__=='__main__':unittest.main()
