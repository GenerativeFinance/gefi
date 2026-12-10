"""Fixed synthetic schedule decisions; original study and numerical engines stay intact."""
import unittest
import json
from pathlib import Path
from infrastructure_lifecycle_reference import build


class LifecycleReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.cases = {x['id']: x for x in cls.report['cases']}

    def test_reference_handback_is_final_period_only(self):
        x = self.cases['reference']
        self.assertEqual([r['handbackCostMinor'] for r in x['output']['operatingTimeline']], ['0','0','10'])
        self.assertEqual([r['maintenanceCapexMinor'] for r in x['input']['project']['periods']], ['0','0','0'])
        self.assertEqual(len(x['output']['projectFinance']['periods']), 3)

    def test_major_maintenance_is_not_terminal_handback(self):
        x = self.cases['major-maintenance']
        self.assertEqual(x['input']['project']['periods'][1]['maintenanceCapexMinor'], '30')
        self.assertEqual([r['handbackCostMinor'] for r in x['output']['operatingTimeline']], ['0','0','10'])
        self.assertEqual(len(x['output']['projectFinance']['periods']), 3)

    def test_termination_keeps_later_source_but_not_later_cash(self):
        x = self.cases['early-termination']
        self.assertEqual(len(x['input']['project']['periods']), 3)
        self.assertEqual(len(x['output']['operatingTimeline']), 2)
        self.assertEqual(len(x['output']['projectFinance']['periods']), 2)
        self.assertEqual(x['input']['project']['periods'][2]['maintenanceCapexMinor'], '7')
        self.assertEqual(x['output']['operatingTimeline'][-1]['handbackCostMinor'], '10')
        self.assertEqual(x['output']['operatingTimeline'][-1]['terminationCompensationMinor'], '40')
        self.assertEqual(x['output']['operatingTimeline'][-1]['endExclusive'], '2028-01-01')

    def test_default_preserves_terminal_schedule_but_no_financial_observation(self):
        x = self.cases['default-before-handback']
        self.assertEqual(x['output']['computationStatus'], 'blocked_default_terms_required')
        self.assertEqual(len(x['output']['projectFinance']['periods']), 2)
        self.assertEqual(len(x['output']['operatingTimeline']), 3)
        self.assertEqual(x['output']['operatingTimeline'][-1]['handbackCostMinor'], '10')
        self.assertEqual(x['input']['project']['periods'][-1]['maintenanceCapexMinor'], '7')
        self.assertNotIn('2028-12-31', [r['date'] for r in x['output']['projectFinance']['projectCashFlows']])

    def test_zero_revenue_does_not_remove_end_obligation(self):
        x = self.cases['zero-final-use']
        self.assertEqual(x['output']['operatingTimeline'][-1]['operatingRevenueMinor'], '0')
        self.assertEqual(x['output']['operatingTimeline'][-1]['handbackCostMinor'], '10')
        self.assertEqual(len(x['output']['projectFinance']['periods']), 3)
        self.assertEqual(x['output']['computationStatus'], 'blocked_terminal_debt')

    def test_public_artifact_preserves_every_case_and_source_hash(self):
        path = Path(__file__).resolve().parents[2] / "apps/web/public/infrastructure-lifecycle-reference.json"
        public = json.loads(path.read_bytes())
        current = build()
        # Python runtime identity is retained in the artifact, not rewritten by a replay.
        self.assertTrue(public.pop("python"))
        current.pop("python")
        self.assertEqual(public, current)

    def test_deterministic_complete_source_bound_population(self):
        self.assertEqual(build(), self.report)
        self.assertEqual(len(self.cases), 5)
        for x in self.cases.values():
            self.assertEqual(x['output']['modelVersion'], 'infrastructure-1.0.0')
            self.assertEqual(x['output']['experimentStatus'], 'not_run')
            grid = [(p['startDate'], p['endExclusive']) for p in x['output']['operatingTimeline']]
            processed = [(p['startDate'], p['endExclusive']) for p in x['output']['projectFinance']['periods']]
            self.assertEqual(processed, grid[:len(processed)])
