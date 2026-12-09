"""The GF-M58 attempt contract is a faithful projection of the retained #835 attempt, recomputing its recorded outcome."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

PLATFORM = Path(__file__).resolve().parents[2]
FOLDER = PLATFORM / 'evaluation/results/gfm58-frozen-pairs'
BUILDER = PLATFORM / 'evaluation/build_gfm58_attempt_contract.py'


def shared_rule(criterion, metric):
    """Python mirror of the shared criteria rule (packages/schemas/src/domain/evidence.ts `evaluate`)."""
    if metric is None or metric['value'] is None or metric['unit'] != criterion['unit']:
        return 'inconclusive'
    low, high = metric['interval'] or [metric['value'], metric['value']]
    t, op = criterion['threshold'], criterion['operator']
    if op == 'gte':
        return 'passed' if low >= t else 'failed' if high < t else 'inconclusive'
    if op == 'lte':
        return 'passed' if high <= t else 'failed' if low > t else 'inconclusive'
    if op == 'lt':
        return 'passed' if high < t else 'failed' if low > t else 'inconclusive'
    if op == 'gt':
        return 'passed' if low > t else 'failed' if high < t else 'inconclusive'
    return 'passed' if low == high == t else 'failed' if t < low or t > high else 'inconclusive'


class Gfm58AttemptContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.contract = json.loads((FOLDER / 'attempt-1.contract.json').read_bytes())
        cls.attempt_bytes = (FOLDER / 'attempt-1.json').read_bytes()
        cls.attempt = json.loads(cls.attempt_bytes)

    def test_contract_is_reproduced_from_the_unchanged_attempt_bytes(self):
        self.assertEqual(subprocess.run([sys.executable, str(BUILDER), '--check']).returncode, 0)
        self.assertEqual(self.contract['sourceReportSha256'], hashlib.sha256(self.attempt_bytes).hexdigest())
        self.assertEqual(self.contract['sourceProtocolSha256'], self.attempt['protocolSha256'])
        self.assertEqual(hashlib.sha256(self.attempt_bytes).hexdigest()[:8], 'af0be139')

    def test_shared_rule_recomputes_the_recorded_inconclusive_outcome(self):
        metrics = {m['id']: m for m in self.contract['metrics']}
        outcomes = {c['id']: shared_rule(c, metrics.get(c['metricId'])) for c in self.contract['criteria']}
        self.assertEqual(outcomes, {'net-return-versus-cash-above-zero': 'inconclusive', 'all-cases-retained': 'passed',
                                    'structural-break-stop': 'passed', 'delayed-fill-later': 'passed', 'borrow-recall-early-close': 'passed'})
        overall = 'failed' if 'failed' in outcomes.values() else 'inconclusive' if 'inconclusive' in outcomes.values() else 'passed'
        self.assertEqual((overall, self.contract['registeredStatus'], self.attempt['syntheticOutcome']), ('inconclusive',) * 3)

    def test_decisive_criterion_is_the_registered_strict_rule_on_the_attempts_own_interval(self):
        effect = next(c for c in self.contract['criteria'] if c['metricId'] == 'mean-net-return-versus-cash')
        metric = next(m for m in self.contract['metrics'] if m['id'] == 'mean-net-return-versus-cash')
        self.assertEqual((effect['operator'], effect['threshold']), ('gt', 0))
        self.assertEqual((metric['value'], metric['interval'], metric['denominator']),
                         (self.attempt['meanNetReturnVersusCash'], self.attempt['bootstrap95PercentileInterval'], 6))
        low, high = metric['interval']
        self.assertLess(low, 0)
        self.assertGreater(high, 0)
        # The strict rule at either end of the interval would decide; only the straddle is inconclusive.
        self.assertEqual(shared_rule(effect, {**metric, 'interval': [abs(low), high]}), 'passed')
        self.assertEqual(shared_rule(effect, {**metric, 'value': low, 'interval': [low, -abs(high)]}), 'failed')
        self.assertEqual(shared_rule(effect, {**metric, 'value': 0.0, 'interval': [0.0, high]}), 'inconclusive')

    def test_shapes_match_the_shared_criterion_and_metric_envelopes(self):
        for c in self.contract['criteria']:
            self.assertEqual(set(c), {'id', 'metricId', 'unit', 'operator', 'threshold', 'description'})
        for m in self.contract['metrics']:
            self.assertEqual(set(m), {'id', 'unit', 'value', 'interval', 'denominator'})
            self.assertTrue(m['denominator'] is None or m['denominator'] > 0)


if __name__ == '__main__':
    unittest.main()
