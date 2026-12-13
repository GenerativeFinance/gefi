"""Fixed hand cases and corruption controls for GF-M42 result review."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import gfm_experiments as gfm
from project_finance_result_readback import readback

ROOT = Path(__file__).resolve().parents[3]
# Named for its catalogue experiment so study discovery maps it to GF-M42. The inputs are a fixture, not a protocol.
PLAN = ROOT/'platform/evaluation/protocols/gfm42-project-finance-readback-v1.json'
INPUTS = ROOT/'platform/evaluation/fixtures/gfm42-project-finance-readback-v1-inputs.json'
ATTEMPT = ROOT/'platform/evaluation/results/gfm42-project-finance-readback/attempt-1.json'
# The retained attempt recorded the plan and inputs under the paths they had at its source revision.
RECORDED = {'platform/evaluation/protocols/project-finance-readback-v1.json': PLAN,
            'platform/evaluation/protocols/project-finance-readback-v1-inputs.json': INPUTS}
CASES = json.loads(INPUTS.read_bytes())['cases']


def executions():
    runner = gfm.Runner({'module': 'project_finance', 'entry': 'project_finance'})
    return {c['id']: runner(c['input']) for c in CASES}


def controls(outputs):
    items = []
    def add(name, mutate, key='reference-sculpted-two-year-loan'):
        out = deepcopy(outputs[key]); mutate(out); items.append((name, key, out))
    add('changed-cfads', lambda o: o['periods'][1].update(cfadsMinor='276'))
    add('unsourced-cash', lambda o: o['periods'][1].update(closingCashMinor='105'))
    add('erased-principal', lambda o: o['periods'][1]['debt']['facilities'][0].update(closingPrincipalMinor='0'))
    add('reserve-as-extra-asset', lambda o: o['periods'][2].update(closingReserveMinor='100'))
    add('erased-reserve-deficit', lambda o: o['periods'][1].update(reserveShortfallMinor='0'), 'rampup-breach-reserve-draw')
    add('wrong-unpaid-service', lambda o: o['periods'][-1]['debt'].update(unpaidMandatoryMinor='0'), 'construction-delay-default-block')
    add('erased-tail', lambda o: o.update(debtTailMinor='0'), 'construction-delay-default-block')
    add('wrong-date', lambda o: o['periods'][1].update(endExclusive='2029-01-01'))
    add('missing-period', lambda o: o['periods'].pop())
    add('undefined-coerced-zero', lambda o: o['periods'][1].update(dscr={'status':'finite','numerator':'0','denominator':'1'}), 'zero-service-no-debt')
    add('undefined-marked-compliant', lambda o: o['periods'][1].update(covenantStatus='compliant_with_declared_definitions'), 'zero-service-no-debt')
    add('wrong-currency', lambda o: o.update(currency='EUR'))
    add('wrong-model-version', lambda o: o.update(modelVersion='project-finance-2.0.0'))
    add('forged-complete-horizon', lambda o: o.update(computationStatus='computed'), 'construction-delay-default-block')
    return items


class ProjectFinanceReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.outputs = executions()
        cls.inputs = {c['id']: c['input'] for c in CASES}
        cls.reports = {k: readback(cls.inputs[k], v) for k,v in cls.outputs.items() if 'periods' in v}

    def test_frozen_inputs_sources_and_every_hand_expectation(self):
        plan = json.loads(PLAN.read_bytes())
        self.assertEqual(hashlib.sha256(INPUTS.read_bytes()).hexdigest(), plan['population']['sha256'])
        for name, expected in plan['sourcePins'].items():
            self.assertEqual(hashlib.sha256((ROOT/name).read_bytes()).hexdigest(), expected, name)
        for c in CASES:
            for check in c.get('checks', []):
                value = self.outputs[c['id']]
                for key in check['path'].split('.'):
                    value = value[int(key)] if isinstance(value, list) else value[key]
                self.assertEqual(value, check['expected'], (c['id'],check['path']))

    def test_retained_attempt_binds_the_relocated_plan_and_inputs_by_their_bytes(self):
        attempt = json.loads(ATTEMPT.read_bytes())
        for recorded, current in RECORDED.items():
            self.assertEqual(attempt['artifacts'][recorded], hashlib.sha256(current.read_bytes()).hexdigest(), recorded)
        plan = json.loads(PLAN.read_bytes())
        self.assertEqual(attempt['artifacts'][plan['population']['path']], plan['population']['sha256'])
        self.assertEqual(attempt['sourcePins'], plan['sourcePins'])

    def test_all_accepted_paths_and_original_policy_rejections(self):
        self.assertEqual(len(self.reports), 14)
        self.assertEqual(len(self.outputs)-len(self.reports), 2)
        for key, report in self.reports.items():
            self.assertEqual(report['validationStatus'], 'passed', (key,report['failedChecks']))
        self.assertEqual(self.outputs['unknown-reserve-policy']['errorCode'], 'UNRESOLVED_PROJECT_COVENANT_POLICY')
        self.assertEqual(self.outputs['broken-period-grid']['errorCode'], 'PROJECT_PERIOD_GRID')

    def test_sculpted_principal_cfads_and_cash_are_dated_and_reconciled(self):
        r = self.reports['reference-sculpted-two-year-loan']
        self.assertEqual([(p['cfadsMinor'],p['interestPaidMinor'],p['principalPaidMinor'],p['closingPrincipalMinor']) for p in r['trace']],
                         [('0','60','0','600'),('275','60','160','440'),('605','44','440','0')])
        self.assertEqual([p['sponsorDistributionMinor'] for p in r['trace']], ['0','55','121'])
        self.assertEqual([p['closingCashMinor'] for p in r['trace']], ['50','50','50'])
        self.assertEqual(r['horizon']['remainingPrincipalAtHorizonMinor'], '0')

    def test_exhausted_reserve_is_not_unpaid_service_or_an_extra_asset(self):
        row = self.reports['rampup-breach-reserve-draw']['trace'][1]
        self.assertEqual((row['openingCashMinor'],row['cfadsMinor'],row['principalPaidMinor'],row['closingCashMinor']), ('10','30','40','0'))
        self.assertEqual((row['unpaidServiceMinor'],row['reserveDeficitMinor'],row['fundingShortfallMinor']), ('0','10','10'))
        self.assertEqual(row['reserveNetChangeMinor'], '-10')
        refill = self.reports['rampup-breach-reserve-draw']['trace'][2]
        self.assertEqual((refill['reserveNetChangeMinor'],refill['sponsorDistributionMinor']), ('10','10'))

    def test_default_stop_does_not_invent_horizon_repayment_or_recovery(self):
        r = self.reports['construction-delay-default-block'];row=r['trace'][-1]
        self.assertEqual((row['unpaidServiceMinor'],row['reserveDeficitMinor'],row['fundingShortfallMinor']), ('30','10','40'))
        self.assertFalse(r['horizon']['reached'])
        self.assertEqual(r['horizon']['unexecutedPeriods'], 1)
        self.assertEqual(r['horizon']['remainingPrincipalAtObservedEndMinor'], '70')
        self.assertIsNone(r['horizon']['remainingPrincipalAtHorizonMinor'])

    def test_undefined_coverage_never_becomes_zero_or_a_passing_ratio(self):
        for r in self.reports.values():
            for p in r['trace']:
                for value in p['coverage'].values():
                    if value['sourceStatus'] != 'finite':
                        self.assertIsNone(value['value'])
                        self.assertNotEqual(value['assessment'], 'meets_declared_minimum')
        row=self.reports['zero-service-no-debt']['trace'][1]
        self.assertEqual(row['coverageAssessment'], 'not_applicable_no_debt')

    def test_drawn_zero_service_exposes_legacy_policy_without_green_readback(self):
        r=self.reports['zero-service-with-drawn-principal'];row=r['trace'][1]
        self.assertEqual(row['kernelCovenantStatus'], 'compliant_with_declared_definitions')
        self.assertEqual(row['coverage']['dscr']['assessment'], 'unavailable')
        self.assertIsNone(row['coverage']['dscr']['value'])
        self.assertEqual(row['coverageAssessment'], 'unavailable')
        self.assertEqual(r['reviewReadiness'], 'blocked_policy_review')
        self.assertEqual(r['policyWarnings'][0]['code'], 'legacy_undefined_coverage_compliance')

    def test_fourteen_corruptions_fail_without_publishable_trace(self):
        items=controls(self.outputs);self.assertEqual(len(items),14)
        for name,key,out in items:
            with self.subTest(control=name):
                r=readback(self.inputs[key],out)
                self.assertEqual(r['validationStatus'],'failed')
                self.assertEqual(r['trace'],[])
                self.assertIsNone(r['horizon'])

    def test_malformed_results_fail_closed(self):
        c=self.inputs['reference-sculpted-two-year-loan']
        for out in (None,[],{}, {'periods':[]}, {'x':float('nan')}, {'payload':'x'*8_388_609}):
            self.assertEqual(readback(c,out)['validationStatus'],'failed')

    def test_no_producer_execution_or_mutation(self):
        c=deepcopy(self.inputs['reference-sculpted-two-year-loan']);out=deepcopy(self.outputs['reference-sculpted-two-year-loan'])
        before=deepcopy((c,out))
        with patch('gefi_quant.project_finance.project_finance',side_effect=AssertionError('no repricing')):
            self.assertEqual(readback(c,out)['validationStatus'],'passed')
        self.assertEqual((c,out),before)


if __name__ == '__main__':
    unittest.main()
