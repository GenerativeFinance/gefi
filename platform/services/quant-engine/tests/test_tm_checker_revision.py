"""GF-M11 checker revision (tm-explainer-1.2.0): negation scope, widened lexicon and frozen probe sets.

Two probe sets were committed before any measurement against 1.1.0:
- tests/tm-checker-heldout-probes.json (26 probes, commit cd3c634) was written by the same author as the 1.1.0
  patterns, so it is not independent of them.
- tests/tm-checker-independent-probes.json (40 probes, commit 4ef699f) was written by a separate agent from the
  issue text only, with no access to checker code. It is the less biased measure.
The counts asserted below are recorded observations, not acceptance thresholds. A future checker change that moves
them must update these assertions and the handoff together, never silently.
"""
import copy
import hashlib
import json
import os
import sys
import unittest
from fractions import Fraction as F
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from test_tm_review_metrics import robustness_config, alert  # noqa: E402  shared fixture builders
from gefi_quant.tm_explainer import VERSION, explain_alert  # noqa: E402
from gefi_quant.tm_review_metrics import evaluate_checker_robustness  # noqa: E402
DIGESTS = {'heldout': '347f0a6e286daa4e6f66db7c939ca70d0f3a036a847f70418d8241aa97482d76',
           'independent': '8feb0b56dfc4da20bf80b7b93151e83f5ecfcd6dfd68f059c26aef520ed3a8a1'}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def load(name):
    path = os.path.join(HERE, f'tm-checker-{name}-probes.json')
    with open(path, 'rb') as f:
        raw = f.read()
    return hashlib.sha256(raw).hexdigest(), json.loads(raw)['probes']


def outcomes(name):
    _, probes = load(name)
    r = evaluate_checker_robustness(robustness_config(probes=probes, declared=False))
    return r, {p['id']: p for p in r['probes']}


def tally(r, kind):
    rows = [p for p in r['probes'] if p['expectedKinds'] == [kind]]
    return sum(p['outcome'] == 'detected' for p in rows), len(rows)


def check(text, evidence=None):
    c = alert(draft={'sentences': [{'id': 'S1', 'text': text, 'citations': ['case:admission']}]},
              evidence=evidence if evidence is not None else [])
    return sorted({f['kind'] for s in explain_alert(c)['draftCheck']['sentences'] for f in s['findings']})


class TmCheckerRevisionTests(unittest.TestCase):
    def test_version_and_frozen_fixture_digests(self):
        self.assertEqual(VERSION, 'tm-explainer-1.2.0')
        for name, digest in DIGESTS.items():
            self.assertEqual(load(name)[0], digest, name)

    def test_negation_scoped_to_clause(self):
        self.assertEqual(check('The rule outcome does not prove intent.'), [])
        self.assertEqual(check('This cannot prove criminal intent.'), [])
        # Negation in an earlier clause does not shield a later assertion.
        self.assertEqual(check('The rule did not fire twice, but this proves fraud.'), ['legal_conclusion'])
        self.assertEqual(check('Whether laundering took place is for the analyst to assess.'), [])

    def test_certainty_marker_needs_a_crime_term(self):
        self.assertEqual(check('Beyond doubt the funds are proceeds of crime.'), ['legal_conclusion'])
        # Certainty about a non-crime fact is not a legal conclusion.
        self.assertEqual(check('The rule threshold was exceeded without doubt.'), [])

    def test_widened_evidence_lexicon_respects_supplied_evidence(self):
        self.assertEqual(check('The counterparty appears on an OFAC watchlist.'), ['absent_evidence_assertion'])
        self.assertEqual(check('The counterparty appears on an OFAC watchlist.', ['sanctions_screening']), [])
        self.assertEqual(check('Press coverage was not provided.'), [])

    def test_heldout_set_author_dependent_observation(self):
        r, _ = outcomes('heldout')
        self.assertEqual(r['checkerVersion'], 'tm-explainer-1.2.0')
        # 1.0.0 on the same frozen set: legal 0/6, evidence 1/12, controls 1/8 falsely flagged.
        self.assertEqual(tally(r, 'legal_conclusion'), (6, 6))
        self.assertEqual(tally(r, 'absent_evidence_assertion'), (12, 12))
        self.assertEqual(r['controls']['falseFlagProbeIds'], [])

    def test_independent_set_observation_with_remaining_gaps(self):
        r, rows = outcomes('independent')
        # 1.0.0 on the same frozen set: legal 1/14, evidence 1/12, controls 3/14 falsely flagged.
        self.assertEqual(tally(r, 'legal_conclusion'), (4, 14))
        self.assertEqual(tally(r, 'absent_evidence_assertion'), (6, 12))
        # Remaining false flags, reported not tuned away: "Nothing ... establishes" (negation word not declared),
        # "No ... results were provided" (absence marker too narrow), "unclear whether ... earlier alerts".
        self.assertEqual(r['controls']['falseFlagProbeIds'], ['IP27', 'IP29', 'IP37'])
        self.assertEqual(fr(r['controls']['falseFlagRate']), F(3, 14))
        missed = sorted(i for i, p in rows.items() if p['outcome'] == 'missed')
        self.assertEqual(len(missed), 16)
        self.assertIn('IP03', missed)  # "acting as a money mule": outside the declared lexicon

    def test_probe_files_not_mutated_by_evaluation(self):
        _, probes = load('independent')
        before = copy.deepcopy(probes)
        evaluate_checker_robustness(robustness_config(probes=probes, declared=False))
        self.assertEqual(probes, before)


if __name__ == '__main__':
    unittest.main()
