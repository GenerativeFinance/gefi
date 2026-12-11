"""Read-only strict adapter tests, old evidence remains an immutable history."""
from contextlib import ExitStack
from copy import deepcopy
import json
import unittest
from unittest.mock import patch
import credit_mortgage_strict_projection as strict

class StrictRetainedProjectionTests(unittest.TestCase):
    def test_readback_preserves_attempts_failures_populations_and_unmeasured_phases(self):
        with ExitStack() as stack:
            for module,entry in [(strict.legacy.credit,'run'),(strict.legacy.mortgage,'run'),
                (strict.legacy.credit.credit_oracle,'fit_scorecard'),(strict.legacy.credit.credit_oracle,'score_borrower'),
                (strict.legacy.mortgage.mortgage_hazard,'fit_hazards'),(strict.legacy.mortgage.mortgage_hazard,'project_mortgage')]:
                stack.enter_context(patch.object(module,entry,side_effect=AssertionError('no fit/predict/final execution')))
            result=strict.build_readback()
        self.assertEqual(result,json.loads((strict.HERE/'results/credit-mortgage-strict-2026-12-07/readback.json').read_bytes()))
        self.assertEqual([s['attempts'][-1]['registeredStatus'] for s in result['studies']],['inconclusive','failed'])
        for s in result['studies']:
            self.assertEqual(len(s['attempts']),2)
            for a in s['attempts']:self.assertIsNone(a['recordedExecutionStartedAt'])
            self.assertEqual(s['attempts'][0]['expectedSharedStatus'],'inconclusive')
            self.assertTrue(s['attempts'][0]['projection']['unmeasuredMetricIds'])
            self.assertEqual(s['attempts'][-1]['projection']['unmeasuredMetricIds'],[])
            self.assertTrue(s['population']['populations'])

    def test_exact_zero_boundaries_use_existing_strict_operators(self):
        cases=strict.boundary_cases();self.assertEqual(len(cases),17)
        self.assertEqual(cases[1]['expectedSharedStatus'],'inconclusive')
        self.assertEqual(cases[1]['projection']['criteria'][0]['operator'],'lt')
        self.assertEqual(cases[9]['projection']['criteria'][0]['operator'],'gt')
        missing=cases[-1]['projection'];self.assertIsNone(missing['metrics'][0]['value'])
        self.assertEqual(missing['unavailableProjectionMetrics'][0]['sourceValue'],-1)

    def test_metric_values_units_intervals_and_protocols_are_not_mutated(self):
        module=strict.legacy.credit;p=json.loads(module.PROTOCOL.read_bytes());r=json.loads((module.RESULTS/'final-attempt-1.json').read_bytes());before=deepcopy((p,r))
        projection=strict.project(p,r);self.assertEqual((p,r),before)
        for m in projection['metrics']:
            source=r['metrics'][m['id']];self.assertEqual((m['value'],m['unit']),(source['value'],source['unit']))
        self.assertEqual(len(projection['criteria']),len(p['criteria'])+2)

    def test_unsupported_point_interval_or_nonzero_strict_policy_refuses(self):
        p={'criteria':[{'id':'c','metricId':'m','operator':'eq','threshold':0}]};r={'metrics':{'m':{'value':0,'unit':'count','interval':{'lower':-1,'upper':1}}}}
        with self.assertRaisesRegex(ValueError,'point metric'):strict.project(p,r)
        p['criteria'][0].update(operator='interval_below_zero',threshold=1)
        with self.assertRaisesRegex(ValueError,'zero comparator'):strict.project(p,r)
        p['criteria'][0].update(operator='unknown')
        with self.assertRaisesRegex(ValueError,'unsupported'):strict.project(p,r)

if __name__=='__main__':unittest.main()
