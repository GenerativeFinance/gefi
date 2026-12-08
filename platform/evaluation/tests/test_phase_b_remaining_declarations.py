"""Consumer acceptance for source-preserved GF-M59/60/61/65; not full experiments."""
from copy import deepcopy
from fractions import Fraction as F
import hashlib
import importlib
import importlib.util
import json
import math
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.cash import NumericalError
from s06_model_references import run_s06_model_reference
from s07_model_references import run_s07_model_reference
from fixed_income_declaration_reference import compare as fixed_income_reference

QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]
MODELS=[('GF-M59','convertible_arb','convertible-arb'),('GF-M60','fixed_income_arb','fixed-income-arb'),
        ('GF-M61','merger_arbitrage','merger-arbitrage'),('GF-M65','market_making','market-making')]


def rational(v):return F(int(v['exact']['numerator']),int(v['exact']['denominator']))

class PhaseBRemainingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models={}
        for experiment,module,study in MODELS:
            m=importlib.import_module('gefi_quant.'+module);version=m.VERSION
            d=json.loads((QUANT/'declarations'/f'{version}.json').read_bytes())
            e=json.loads((QUANT/'declarations'/f'{version}-example.json').read_bytes())
            cls.models[experiment]=(getattr(m,module),d,e,Draft202012Validator(d['inputSchema']),Draft202012Validator(d['outputSchema']))

    def test_all_four_worked_shapes_and_full_source_registry_evidence_closure(self):
        spec=importlib.util.spec_from_file_location('remaining_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        for experiment,(run,d,e,iv,ov) in self.models.items():
            with self.subTest(experiment=experiment):
                for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(d[key])
                iv.validate(e['input']);out=run(deepcopy(e['input']));ov.validate(out);ov.validate(e['output'])
                self.assertEqual(out,run(deepcopy(e['input']))) # exact same-engine determinism
                if experiment=='GF-M60':
                    fixed_income_reference(e['input'],out) # every float vs independent60-digit math
                    def shape(v):
                        if isinstance(v,dict):return {k:shape(x) for k,x in v.items()}
                        if isinstance(v,list):return [shape(x) for x in v]
                        return 'binary64-observed' if type(v) is float else v
                    self.assertEqual(shape(out),shape(e['output'])) # all discrete/identity/rational fields exact
                else:self.assertEqual(out,e['output'])
                p=d['producer']
                for pin in [p,*p['dependencies'],*d['evidence'].values()]:
                    self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
                self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
                self.assertEqual(next(m for m in registry if m['id']==d['modelDefinitionId'])['experimentId'],experiment)

    def test_closed_missing_null_boolean_unknown_fields_and_fabricated_capabilities(self):
        for experiment,(run,d,e,iv,ov) in self.models.items():
            for mutate in (lambda c:c.update(unknown=True),lambda c:c.pop('requestedAssurance'),lambda c:c.update(requestedAssurance=None)):
                c=deepcopy(e['input']);mutate(c)
                with self.subTest(experiment=experiment),self.assertRaises(ValidationError):iv.validate(c)
            for mutate in (lambda r:r.update(experimentStatus='passed'),lambda r:r.update(applicationBinding='proven'),lambda r:r.update(assurance='supported')):
                out=deepcopy(e['output']);mutate(out)
                with self.assertRaises(ValidationError):ov.validate(out)
        for experiment,path in [('GF-M59',('bond','face')),('GF-M60',('long','couponRate')),('GF-M61',('market','targetPrice')),('GF-M65',('initialCash',))]:
            run,d,e,iv,ov=self.models[experiment];c=deepcopy(e['input']);part=c
            for p in path[:-1]:part=part[p]
            part[path[-1]]=False
            with self.assertRaises(ValidationError):iv.validate(c)
            with self.assertRaises(NumericalError):run(c)

    def test_proof_refusal_and_immutability_on_every_kernel(self):
        for experiment,(run,d,e,iv,ov) in self.models.items():
            c=deepcopy(e['input']);before=deepcopy(c);out=run(c);self.assertEqual(c,before)
            self.assertEqual(out['experimentStatus'],'not_run');self.assertEqual(out['sourceIdentityStatus'],'caller_declared_not_registry_verified')
            c['requestedAssurance']='proof_required';out=run(c);ov.validate(out)
            self.assertEqual((out['computationStatus'],out['code']),('blocked','UNSUPPORTED_CAPABILITY'))

    def test_convertible_straight_bond_nulls_and_normalised_hedge_is_not_share_quantity(self):
        run,d,e,iv,ov=self.models['GF-M59'];c=deepcopy(e['input']);c['market']['marketPrice']=None
        r=run(c);ov.validate(r)
        reference=sum(5*math.exp(-.05*t) for t in range(1,6))+100*math.exp(-.25)
        self.assertAlmostEqual(r['value'],reference,places=10);self.assertIsNone(r['pricingResidual']);self.assertIsNone(r['hedgeRatioShares'])
        self.assertEqual(r['equityComponent'],0);self.assertEqual(r['checks']['treeDelta'],0)
        c['bond']['conversionRatio']='2';c['market']['spot']='5000';c['model']['steps']=20
        r=run(c);ov.validate(r)
        self.assertAlmostEqual(r['checks']['treeDelta'],2,places=8);self.assertAlmostEqual(r['hedgeRatioShares'],1,places=8)
        for sc in r['scenarios']:
            self.assertAlmostEqual(sc['stockHedgePnl'],-r['checks']['treeDelta']*(sc['stock']-5000),places=8)
        self.assertIn('normalised',d['units']['legacyHedgeRatioShares'])

    def test_fixed_income_interval_rates_initial_principal_and_rounding_reconciliation(self):
        run,d,e,iv,ov=self.models['GF-M60'];c=deepcopy(e['input'])
        b={'id':'bond','couponRate':'0.06','frequency':2,'maturity':'2031-05-15','dayCount':'30/360'}
        c['long']=b;c['short']=b|{'id':'short'};c['settlement']='2026-05-15';c['hedgeLotFace']='1000'
        c['entry'].update(longFace='1000000',longYield='0.06',shortYield='0.06',repoRate='0.04',reverseRepoRate='0.03',longHaircut='0.1',shortHaircut='0.2')
        c['costs']={'entryBpsOfPrice':'0','exitBpsOfPrice':'0'}
        def mark(date,repo,reverse):return {'date':date,'longYield':'0.06','shortYield':'0.06','repoRate':repo,'reverseRepoRate':reverse,'longHaircut':'0.5','shortHaircut':'0.4'}
        c['paths']=[{'id':'funding','marks':[mark('2026-06-14','0.1','0.02'),mark('2026-07-14','0.9','0.9')]}]
        iv.validate(c);r=run(c);ov.validate(r);p=r['paths'][0]
        self.assertAlmostEqual(r['legs']['long']['dirtyPrice'],100,places=10)
        self.assertAlmostEqual(r['legs']['short']['face'],1000000,places=6)
        self.assertAlmostEqual(r['initialMarginDemand'],300000,places=7)
        self.assertAlmostEqual(p['marks'][0]['financingToDate'],-500,places=7)
        self.assertAlmostEqual(p['decomposition']['repoFinancing'],float(-F(19000,3)),places=7)
        self.assertAlmostEqual(p['netOutcome'],sum(p['decomposition'].values()),places=7)
        self.assertGreater(p['peakMarginDemand'],r['initialMarginDemand'])
        c['paths'][0]['marks'][1]['date']='2026-06-14'
        with self.assertRaises(NumericalError):run(c)

    def test_merger_suspension_recovery_and_label_causality_shapes(self):
        run,d,e,iv,ov=self.models['GF-M61'];c=deepcopy(e['input']);c['market']['sourceId']=None
        r=run(c);ov.validate(r);self.assertEqual(r['signalStatus'],'suspended');self.assertIsNone(r['spread'])
        c['market']['sourceId']='restored-synthetic-source';r=run(c);ov.validate(r)
        self.assertEqual(rational(r['spread']['spreadPerShare']),2);self.assertEqual(rational(r['scenarios'][0]['breakevenCompletionLevel']),F(173,198))
        c['outcome']={'status':'withdrawn','labelDate':'2027-05-01','sourceId':'synthetic-outcome'}
        later=run(c);ov.validate(later);self.assertEqual(later['spread'],r['spread']);self.assertFalse(later['outcome']['usedInSignal'])
        c['outcome']['labelDate']='2027-02-28';r=run(c);ov.validate(r);self.assertEqual(r['signalStatus'],'suspended')
        self.assertIn('outcome_known_at_cutoff',r['suspensionReasons'])
        c['market']['quoteDate']='2027-03-02'
        with self.assertRaises(NumericalError):run(c)

    def test_market_making_partial_fill_cash_marked_inventory_and_long_identity(self):
        run,d,e,iv,ov=self.models['GF-M65'];c=deepcopy(e['input']);c['quoteSize']=4;c['inventoryLimit']=10
        c['variants'][0]['id']='v'*128
        iv.validate(c);r=run(c);ov.validate(r);v=r['variants'][0]
        self.assertEqual(v['finalInventory'],-1);self.assertEqual(rational(v['finalCash']),F(2023,20))
        self.assertEqual(rational(v['pnl']['total']),F(13,20));self.assertEqual(rational(v['cashConservationResidual']),0)
        self.assertEqual(v['inventoryConservationResidual'],0)
        self.assertEqual(rational(v['pnl']['total']),rational(v['pnl']['spreadCapture'])+rational(v['pnl']['inventory']))
        self.assertEqual(v['fills'][0]['quantity'],1)
        self.assertEqual(next(q for q in v['quotes'] if q['id']==v['fills'][0]['quoteId'])['unfilled'],3)
        self.assertEqual(r['executionStatus'],'simulated_no_orders_transmitted')
        c['feesBps']='0'
        with self.assertRaises(ValidationError):iv.validate(c)

    def test_negative_zero_missing_and_runtime_domain_refusals(self):
        cases=[('GF-M59',lambda c:c['market'].update(spot='0')),('GF-M59',lambda c:c['market'].update(volatility='-1')),
            ('GF-M60',lambda c:c['entry'].update(longFace='0')),('GF-M60',lambda c:c['entry'].update(longHaircut='1')),
            ('GF-M61',lambda c:c['market'].update(targetPrice='0')),('GF-M61',lambda c:c.update(discountFactorToClose='-1')),
            ('GF-M65',lambda c:c.update(tickSize='0')),('GF-M65',lambda c:c.update(initialInventory=3))]
        for experiment,mutate in cases:
            run,d,e,iv,ov=self.models[experiment];c=deepcopy(e['input']);mutate(c)
            with self.subTest(experiment=experiment),self.assertRaises(NumericalError):run(c)

    def test_existing_owner_admissions_execute_all_twenty_two_cases_sixty_six_checks(self):
        counts=[]
        for experiment,module,study in MODELS:
            r=run_s07_model_reference(study+'-2026-12-04') if experiment in ('GF-M59','GF-M60') else run_s06_model_reference(study)
            self.assertEqual((r['status'],r.get('experiment_status')),('passed','not_run'))
            counts.append((len(r['observations']),sum(len(o['checks']) for o in r['observations'])))
        self.assertEqual(counts,[(4,7),(4,13),(12,36),(2,10)])

    def test_decimal_oracle_checks_every_floating_output_and_rejects_perturbations(self):
        run,d,e,iv,ov=self.models['GF-M60'];out=run(deepcopy(e['input']))
        rows=fixed_income_reference(e['input'],out)
        self.assertGreater(len(rows),100)
        for row in rows:
            changed=deepcopy(out);part=changed;segments=row['path'].split('.')
            for key in segments[:-1]:part=part[int(key)] if isinstance(part,list) else part[key]
            part[segments[-1]]+=1 # one price/face/cash unit cannot pass any declared bound
            with self.assertRaises(ValueError):fixed_income_reference(e['input'],changed)

    def test_retained_worked_expectations_and_evidence_digests(self):
        root=QUANT/'tests/reference_studies/phase-b-declarations-2026-12-07'
        manifest=json.loads((root/'manifest.json').read_bytes())
        for name,digest in manifest['fileSha256'].items():
            if name.endswith('.log'):continue
            self.assertEqual(hashlib.sha256((root/name).read_bytes()).hexdigest(),digest)
        for path,digest in manifest['sourceAndHistoricalPins'].items():
            self.assertEqual(hashlib.sha256((PLATFORM/path).read_bytes()).hexdigest(),digest)
        records=json.loads((root/'worked-reference-observations.json').read_bytes())
        self.assertEqual((records['caseCount'],records['checkCount']),(4,24))
        count=0
        for case in records['cases']:
            run,d,e,iv,ov=self.models[case['experiment']];iv.validate(case['input'])
            out=run(case['input']);ov.validate(out)
            for check in case['checks']:
                actual=out
                for key in check['path'].split('.'):
                    actual=actual[int(key)] if isinstance(actual,list) else actual[key]
                if check['tolerance']:self.assertLessEqual(abs(actual-check['expected']),check['tolerance'])
                else:self.assertEqual(actual,check['expected'])
                count+=1
        self.assertEqual(count,24)

if __name__=='__main__':unittest.main()
