"""vendor-risk-1.0.0 (GF-M09, #122): the declaration pins the measured producer, its example is hand-derived, and
missing evidence and invalid input are handled as declared. The retained GF-M09 attempts are cited unchanged."""
import ast
import copy
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
Q = ROOT / 'services/quant-engine'
sys.path.insert(0, str(Q))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.vendor_risk import VERSION, assess_vendors, replay_incidents  # noqa: E402

D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def frac(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


class VendorRiskDeclaration(unittest.TestCase):
    def test_schemas_example_and_blocked_output(self):
        for s in (D['inputSchema'], D['outputSchema'], D['replayInputSchema']):
            Draft202012Validator.check_schema(s)
        Draft202012Validator(D['inputSchema']).validate(E['input'])
        out = assess_vendors(copy.deepcopy(E['input']))
        self.assertEqual(out, E['output'])
        Draft202012Validator(D['outputSchema']).validate(out)
        blocked = assess_vendors({**copy.deepcopy(E['input']), 'requestedAssurance': 'proof_required'})
        Draft202012Validator(D['outputSchema']).validate(blocked)
        self.assertEqual((blocked['computationStatus'], blocked['code'], 'vendors' in blocked), ('blocked', 'UNSUPPORTED_CAPABILITY', False))
        self.assertEqual((D['producer']['version'], D['producer']['modelVersionId'], D['experimentId']), (VERSION, 'vendor-risk-1_0_0', 'GF-M09'))

    def test_hand_derivation_from_the_inputs(self):
        # Re-derived from the input only, with the declared rules; the producer is not called here.
        c = E['input']
        w = {k: F(v) for k, v in c['ruleSet']['weights'].items()}
        total = sum(int(v['annualSpendMinor']) for v in c['vendors'] if v['approvalStatus'] == 'approved')
        self.assertEqual(total, 1_000_000)
        a_cur = {'financial': F('0.3'), 'operational': F('0.5'), 'concentration': F(600000, total)}  # cyber 135 days > 90: expired
        b_cur = {'operational': F(0), 'cyber': F('0.2'), 'concentration': F(400000, total)}       # financial: no evidence
        def composite(cur):
            wc = sum(w[k] for k in cur)
            weighted = sum(w[k] * s for k, s in cur.items())
            return weighted / wc, weighted, weighted + sum(w.values()) - wc
        a, a_lo, a_hi = composite(a_cur)
        b, b_lo, b_hi = composite(b_cur)
        self.assertEqual((a, a_lo, a_hi, b, b_lo, b_hi), (F(2, 5), F(7, 25), F(29, 50), F(1, 6), F(1, 10), F(1, 2)))
        rows = {r['vendorId']: r for r in E['output']['vendors']}
        for vid, (value, lo, hi) in {'A': (a, a_lo, a_hi), 'B': (b, b_lo, b_hi)}.items():
            r = rows[vid]
            self.assertEqual((frac(r['compositeScore']), frac(r['compositeBounds']['lower']), frac(r['compositeBounds']['upper'])), (value, lo, hi))
            contributions = [frac(x['contribution']) for x in r['components'].values() if x['contribution'] is not None]
            self.assertEqual(sum(contributions), value)
        # Prior 1/4 for A moves by 3/20 >= materialChangeDelta 1/10: a case opens and the published score is held.
        self.assertEqual((frac(rows['A']['publishedScore']), rows['A']['scoreState']), (F(1, 4), 'held_pending_case'))
        self.assertEqual(frac(E['output']['materialChangeCases'][0]['delta']), a - F(1, 4))
        self.assertEqual((frac(rows['B']['publishedScore']), rows['B']['scoreState']), (b, 'initial'))
        self.assertEqual(frac(E['output']['spendConcentrationHhi']), F(3, 5) ** 2 + F(2, 5) ** 2)
        self.assertEqual(E['output']['withheld'], {'evidenceObservedAfterAsOf': 1, 'incidentsReportedAfterAsOf': 1})
        self.assertEqual((E['output']['excludedNotApprovedVendors'], rows['A']['actions'], rows['B']['actions']),
                         (['C'], ['evidence_refresh:cyber', 'identity_review'], ['evidence_refresh:financial']))
        self.assertTrue(all(m['vendorIds'] == ['A', 'C'] and m['action'] == 'manual_review_no_auto_merge' for m in E['output']['mergeCandidates']))

    def test_missing_evidence_is_never_imputed(self):
        c = copy.deepcopy(E['input'])
        # Only evidence components carry weight; B has no financial evidence and its cyber evidence is now stale.
        c['ruleSet']['weights'] = {'financial': '0.5', 'operational': '0', 'cyber': '0.5', 'concentration': '0'}
        c['evidence'] = [e for e in c['evidence'] if e['vendorId'] != 'B'] + [
            {'id': 'e5', 'vendorId': 'B', 'component': 'cyber', 'observedOn': '2026-01-01', 'riskScore': '0.2', 'source': 'cyber-scan'}]
        c['priorAssessments'].append({'vendorId': 'B', 'ruleVersion': 'vr-rules-1', 'asOf': '2026-03-31', 'compositeScore': '0.3'})
        out = assess_vendors(c)
        b = next(r for r in out['vendors'] if r['vendorId'] == 'B')
        self.assertEqual({k: b['components'][k]['status'] for k in ('financial', 'cyber')}, {'financial': 'missing', 'cyber': 'expired'})
        self.assertEqual(b['evidenceFreshness']['cyber']['lastObservedRiskScore'], {'numerator': '1', 'denominator': '5'})
        self.assertIsNone(b['compositeScore'])
        # Nothing current: the bounds span the whole range (non-current at 0 and at 1).
        self.assertEqual((frac(b['compositeBounds']['lower']), frac(b['compositeBounds']['upper'])), (F(0), F(1)))
        self.assertEqual((frac(b['publishedScore']), b['scoreState']), (F(3, 10), 'held_pending_case'))
        case = next(x for x in out['materialChangeCases'] if x['vendorId'] == 'B')
        self.assertEqual((case['reasons'], case['proposedScore'], case['delta']), (['composite_not_computable'], None, None))
        self.assertIn('evidence_refresh:financial', b['actions'])
        Draft202012Validator(D['outputSchema']).validate(out)

    def test_typed_refusals(self):
        def refused(mutate):
            c = copy.deepcopy(E['input'])
            mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                assess_vendors(c)
            return ctx.exception.code, ctx.exception.field
        self.assertEqual(refused(lambda c: c['incidents'][0].update(reportedOn='2026-04-30')),
                         ('REPORTED_BEFORE_OCCURRED', 'incidents.reportedOn'))
        self.assertEqual(refused(lambda c: c['evidence'].append({**c['evidence'][0], 'id': 'dup'})),
                         ('EVIDENCE_DATE_CONFLICT', 'evidence.observedOn'))
        self.assertEqual(refused(lambda c: c['priorAssessments'][0].update(asOf='2026-06-30')),
                         ('PRIOR_NOT_BEFORE_ASOF', 'priorAssessments.asOf'))
        self.assertEqual(refused(lambda c: c['ruleSet']['weights'].update(financial='0', operational='0', cyber='0', concentration='0')),
                         ('WEIGHTS_ZERO', 'ruleSet.weights'))

    def test_replay_entry_schema(self):
        c = {k: v for k, v in copy.deepcopy(E['input']).items() if k not in ('asOf', 'priorAssessments')}
        c.update(checkpoints=['2026-03-31', '2026-06-30'], horizonDays=90)
        Draft202012Validator(D['replayInputSchema']).validate(c)
        out = replay_incidents(c)
        self.assertEqual((out['modelVersion'], out['computationStatus'], out['checkpoints']), (VERSION, 'computed_provisional', c['checkpoints']))

    def test_pins_cover_the_import_closure_and_retained_evidence(self):
        pins = {p['path']: p['sha256'] for p in [D['producer'], *D['producer']['dependencies']]}
        visited = set()

        def walk(name):
            path = f'services/quant-engine/gefi_quant/{name}.py'
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1:
                    if node.module:
                        walk(node.module.split('.')[0])
                    else:
                        for alias in node.names:
                            walk(alias.name)
        walk('vendor_risk')
        walk('__init__')
        self.assertEqual(set(pins), visited)
        study = D['evidence']['incidentReplayStudy']
        self.assertEqual(sha(study['protocol']), study['protocolSha256'])
        self.assertEqual(study['measuredProducerSha256'], D['producer']['sha256'])
        for key in ('developmentAttempt', 'finalAttempt'):
            attempt = study[key]
            self.assertEqual(sha(attempt['path']), attempt['sha256'])
            report = json.loads((ROOT / attempt['path']).read_bytes())
            self.assertEqual(report['contract']['states']['computation'], attempt['recordedStatus'])
            self.assertEqual(report['producerSha256']['gefi_quant.vendor_risk'], D['producer']['sha256'])
        reviewer = D['evidence']['reviewerCaseFixture']
        self.assertEqual(sha(reviewer['path']), reviewer['sha256'])
        self.assertEqual(json.loads((ROOT / reviewer['path']).read_bytes())['status'], reviewer['recordedStatus'])
        self.assertEqual(D['evidence']['productAvailability'], 'planned')


if __name__ == '__main__':
    unittest.main()
