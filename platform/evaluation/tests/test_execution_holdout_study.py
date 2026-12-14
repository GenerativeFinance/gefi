"""Toy/development checks only before final registration; no final-policy tuning."""
import copy
from fractions import Fraction as F
import random
import unittest

import execution_holdout_study as study
from gefi_quant.execution_stress import evaluate_execution_stress
from harness import ProtocolLedger


def toy():
    def sc(sid,end):return {'id':sid,'buckets':[{'bucket':0,'marketVolume':100,'midPriceMinor':'1000'},
        {'bucket':1,'marketVolume':100,'midPriceMinor':str(end)}],'temporaryImpact':'0','permanentImpact':'0','impactFamily':'linear'}
    return {'order':{'side':'buy','quantity':100,'arrivalPriceMinor':'1000','currency':'USD','minorDigits':2},
        'forecastVolumes':[100,100],'participationCap':'1','markets':[sc('toy',1200)],
        'cases':[{'id':'toy-base','market':'toy','kind':'base'},
                 {'id':'toy-gap','market':'toy','kind':'missing_liquidity','missingBuckets':[1]}],
        'policies':[],'learnedPolicy':{'trainScenarios':[sc('toy-train',1100)],
            'learning':{'seed':7,'episodes':30,'learningRate':'1','epsilon':'1','remainingBins':4,'actionGrid':['0','0.5','1'],'curveChunk':10}},
        'completionPenaltyBps':'100','tailQuantile':'0.5','requestedAssurance':'none'}


class ExecutionHoldoutStudyTests(unittest.TestCase):
    def test_independent_exact_cash_opportunity_penalty_and_tail_references(self):
        c=toy();out=evaluate_execution_stress(c);r=study.measure(c,out)
        for key in ('population-mismatch-count','ledger-mismatch-count','tail-mismatch-count','executed-constraint-violation-count','training-leakage-count'):
            self.assertEqual(r['values'][key],0)
        self.assertEqual(r['values']['feasible-completion-rate'],1.)
        market=study.derived_cases(c)[0]
        ref=study.independent_run(c,market,[50,50])
        self.assertEqual(study.fraction(ref['totalShortfallMinor']),10000)
        self.assertEqual(study.fraction(ref['totalShortfallBps']),1000)
        gap=study.derived_cases(c)[1]
        ref=study.independent_run(c,gap,[0,0])
        self.assertEqual(study.fraction(ref['totalShortfallBps']),2000)
        self.assertEqual(study.fraction(ref['penalisedShortfallBps']),2100)
        # Independent ES arithmetic: alpha.5, losses0,10,20 => VaR10; ES10+10/1.5.
        t=study.tail([F(0),F(10),F(20)],F(1,2))
        self.assertEqual(study.fraction(t['conditionalValueAtRiskBps']),F(50,3))

    def test_measurement_detects_corrupted_cash_quantity_tail_training_and_population(self):
        c=toy();base=evaluate_execution_stress(c)
        mutations=[('ledger-mismatch-count',lambda o:o['policies']['learned']['runs'][0].update(filledShares=99)),
            ('ledger-mismatch-count',lambda o:o['policies']['learned']['runs'][0]['penalisedShortfallBps'].update(numerator='1')),
            ('executed-constraint-violation-count',lambda o:o['policies']['learned']['runs'][0]['executedSchedule'].__setitem__(0,101)),
            ('tail-mismatch-count',lambda o:o['policies']['learned']['summary']['tail']['penalisedShortfallBps']['valueAtRiskBps'].update(numerator='1')),
            ('training-leakage-count',lambda o:o['learnedPolicyProvenance']['scenarioAccess']['training'].update({'toy-base':1})),
            ('population-mismatch-count',lambda o:o['scenarios'].reverse())]
        for key,mutate in mutations:
            o=copy.deepcopy(base);mutate(o)
            self.assertGreater(study.measure(c,o)['values'][key],0,key)
        o=copy.deepcopy(base);o['policies']['learned']['runs'].pop()
        with self.assertRaisesRegex(ValueError,'population'):study.measure(c,o)

    def test_untrained_development_generator_is_deterministic_bounded_and_rng_isolated(self):
        state=random.getstate();a=study.generate_inputs(185999);b=study.generate_inputs(185999)
        self.assertEqual(a,b);self.assertEqual(random.getstate(),state)
        self.assertEqual(len(a['cases']),20);self.assertEqual(len(a['markets']),4)
        self.assertEqual(len({c['id'] for c in a['cases']}),20)
        self.assertEqual({m['impactFamily'] for m in a['markets']},{'linear','square_root'})
        derived=study.derived_cases(a);self.assertEqual(a,b)
        feasible=[m['id'] for m in derived if sum((x['marketVolume'] or 0)//10 for x in m['buckets'])>=400]
        self.assertEqual(len(feasible),12)
        unavailable=[m['id'] for m in derived if all(x['marketVolume'] is None for x in m['buckets'])]
        self.assertEqual(len(unavailable),4)

    def test_shared_ledger_requires_preregistered_attempts_and_keeps_all_uses(self):
        inputs=study.generate_inputs(185999);spec={'id':'toy-protocol','version':'v1','learningSeeds':[7301,7302]}
        p=study.shared_protocol(spec,inputs);manifest=study.population_manifest(p,inputs)
        self.assertEqual((len(manifest['splits']['train']),len(manifest['splits']['test'])),(4,20))
        ledger=ProtocolLedger();ledger.register(p,attempts=['toy-1','toy-2'])
        with self.assertRaisesRegex(ValueError,'not declared'):ledger.use_holdout(p,'best-seed-after-peeking')
        ledger.use_holdout(p,'toy-1')
        with self.assertRaisesRegex(ValueError,'already evaluated'):ledger.use_holdout(p,'toy-1')
        with self.assertRaisesRegex(ValueError,'tuning'):ledger.use_holdout(p,'toy-2',purpose='tuning')
        ledger.use_holdout(p,'toy-2')
        self.assertEqual(ledger.holdout_uses[(p.id,p.version)],['toy-1','toy-2'])

    def test_decision_preserves_negative_outcome_and_units_are_not_win_probabilities(self):
        p={'criteria':[{'id':'cost','metricId':'cost','operator':'lte','threshold':0},
                       {'id':'complete','metricId':'complete','operator':'gte','threshold':.95}]}
        self.assertEqual(study.decision(p,{'cost':1,'complete':1})['status'],'failed')
        self.assertEqual(study.decision(p,{'cost':-1,'complete':.5})['status'],'failed')
        self.assertEqual(study.decision(p,{'cost':0,'complete':1})['status'],'passed')


if __name__=='__main__':unittest.main()
