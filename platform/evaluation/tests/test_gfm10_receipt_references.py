"""GF-M10: every reference to a retained receipt stays the reference it was when the receipt was written.

The retained GF-M10 evidence is four files: the development and final study attempts (both `failed`) and the
development-trace result and receipt. Several surfaces quote them by digest or by number: the fraud-graph-1.0.0
declaration, the trace module, the two web read-back fixtures and their builders, and the trace write-up.

This test reconciles every such reference with the bytes, and the receipts' producer pins with the declared
producer and with the kernel the later per-transaction entry (fraud-graph-transaction-1.0.0) calls. It changes
nothing and rescores nothing. A new attempt is appended to RETAINED; a retained file is never replaced.
"""
import hashlib
import json
import re
import sys
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
EVALUATION = PLATFORM / 'evaluation'
QUANT = PLATFORM / 'services/quant-engine'
for p in (EVALUATION, QUANT):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import fraud_graph_development_trace as trace  # noqa: E402
import gfm10_alert_history_fixture as history  # noqa: E402
import gfm10_alert_review_fixture as review  # noqa: E402
from cashflow_generator_experiment import contract_status  # noqa: E402
from gefi_quant import fraud_graph, fraud_graph_transaction  # noqa: E402

DEV = 'evaluation/results/gfm10-fraud-graph/development-attempt-1.json'
FINAL = 'evaluation/results/gfm10-fraud-graph/final-attempt-1.json'
RESULT = 'evaluation/results/gfm10-development-trace/attempt-1/result.json'
RECEIPT = 'evaluation/results/gfm10-development-trace/attempt-1/receipt.json'
# path relative to platform/ -> (file sha256, recorded computation state)
RETAINED = {
    DEV: ('9dd433c71166871dce5908e9c69f804c7e1faaa05ff362ef0c1bb0b179fbc0c6', 'failed'),
    FINAL: ('cc3471f885f248e164d58cc7a685ff4620d713f9e08e6148322a45a8e7125075', 'failed'),
    RESULT: ('0ff742f08a8508fd7600bc3bb70c8b339515ad9776f10a6765783222077e80fb', 'passed'),
    RECEIPT: ('9173d27187520d97028500b93809c3eca588dfa5c70e27d21cdbf214dc07edb3', 'passed'),
}
PRODUCER_MODULES = ('fraud_graph', 'fraud_graph_eval', 'fraud_graph_latency')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(rel):
    return json.loads((PLATFORM / rel).read_bytes())


class RetainedReceiptTests(unittest.TestCase):
    def test_retained_files_are_exactly_these_bytes(self):
        on_disk = {str(p.relative_to(PLATFORM)) for p in (EVALUATION / 'results').glob('gfm10-*/**/*.json')}
        self.assertEqual(on_disk, set(RETAINED), 'a GF-M10 receipt was added or removed; retries append, never replace')
        for rel, (digest, _) in RETAINED.items():
            with self.subTest(file=rel):
                self.assertEqual(sha(PLATFORM / rel), digest)

    def test_recorded_states_are_the_ones_their_contracts_give(self):
        for rel in (DEV, FINAL, RESULT):
            with self.subTest(file=rel):
                contract = load(rel)['contract']
                self.assertEqual(contract['states']['computation'], RETAINED[rel][1])
                self.assertEqual(contract_status(contract['criteria'], contract['metrics']), RETAINED[rel][1])
                self.assertEqual(contract['states']['proof'], 'not_run')
        receipt = load(RECEIPT)
        self.assertEqual(receipt['status'], RETAINED[RECEIPT][1])
        self.assertEqual(receipt['contract'], load(RESULT)['contract'])

    def test_receipt_points_at_the_retained_result_and_the_unchanged_failed_studies(self):
        receipt, result = load(RECEIPT), load(RESULT)
        self.assertEqual(receipt['resultCanonicalSha256'], trace.digest(result))
        cited = {row['path']: row for row in result['originalFailedStudies']}
        self.assertEqual(set(cited), {DEV.split('evaluation/', 1)[1], FINAL.split('evaluation/', 1)[1]})
        for rel in (DEV, FINAL):
            row = cited[rel.split('evaluation/', 1)[1]]
            with self.subTest(study=rel):
                self.assertEqual(row['fileSha256'], RETAINED[rel][0])
                self.assertIs(row['unchangedFailedOutcome'], True)
                self.assertEqual(row['seed'], load(rel)['seed'])
                self.assertEqual(row['averagePrecision']['graph'], load(rel)['averagePrecision']['graph'])

    def test_receipts_measured_the_declared_producer_and_the_transaction_entry_uses_it(self):
        declared = json.loads((QUANT / 'declarations/fraud-graph-1.0.0.json').read_bytes())
        pins = {Path(d['path']).name: d['sha256'] for d in declared['producer']['dependencies']}
        pins[Path(declared['producer']['path']).name] = declared['producer']['sha256']
        receipt_pins = load(RECEIPT)['sourceFilesSha256']
        for module in PRODUCER_MODULES:
            current = sha(QUANT / 'gefi_quant' / (module + '.py'))
            with self.subTest(module=module):
                for rel in (DEV, FINAL):
                    self.assertEqual(load(rel)['producerSha256']['gefi_quant.' + module], current)
                self.assertEqual(receipt_pins['platform/services/quant-engine/gefi_quant/%s.py' % module], current)
        for name, digest in pins.items():
            with self.subTest(declared=name):
                self.assertEqual(sha(QUANT / 'gefi_quant' / name), digest)
                recorded = receipt_pins.get('platform/services/quant-engine/gefi_quant/' + name)
                if recorded is not None:  # the receipt did not record the package __init__
                    self.assertEqual(recorded, digest)
        self.assertLessEqual({'fraud_graph.py', 'cash.py', 'reference_common.py'}, set(pins))
        # The per-transaction entry is a separate version that reuses this kernel without changing its bytes,
        # so the retained receipts stay evidence about the kernel only, never about the new entry.
        self.assertIs(fraud_graph_transaction.fg, fraud_graph)
        self.assertEqual(fraud_graph_transaction.VERSION, 'fraud-graph-transaction-1.0.0')
        self.assertEqual(fraud_graph.VERSION, declared['producer']['version'])
        self.assertNotIn('fraud_graph_transaction', json.dumps(load(RECEIPT)['sourceFilesSha256']))


class CitingSurfaceTests(unittest.TestCase):
    def assertQuoted(self, text, document, name):
        self.assertTrue(text in document, '%s does not state: %s' % (name, text))

    def test_declaration_cites_both_attempts_with_their_digest_outcome_and_numbers(self):
        declared = json.loads((QUANT / 'declarations/fraud-graph-1.0.0.json').read_bytes())['evidence']['registered']
        by_path = {a['path']: a for a in declared['attempts']}
        self.assertEqual(set(by_path), {DEV, FINAL})
        for rel in (DEV, FINAL):
            report, cited = load(rel), by_path[rel]
            with self.subTest(attempt=rel):
                self.assertEqual((cited['sha256'], cited['outcome']), RETAINED[rel])
                self.assertEqual((cited['stage'], cited['seed'], cited['attempt']),
                                 (report['stage'], report['seed'], report['attempt']))
                self.assertEqual(cited['averagePrecision']['graph'], report['averagePrecision']['graph'])
                ap = report['metrics']['ap-difference']
                self.assertEqual(cited['apDifference'], {'value': ap['value'], 'interval': ap['interval']})

    def test_trace_module_and_fixture_builders_name_the_same_receipts(self):
        self.assertEqual(trace.RETAINED_HASHES, {Path(rel).name: RETAINED[rel][0] for rel in (DEV, FINAL)})
        for builder in (history, review):
            with self.subTest(builder=builder.__name__):
                self.assertEqual((builder.RESULT_FILE_SHA256, builder.RECEIPT_FILE_SHA256),
                                 (RETAINED[RESULT][0], RETAINED[RECEIPT][0]))

    def test_web_fixtures_quote_the_retained_result_and_its_receipt_digest(self):
        receipt = load(RECEIPT)
        for name in ('fraud-alert-history-fixture.json', 'fraud-alert-review-fixture.json'):
            source = json.loads((PLATFORM / 'apps/web/src/lib/m8' / name).read_bytes())['source']
            with self.subTest(fixture=name):
                self.assertEqual(source['resultSha256'], RETAINED[RESULT][0])
                self.assertEqual(source['resultCanonicalSha256'], receipt['resultCanonicalSha256'])
                self.assertEqual(source['revision'], receipt['sourceCommit'])
                self.assertEqual(source.get('protocolRevision', receipt['protocolCommit']), receipt['protocolCommit'])
                if 'result' in source:
                    self.assertEqual(source['result'], 'platform/' + RESULT)

    def test_trace_write_up_quotes_the_retained_digests_numbers_and_failed_state(self):
        name = 'GFM10-DEVELOPMENT-TRACE.md'
        doc = ' '.join((EVALUATION / name).read_text().split())
        for rel, label in ((RESULT, 'result.json'), (RECEIPT, 'receipt.json')):
            self.assertQuoted('| `%s` | `%s` |' % (label, RETAINED[rel][0]), doc, name)
        self.assertQuoted('`%s` and `%s`.' % (RETAINED[DEV][0], RETAINED[FINAL][0]), doc, name)
        final = load(FINAL)
        ap = final['metrics']['ap-difference']
        for text in ('Final graph AP stays%r, amount AP%r' % (final['averagePrecision']['graph']['value'],
                                                               final['averagePrecision']['amount']['value']),
                     'primary difference−%r' % -ap['value'],
                     'interval[−%r, −%r], status **%s**' % (-ap['interval']['lower'], -ap['interval']['upper'],
                                                                     RETAINED[FINAL][1])):
            self.assertQuoted(text, doc, name)
        # No surface re-labels a retained failed study.
        self.assertFalse(re.search(r'(final|development) attempt 1[^.]{0,40}\b(passed|inconclusive)\b', doc, re.I))


if __name__ == '__main__':
    unittest.main()
