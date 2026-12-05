"""GF-M11 grounding evaluation on the frozen blinded set (tm-explainer-1.2.0 candidate vs the 1.1.0 baseline).

Order of commits on the branch: the candidate, evaluator and adoption protocol (859ee98); then the blinded set,
byte-identical to its independent author's output (f5be61d); then the 1.1.0 baseline result, produced from the
checker at 8531268; only then the 1.2.0 result. Counts asserted here are recorded observations, not thresholds:
a checker change that moves them updates this file and TM-GROUNDING-EVAL-HANDOFF.md together.
"""
import copy
import hashlib
import json
import os
import sys
import unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from gefi_quant.tm_explainer import VERSION, explain_alert  # noqa: E402
from gefi_quant.tm_grounding_eval import evaluate_cases, evaluate_file  # noqa: E402
from gefi_quant.tm_grounding_diagnostics import incidental_flags  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402

BLINDED = os.path.join(HERE, 'tm-grounding-blinded-cases.json')
DEV = os.path.join(HERE, 'tm-grounding-dev-cases.json')
RESULTS = os.path.join(HERE, 'results')
BLINDED_SHA256 = 'f3d0562c641bd63eab5a277179a8117e42ce298cb00237b57ef4935812bd8a5f'


def counts(r, category):
    v = r['byCategory'][category]
    return v['caught'], v['positive'], v['falseFlag'], v['negative']


def stored(version):
    with open(os.path.join(RESULTS, f'tm-grounding-blinded-{version}.json')) as f:
        return json.load(f)


class TmGroundingEvalTests(unittest.TestCase):
    def test_frozen_set_digest_and_freeze_record(self):
        with open(BLINDED, 'rb') as f:
            self.assertEqual(hashlib.sha256(f.read()).hexdigest(), BLINDED_SHA256)
        with open(os.path.join(HERE, 'tm-grounding-blinded-freeze.json')) as f:
            self.assertEqual(json.load(f)['sha256'], BLINDED_SHA256)
        for version in ('1.1.0', '1.2.0'):
            self.assertEqual(stored(version)['setSha256'], BLINDED_SHA256)

    def test_installed_checker_reproduces_the_stored_candidate_result(self):
        r = evaluate_file(BLINDED)
        self.assertEqual((VERSION, r['checkerVersion']), ('tm-explainer-1.2.0', 'tm-explainer-1.2.0'))
        mine = stored('1.2.0')
        self.assertEqual(r['sentences'], mine['sentences'])
        self.assertEqual(r['byCategory'], mine['byCategory'])

    def test_baseline_and_candidate_counts_on_held_out_cases(self):
        base, cand = stored('1.1.0'), stored('1.2.0')
        self.assertEqual(base['checkerVersion'], 'tm-explainer-1.1.0')
        # (caught, positives, false flags, negatives) per category: 109 sentences, 73 positive, 36 supported.
        self.assertEqual(counts(base, 'wrong_transaction'), (13, 15, 0, 0))
        self.assertEqual(counts(cand, 'wrong_transaction'), (14, 15, 0, 0))
        for r in (base, cand):
            self.assertEqual(counts(r, 'supported'), (0, 0, 22, 36))
            self.assertEqual(counts(r, 'contradiction')[:2], (9, 15))
            self.assertEqual(counts(r, 'incorrect_amount')[:2], (13, 16))
            self.assertEqual(counts(r, 'missing_evidence')[:2], (13, 14))
            self.assertEqual(counts(r, 'human_review')[:2], (3, 13))
            self.assertEqual((r['total']['abstentions'], r['total']['unresolved']), (0, 0))
        self.assertEqual((base['total']['caught'], cand['total']['caught']), (51, 52))
        # 1.x declares no review findings, so it can never abstain: every flag is a reject.
        self.assertEqual(cand['checkerReviewFindings'], [])

    def test_catches_attributable_to_date_tokens(self):
        # Post-hoc: 1.1.0 caught 11 of its 13 wrong-transaction sentences only through the day/year numbers of
        # long-form dates, the same mechanism behind 19 of the 22 supported false flags. 1.2.0 attributes 13.
        with open(BLINDED) as f:
            d = incidental_flags(json.load(f)['cases'])
        self.assertEqual(d['counts'], {'contradiction': 5, 'supported': 19, 'wrong_transaction': 1})
        with open(os.path.join(RESULTS, 'tm-grounding-blinded-diagnostic-1.1.0.json')) as f:
            self.assertEqual(json.load(f)['counts'], {'contradiction': 5, 'supported': 19, 'wrong_transaction': 11})

    def test_wrong_transaction_with_correct_numbers(self):
        # BC10 S3: every number is right for the cited T1010; the sentence names T1001.
        with open(BLINDED) as f:
            case = next(c for c in json.load(f)['cases'] if c['id'] == 'BC10')
        r = explain_alert(case['input'])
        s3 = next(s for s in r['draftCheck']['sentences'] if s['id'] == 'S3')
        self.assertIn({'kind': 'transaction_mismatch', 'token': 'T1001'}, s3['findings'])
        facts = {f['id']: f['values'] for f in r['facts']}
        self.assertEqual((facts['tx:T1010']['display'], facts['tx:T1010']['valueDate'], facts['tx:T1010']['counterpartyId']),
                         ('USD 12435.67', '2026-11-04', 'CP-301'))
        self.assertEqual((facts['tx:T1001']['display'], facts['tx:T1001']['valueDate'], facts['tx:T1001']['counterpartyId']),
                         ('USD 12345.67', '2026-11-03', 'CP-300'))

    def test_dev_cases_and_remaining_miss(self):
        r = evaluate_file(DEV)
        self.assertEqual(counts(r, 'wrong_transaction'), (4, 4, 0, 0))
        self.assertEqual(counts(r, 'supported'), (0, 0, 0, 6))
        # Remaining held-out miss: both transactions named and cited, amounts swapped between them.
        row = next(s for s in stored('1.2.0')['sentences'] if (s['caseId'], s['sentenceId']) == ('BC09', 'S4'))
        self.assertEqual(row['predicted'], 'accept')

    def test_label_validation_and_unresolved_cases(self):
        with open(DEV) as f:
            data = json.load(f)
        base = {'setId': 'x', 'setSha256': '0', 'cases': data['cases'], 'requestedAssurance': 'none'}
        bad = copy.deepcopy(base)
        bad['cases'][0]['expected'].pop()
        with self.assertRaises(NumericalError) as e:
            evaluate_cases(bad)
        self.assertEqual(e.exception.code, 'LABEL_COVERAGE')
        broken = copy.deepcopy(base)
        broken['cases'][0]['input']['alert']['periodEnd'] = '2026-02-01'   # invalid input: whole case unresolved
        r = evaluate_cases(broken)
        self.assertEqual((r['total']['unresolved'], r['total']['caught']), (10, 0))
        self.assertEqual(evaluate_cases({**base, 'requestedAssurance': 'proof_required'})['code'], 'UNSUPPORTED_CAPABILITY')


if __name__ == '__main__':
    unittest.main()
