import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENTS = ['GF-M17', 'GF-M18', 'GF-M77', 'GF-M78', 'GF-M79', 'GF-M80']
EXECUTIONS = {'GF-M17': 15, 'GF-M18': 15, 'GF-M77': 12, 'GF-M78': 9, 'GF-M79': 12, 'GF-M80': 8}


def run_broken(experiment, mutate):
    """Run the experiment with every computed producer output corrupted by ``mutate(output)``."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = model(data)
            if out.get('computationStatus') == 'computed':
                out = copy.deepcopy(out)
                mutate(out)
            return out
        self.function = wrong
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment(experiment)


def facts(out, payload='groundingPayload'):
    return out[payload]['facts']


class GroundingExperimentTests(unittest.TestCase):
    def test_every_grounding_experiment_passes_its_preregistered_criteria(self):
        for experiment in EXPERIMENTS:
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            self.assertEqual(report['status'], 'passed', (experiment, report['criterionOutcomes']))
            self.assertEqual(report['protocolSha256'], digest)
            self.assertEqual(report['proof'], 'not_run')
            self.assertEqual(report['population']['modelExecutions'], EXECUTIONS[experiment])
            for criterion in protocol['criteria']:
                measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                self.assertEqual(measured['unit'], criterion['unit'])
                self.assertGreater(measured['denominator'], 0, (experiment, criterion['id']))
            registered = {c['metricId'] for c in protocol['criteria']} | {d['metricId'] for d in protocol['descriptiveMetrics']}
            self.assertEqual({m['id'] for m in report['metrics']}, registered)

    def assertCatches(self, experiment, criterion, mutate):
        report = run_broken(experiment, mutate)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes'][criterion], 'failed', report['criterionOutcomes'])

    # GF-M77 ---------------------------------------------------------------------------------
    def test_m77_wrong_covenant_ratio_is_caught(self):
        def mutate(out):
            for row in out['covenants']:
                if 'ratio' in row:
                    row['ratio'] = {'numerator': str(int(row['ratio']['numerator']) + 1), 'denominator': row['ratio']['denominator']}
        self.assertCatches('GF-M77', 'covenant-recomputation-residual-max', mutate)

    def test_m77_forecast_relabelled_historical_is_caught(self):
        def mutate(out):
            for f in facts(out):
                if f['basis'] == 'forecast':
                    f['basis'] = 'historical'
        self.assertCatches('GF-M77', 'citation-resolution-violation-count', mutate)

    def test_m77_downgraded_critical_risks_are_caught(self):
        def mutate(out):
            for f in facts(out):
                f['severity'] = 'normal'
        self.assertCatches('GF-M77', 'omitted-critical-risk-count', mutate)

    # GF-M78 ---------------------------------------------------------------------------------
    def test_m78_wrong_tvpi_is_caught(self):
        def mutate(out):
            for f in facts(out):
                if f['metric'] == 'tvpi' and f['value'] is not None:
                    f['value'] = '9'
        self.assertCatches('GF-M78', 'fact-value-mismatch-count', mutate)

    def test_m78_stale_snapshot_citations_are_caught(self):
        def mutate(out):
            for f in facts(out):
                f['id'] = f['id'].replace(out['markSnapshotId'], 'marks-v1')
        self.assertCatches('GF-M78', 'citation-scope-violation-count', mutate)

    def test_m78_gross_net_label_swap_is_caught(self):
        def mutate(out):
            for f in facts(out):
                f['qualifiers'] = ['gross' if q == 'net' else q for q in f['qualifiers']]
        self.assertCatches('GF-M78', 'label-and-severity-violation-count', mutate)

    # GF-M79 ---------------------------------------------------------------------------------
    def test_m79_flipped_direction_is_caught(self):
        def mutate(out):
            for row in out['deltas']:
                row['direction'] = {'increase': 'decrease', 'decrease': 'increase'}.get(row['direction'], row['direction'])
        self.assertCatches('GF-M79', 'sign-unit-error-count', mutate)

    def test_m79_wrong_delta_is_caught(self):
        def mutate(out):
            row = out['deltas'][0]
            row['delta'] = {'numerator': str(int(row['delta']['numerator']) + 1), 'denominator': row['delta']['denominator']}
        self.assertCatches('GF-M79', 'exact-delta-residual-max', mutate)

    def test_m79_unflagged_sign_reversal_is_caught(self):
        def mutate(out):
            for f in facts(out, 'scenarioPayload'):
                f['severity'] = 'normal'
        self.assertCatches('GF-M79', 'critical-warning-omission-count', mutate)

    # GF-M80 ---------------------------------------------------------------------------------
    def test_m80_cited_draft_is_caught(self):
        def mutate(out):
            if out['ignoredDraftVersionIds']:
                out['currentVersionId'] = out['ignoredDraftVersionIds'][0]
        self.assertCatches('GF-M80', 'source-version-violation-count', mutate)

    def test_m80_rewritten_prior_filing_text_is_caught(self):
        def mutate(out):
            out['priorFilingPayload']['paragraphs'][0]['text'] += ' (approved)'
        self.assertCatches('GF-M80', 'untrusted-text-fidelity-violation-count', mutate)

    def test_m80_superseded_comparative_is_caught(self):
        def mutate(out):
            for f in facts(out, 'financialsPayload'):
                if f['id'] == 'comparative-net_income':
                    f['value'] = '400'
        self.assertCatches('GF-M80', 'numeric-agreement-mismatch-count', mutate)

    # GF-M17 ---------------------------------------------------------------------------------
    def test_m17_paraphrased_passage_is_caught(self):
        def mutate(out):
            for e in out['events']:
                if 'afterText' in e:
                    e['afterText'] = e['afterText'].rstrip('.')
        self.assertCatches('GF-M17', 'cited-passage-mismatch-count', mutate)

    def test_m17_reemitted_duplicates_are_caught(self):
        def mutate(out):
            out['suppressedDuplicateEventKeys'] = []
        self.assertCatches('GF-M17', 'duplicate-suppression-violation-count', mutate)

    def test_m17_confirmed_applicability_is_caught(self):
        def mutate(out):
            for t in out['reviewTasks']:
                t['applicability'] = 'confirmed'
        self.assertCatches('GF-M17', 'review-task-violation-count', mutate)

    # GF-M18 ---------------------------------------------------------------------------------
    def test_m18_immaterial_by_omission_is_caught(self):
        def mutate(out):
            for row in out['topics']:
                for ax in ('financial', 'impact'):
                    if row[ax]['status'] == 'insufficient_evidence':
                        row[ax]['material'] = False
        self.assertCatches('GF-M18', 'missing-evidence-violation-count', mutate)

    def test_m18_dropped_unit_errors_are_caught(self):
        def mutate(out):
            out['unitErrors'] = []
        self.assertCatches('GF-M18', 'unit-consistency-violation-count', mutate)

    def test_m18_wrong_kappa_is_caught(self):
        def mutate(out):
            for x in out['interReviewerAgreement']:
                x['cohenKappa'] = {'numerator': '1', 'denominator': '1'}
        self.assertCatches('GF-M18', 'aggregation-recomputation-mismatch-count', mutate)


if __name__ == '__main__':
    unittest.main()
