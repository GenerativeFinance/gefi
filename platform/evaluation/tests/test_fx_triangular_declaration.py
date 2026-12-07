"""Existing FX arithmetic consumer contract; no model/source or historical outcome change."""
import copy
from fractions import Fraction as F
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError

from frozen_owner_study import OWNER_TESTS
from gefi_quant.fx_triangular import VERSION,fx_triangular
from gefi_quant.cash import NumericalError
from s06_model_references import run_s06_model_reference

PLATFORM=Path(__file__).resolve().parents[2];QUANT=OWNER_TESTS.parent


def exact(number):
    r=number['exact'];return F(int(r['numerator']),int(r['denominator']))


class FxTriangularDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_closed_worked_input_output_and_exact_currency_reconciliation(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=copy.deepcopy(self.example['input']);self.iv.validate(c)
        out=fx_triangular(c);self.ov.validate(out);self.assertEqual(out,self.example['output']);self.assertEqual(out['input'],c)
        forward=out['cycles'][0]
        self.assertEqual(forward['path'],['USD','EUR','GBP','USD'])
        self.assertEqual((exact(forward['executedStartNotional']),exact(forward['finalAmount']),exact(forward['netPnLStartCurrency'])),(600,608,8))
        self.assertEqual(exact(forward['netBps']),F(400,3))
        self.assertEqual(out['experimentStatus'],'not_run');self.assertEqual(out['executionStatus'],'simulated_only')

    def test_stale_arithmetic_is_counterfactual_and_latency_alternatives_are_absolute(self):
        c=copy.deepcopy(self.example['input']);c['latencyMs']=450
        out=fx_triangular(c);self.ov.validate(out)
        self.assertEqual(out['opportunityCount'],0);self.assertEqual(out['staleRejectionCount'],2)
        self.assertEqual(out['cycles'][0]['status'],'rejected_stale_quote')
        self.assertEqual(exact(out['cycles'][0]['netPnLStartCurrency']),8) # diagnostic arithmetic, never an actual fill
        self.assertEqual([s['eligible'] for s in out['cycles'][0]['latencySensitivity']],[True,False])
        c['latencyMs']=400 # asOf1100+400-1000 equals500 max age: boundary stays fresh
        self.assertEqual(fx_triangular(c)['cycles'][0]['status'],'opportunity')

    def test_ask_size_is_base_before_output_fee_and_zero_size_is_not_an_opportunity(self):
        c=copy.deepcopy(self.example['input']);c['startAmount']='2000'
        c['quotes'][0].update(askSize='500',feeBps='50');c['quotes'][2]['bidSize']='10000'
        out=fx_triangular(c);self.ov.validate(out);row=out['cycles'][0]
        self.assertEqual(exact(row['executedStartNotional']),600)
        self.assertEqual(exact(row['legs'][0]['outputAmount']),F(995,2)) # bought500 EUR then fee.5%=2.5 EUR
        c['quotes'][0]['askSize']='0';out=fx_triangular(c);self.ov.validate(out)
        self.assertEqual(exact(out['cycles'][0]['executedStartNotional']),0)
        self.assertEqual(out['cycles'][0]['status'],'no_opportunity')

    def test_partial_inventory_is_retained_and_never_invented_total_pnl(self):
        c=copy.deepcopy(self.example['input']);out=fx_triangular(c);partial=out['cycles'][0]['partialFills'][0]
        self.assertEqual((exact(partial['finalStartCurrencyAmount']),exact(partial['residualInventory']['EUR'])),(304,250))
        self.assertEqual(exact(partial['startCurrencyPnLExcludingResidual']),-296)
        self.assertEqual(partial['residualValuation'],'not_marked_requires_separate_quote')
        c['partialFillScenarios']=[{'id':'no-first-fill','legFillFractions':['0','1','1']}]
        out=fx_triangular(c);self.ov.validate(out);partial=out['cycles'][0]['partialFills'][0]
        self.assertEqual(exact(partial['residualInventory']['USD']),600)
        self.assertEqual(exact(partial['startCurrencyPnLExcludingResidual']),-600) # cash-only diagnostic excludes that600 USD
        self.assertNotIn('totalPnl',partial)

    def test_negative_threshold_eligibility_does_not_mean_positive_arbitrage_profit(self):
        c=copy.deepcopy(self.example['input']);c['minNetBps']='-10'
        c['quotes'][2].update(bid='0.75',ask='0.75')
        for q in c['quotes']:q['feeBps']='1'
        out=fx_triangular(c);self.ov.validate(out)
        self.assertEqual(out['opportunityCount'],2)
        for cycle in out['cycles']:
            self.assertLess(exact(cycle['netBps']),0)
            self.assertLess(exact(cycle['netPnLStartCurrency']),0)
            self.assertGreater(exact(cycle['netBps']),-10) # caller threshold eligibility, not a profit claim

    def test_closed_fields_missing_null_bool_and_fabricated_execution_rejected(self):
        for mutate in (lambda c:c['quotes'][0].pop('sourceId'),lambda c:c['quotes'][0].update(bid=None),
            lambda c:c.update(latencyMs=True),lambda c:c['partialFillScenarios'][0].update(extra=1)):
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for mutate in (lambda r:r.update(executionStatus='live'),lambda r:r.update(experimentStatus='passed'),
            lambda r:r['cycles'][0].update(actualFillId='invented'),lambda r:r['cycles'][0]['partialFills'][0].update(totalPnl=8),
            lambda r:r['cycles'][0]['finalAmount']['exact'].update(denominator='0')):
            r=copy.deepcopy(self.example['output']);mutate(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)

    def test_runtime_value_rules_proof_and_input_immutability(self):
        for mutate in (lambda c:c.update(startAmount='0'),lambda c:c['quotes'][0].update(bid='-1'),
            lambda c:c['quotes'][0].update(feeBps='10000'),lambda c:c['quotes'][0].update(timestampMs=2000),
            lambda c:c['quotes'][0].update(bid='2'),lambda c:c['partialFillScenarios'][0].update(legFillFractions=['1','2','1'])):
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(NumericalError):fx_triangular(c)
        c=copy.deepcopy(self.example['input']);before=copy.deepcopy(c);fx_triangular(c);self.assertEqual(c,before)
        c['requestedAssurance']='proof_required';out=fx_triangular(c);self.ov.validate(out)
        self.assertEqual(out['code'],'UNSUPPORTED_CAPABILITY')

    def test_extreme_python_clock_domain_remains_explicit_for_js_adoption(self):
        c=copy.deepcopy(self.example['input']);c.update(asOfTimestampMs=2**53,latencyMs=60000)
        for q in c['quotes']:q['timestampMs']=0
        out=fx_triangular(c);self.ov.validate(out)
        self.assertEqual(out['cycles'][0]['maxQuoteAgeMs'],2**53+60000)
        self.assertGreater(out['cycles'][0]['maxQuoteAgeMs'],2**53-1)
        self.assertEqual(out['opportunityCount'],0) # a declaration is not a JS safe-integer adapter

    def test_full_source_closure_registry_and_retained_independent_evidence_pins(self):
        p=self.d['producer']
        for pin in [p,*p['dependencies'],*self.d['evidence'].values()]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('fx_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M62')

    def test_existing_financial_owner_admission_executes_its_full_seven_case_population(self):
        report=run_s06_model_reference('fx-triangular')
        self.assertEqual(report['status'],'passed');self.assertEqual(report['experiment_status'],'not_run')
        self.assertEqual(len(report['observations']),7)
        self.assertEqual(sum(len(r['checks']) for r in report['observations']),25)


if __name__=='__main__':unittest.main()
