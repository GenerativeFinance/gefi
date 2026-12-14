"""Development-only mechanics fixtures; never generate the registered final seed."""
from copy import deepcopy
from datetime import date
from fractions import Fraction as F
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from gfm75_cost_mechanics import audit, bootstrap, cost, jsonable, oracles, plants, run, simulate
from synthetic_strategy_books import generate, request_at

PLATFORM=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(PLATFORM/'services/quant-engine'))
from gefi_quant.strategy_nonlinear_costs import construct_with_convex_costs


def protocol():
    return json.loads((PLATFORM/'evaluation/protocols/gfm75-cost-mechanics-v1.json').read_bytes())


def fixture():
    p=protocol()
    p['partitions']['development']={'seed':999,'books':1,'prefix':'UNIT'}
    return p


def request():
    p=protocol()['population']
    return {'construction':{
        'decisionDate':'2030-01-02','signalPolicy':{'horizonDays':20,'maxSignalAgeDays':5},
        'signals':[{'assetId':a,'score':score,'asOf':'2030-01-01','horizonDays':20} for a,score in [('A','0.5'),('B','-0.5')]],
        'portfolio':{'currency':'USD','navMinor':'10000','positions':[
            {'assetId':a,'priceMinor':'100','lotSize':1,'currentShares':'0'} for a in ('A','B')]},
        'riskModel':{'modelId':'unit-risk','version':'v1','annualisedVol':{'A':'0.2','B':'0.2'}},
        'targetGross':'1','constraints':{'lower':{'A':'-0.8','B':'-0.8'},'upper':{'A':'0.8','B':'0.8'},
                                        'maxGross':'1','minNet':'-1','maxNet':'1'},
        'costModel':{'modelId':'unit-linear','version':'v1','proportionalRate':'0','impactCoefficient':'0',
                      'advShares':{'A':'100','B':'100'}},
        'objective':{'alphaScale':'0.1','riskAversion':'1'},'requestedAssurance':'none'},
        'convexCostModel':{'modelId':'unit-convex','version':'v1','tiers':[{'upToParticipation':None,'marginalRate':'0'}],
                           'impactCoefficient':'0','impactExponent':'2'},'requestedAssurance':'none'}


class StrategyMechanics(unittest.TestCase):
    def test_independent_tier_integration_and_quadratic_cost(self):
        p=protocol()['population']
        model={'tiers':p['tiers'],'impactExponent':'2','impactCoefficient':'0.02'}
        #40shares:10*.001*100 +20*.01*100 +10*.04*100 +.02*100*40^2/100 =93.
        self.assertEqual(cost(40,F(100),F(100),model),93)
        self.assertEqual(cost(-40,F(100),F(100),model),93)
        self.assertEqual(cost(0,F(100),F(100),model),0)

    def test_independent_joint_and_restricted_grid_known_solution(self):
        c=request();o=oracles(c,{'A':50,'B':-50})
        self.assertEqual(o['restrictedShares'],{'A':50,'B':-50})
        self.assertEqual(o['jointShares'],{'A':50,'B':-50})
        self.assertEqual(o['jointObjective'],F('0.03'))  #.05 alpha - .02 diagonal penalty.
        observed=construct_with_convex_costs(c)
        self.assertEqual(audit(c,observed),0)

    def test_audit_detects_changed_objective_charge_cash_and_turnover(self):
        c=request();out=construct_with_convex_costs(c)
        for change in (
            lambda x:x['costAware']['objective'].update(expectedAlpha={'numerator':'1','denominator':'1'}),
            lambda x:x['costAware'].update(residualCashMinor={'numerator':'1','denominator':'1'}),
            lambda x:x['costAware'].update(oneWayTurnover={'numerator':'0','denominator':'1'}),
            lambda x:x['costChargeLedger'][-1].update(stagesCharging=['search','costs']),
        ):
            bad=deepcopy(out);change(bad)
            self.assertGreater(audit(c,bad),0)
        c['construction']['signals']=[]
        unavailable=construct_with_convex_costs(c)
        self.assertEqual(audit(c,unavailable),0)
        unavailable['costChargeLedger'][0]['chargedMinor']={'numerator':'1','denominator':'1'}
        self.assertGreater(audit(c,unavailable),0)

    def test_release_time_and_future_outcomes_do_not_enter_request(self):
        book=generate(fixture(),'development')[0];cutoff=date.fromisoformat(book['decisionDate'])
        before=request_at(book,cutoff);altered=deepcopy(book)
        for row in altered['signalVintages']:
            if date.fromisoformat(row['publishedOn'])>cutoff:
                row['score']='1000000'
        altered['outcomes']=[]
        self.assertEqual(request_at(altered,cutoff),before)
        self.assertTrue(all(date.fromisoformat(s['asOf'])<=cutoff for s in before['construction']['signals']))
        #Once published, a revision actually changes the selected signal; it was not permanently discarded.
        later=request_at(altered,date.fromisoformat(altered['signalVintages'][1]['publishedOn']))
        self.assertEqual(later['construction']['signals'][0]['score'],'1000000')

    def test_keyed_generation_is_repeatable_and_future_windows_do_not_overlap(self):
        p=fixture();p['partitions']['development']['books']=3
        first=generate(p,'development');self.assertEqual(first,generate(p,'development'))
        times=set()
        for book in first:
            dates={r['date'] for r in book['outcomes']}
            self.assertFalse(times&dates);times|=dates
            self.assertTrue(all(date.fromisoformat(d)>date.fromisoformat(book['decisionDate']) for d in dates))
        json.dumps(jsonable(first),allow_nan=False)

    def test_simulated_fixed_shares_compounding_and_once_only_cost(self):
        c=request();book={'executionAdvShares':{'A':F(100),'B':F(100)},'outcomes':[
            {'date':'2030-01-03','returns':{'A':F('0.1'),'B':F(0)}},
            {'date':'2030-01-04','returns':{'A':F('-0.1'),'B':F(0)}}]}
        out=simulate(c,book,{'A':10,'B':0})
        self.assertEqual(out['grossReturn'],F('-0.001')) #100*(1.1)*(.9)=99,10shares lose10/10000.
        self.assertEqual(out['dailyPnlReturns'],[F('0.01'),F('-0.011')])
        self.assertEqual(out['simulatedHorizonVariance'],F('0.000441'))
        self.assertEqual(out['netReturn'],out['grossReturn'])

    def test_registered_plants_have_declared_count_and_detected_states(self):
        c=request()
        c['convexCostModel']['tiers']=deepcopy(protocol()['population']['tiers'])
        cases=plants(c,date(2030,1,2))
        self.assertEqual([name for name,_,_ in cases],protocol()['plantsPerBook'])
        for name,plant,expected in cases:
            from gefi_quant.cash import NumericalError
            try:
                observed=construct_with_convex_costs(plant)
                actual=observed.get('code',observed['computationStatus'])
            except NumericalError as error:
                actual=error.code
            self.assertEqual(actual,expected,name)

    def test_one_development_fixture_retains_every_outcome_without_final_seed(self):
        p=fixture()
        with patch('gfm75_cost_mechanics.generate',wraps=generate) as generator:
            result=run(p,'development')
        self.assertEqual(generator.call_args.args[1],'development')
        self.assertEqual(generator.call_args.args[0]['partitions']['development']['seed'],999)
        self.assertEqual(result['population']['books'],1)
        self.assertEqual(result['population']['plants'],6)
        self.assertEqual(result['population']['modelExecutions'],9)
        self.assertEqual(result['status'],'passed')
        self.assertEqual(result['sharedAdmission'],'pending_existing_owner_contract')
        self.assertIsNone(result['descriptive']['predictiveIntervalCoverage'])
        self.assertIsNone(result['descriptive']['pairedBookBootstrap']['interval'])
        self.assertEqual(len(result['observations']),1)

    def test_uncertainty_is_paired_descriptive_and_missing_below_minimum(self):
        p=protocol()['uncertainty']
        self.assertIsNone(bootstrap([F(1)],p)['interval'])
        result=bootstrap([F(1)]*10,p)
        self.assertEqual(result['interval'],{'lower':1.0,'upper':1.0,'level':0.95})
        self.assertTrue(result['descriptiveOnly'])


if __name__=='__main__':
    unittest.main()
