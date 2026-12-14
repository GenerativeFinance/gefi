"""vendor-dependencies-1.0.0 (GF-M09, #122): the declaration pins the measured producer and its import closure, both
worked examples are hand-derived and re-derived here without calling the producer, missing and point-in-time facts
never ground a positive claim, and the retained GF-M09 attempts are cited unchanged (reviewer case FAILED,
incident replay INCONCLUSIVE)."""
import ast
import copy
from datetime import date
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
from gefi_quant.vendor_dependencies import VERSION, analyse_dependencies, check_assurance_summary  # noqa: E402

D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())
SUMMARY = D['additionalEntries'][0]
SX = E['additionalExamples'][0]


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def frac(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def refused(entry, config):
    try:
        entry(config)
    except NumericalError as error:
        return error.code, error.field
    raise AssertionError('not refused')


class VendorDependenciesDeclaration(unittest.TestCase):
    def test_identity_schemas_and_examples_equal_producer_output(self):
        self.assertEqual((D['producer']['version'], D['producer']['modelVersionId'], D['experimentId'], D['modelDefinitionId']),
                         (VERSION, 'vendor-dependencies-1_0_0', 'GF-M09', 'model-vendor-risk-aiops'))
        self.assertEqual((D['producer']['entry'], SUMMARY['entry']),
                         ('gefi_quant.vendor_dependencies.analyse_dependencies',
                          'gefi_quant.vendor_dependencies.check_assurance_summary'))
        for s in (D['inputSchema'], D['outputSchema'], SUMMARY['inputSchema'], SUMMARY['outputSchema']):
            Draft202012Validator.check_schema(s)
        for entry, in_schema, out_schema, example in ((analyse_dependencies, D['inputSchema'], D['outputSchema'], E),
                                                      (check_assurance_summary, SUMMARY['inputSchema'], SUMMARY['outputSchema'], SX)):
            Draft202012Validator(in_schema).validate(example['input'])
            original = copy.deepcopy(example['input'])
            out = entry(example['input'])
            self.assertEqual(example['input'], original)  # inputs are not mutated
            self.assertEqual(out, example['output'])
            Draft202012Validator(out_schema).validate(out)
            self.assertEqual((out['experimentStatus'], out['computationStatus']), ('not_run', 'computed_provisional'))

    def test_proof_required_is_blocked_by_both_entries(self):
        for entry, schema, example in ((analyse_dependencies, D['outputSchema'], E),
                                       (check_assurance_summary, SUMMARY['outputSchema'], SX)):
            out = entry({**copy.deepcopy(example['input']), 'requestedAssurance': 'proof_required'})
            Draft202012Validator(schema).validate(out)
            self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertFalse({'parties', 'sentences', 'facts', 'concentration'} & set(out))

    def test_graph_hand_recomputation_without_the_producer(self):
        g = E['input']
        subs = {s['id']: s['subProcessorIds'] for s in g['subProcessors']}

        def closure(x):
            return {x}.union(*(closure(k) for k in subs[x]))
        parties = {s['id']: {s['vendorId']}.union(*(closure(x) for x in s['subProcessorIds'])) for s in g['services']}
        self.assertEqual(parties, {'A1': {'VA', 'SX', 'SY'}, 'B1': {'VB', 'SX', 'SW', 'SY'}, 'C1': {'VC', 'SZ'}})
        critical = {p['id'] for p in g['processes'] if p['critical']}
        n = len(critical)
        self.assertEqual(n, 3)
        all_parties = sorted(set().union(*parties.values()))

        # Brute force: a party disrupts a process iff removing it alone empties some requirement.
        def disrupted(down):
            return {p['id'] for p in g['processes']
                    if any(all(down in parties[s] for s in r['serviceIds']) for r in p['requirements'])}
        reach = {x: {p['id'] for p in g['processes'] for r in p['requirements'] for s in r['serviceIds'] if x in parties[s]}
                 for x in all_parties}
        rows = {r['partyId']: r for r in E['output']['parties']}
        self.assertEqual(set(rows), set(all_parties))
        for x in all_parties:
            d_crit, r_crit = disrupted(x) & critical, reach[x] & critical
            self.assertEqual(frac(rows[x]['criticalReachShare']), F(len(r_crit), n), x)
            self.assertEqual(frac(rows[x]['criticalDisruptionShare']), F(len(d_crit), n), x)
            self.assertEqual(rows[x]['singlePointOfFailure'], bool(d_crit), x)
        self.assertEqual({x for x in all_parties if disrupted(x) & critical}, {'SX', 'SY', 'SZ', 'VC'})
        # VA alone takes down P3, which is not critical: not a single point of failure.
        self.assertEqual((disrupted('VA'), rows['VA']['singlePointOfFailure']), ({'P3'}, False))
        c = E['output']['concentration']
        self.assertEqual(c['fourthOrNthPartySinglePointsOfFailure'], ['SX', 'SY', 'SZ'])
        self.assertEqual(c['criticalProcessesWithoutSinglePointOfFailure'], ['P4'])
        self.assertEqual(frac(c['maxCriticalReachShare']), F(2, 3))
        # Hidden concentration: P1.r1 is served by two vendors that share sub-processors SX and SY.
        p1 = next(p for p in E['output']['processes'] if p['processId'] == 'P1')['requirements'][0]
        self.assertEqual((p1['redundancy'], p1['hiddenConcentration']), ('multi_vendor', ['SX', 'SY']))
        self.assertEqual({rows[x]['tier'] for x in ('SX', 'SW', 'SZ')} | {rows['SY']['tier']}, {4, 5})
        self.assertEqual((rows['SX']['tier'], rows['SY']['tier']), (4, 5))
        # Jaccard over vendor sub-processor sets.
        vsubs = {v['id']: set() for v in g['vendors']}
        for s in g['services']:
            vsubs[s['vendorId']] |= parties[s['id']] - {s['vendorId']}
        pairs = E['output']['subProcessorOverlap']['vendorPairs']
        self.assertEqual(len(pairs), 1)
        a, b = pairs[0]['vendorIds']
        self.assertEqual(frac(pairs[0]['jaccard']), F(len(vsubs[a] & vsubs[b]), len(vsubs[a] | vsubs[b])))
        self.assertEqual(frac(pairs[0]['jaccard']), F(2, 3))

    def test_no_critical_process_gives_null_shares(self):
        c = copy.deepcopy(E['input'])
        for p in c['processes']:
            p['critical'] = False
        out = analyse_dependencies(c)
        Draft202012Validator(D['outputSchema']).validate(out)
        self.assertEqual(out['criticalProcesses'], 0)
        self.assertTrue(all(r['criticalReachShare'] is None and r['criticalDisruptionShare'] is None
                            and not r['singlePointOfFailure'] for r in out['parties']))
        self.assertEqual((out['concentration']['maxCriticalReachShare'], out['concentration']['partiesAtMaxCriticalReach']),
                         (None, []))

    def test_summary_hand_recomputation_and_point_in_time_facts(self):
        c, out = SX['input'], SX['output']
        as_of = date.fromisoformat(c['asOf'])
        admitted = [x for x in c['certifications'] if date.fromisoformat(x['recordedOn']) <= as_of]
        self.assertEqual(out['withheld'], {'certificationsRecordedAfterAsOf': len(c['certifications']) - len(admitted),
                                           'questionnairesRecordedAfterAsOf': 0,
                                           'evidenceObservedAfterAsOf': 1})
        facts = {f['vendorId']: f for f in out['facts']}
        # V2's ISO 27001 renewal is recorded after asOf: the lapsed record decides, so it stays expired.
        self.assertEqual(facts['V2']['certifications']['iso27001']['status'], 'expired')
        self.assertEqual(facts['V2']['certifications']['iso27001']['validUntil'], '2026-06-30')
        self.assertEqual(facts['V1']['certifications']['soc2']['status'], 'current')
        self.assertEqual({facts['V1']['certifications']['iso27001']['status'], facts['V2']['certifications']['soc2']['status']}, {'absent'})
        ages = {q['vendorId']: (as_of - date.fromisoformat(q['completedOn'])).days for q in c['questionnaires']}
        self.assertEqual(ages, {'V1': 91, 'V2': 548})
        limit = c['assurancePolicy']['questionnaireMaxAgeDays']
        for v, age in ages.items():
            self.assertEqual((facts[v]['questionnaire']['status'], facts[v]['questionnaire']['ageDays']),
                             ('current' if age <= limit else 'stale', age))
        self.assertEqual({k: facts['V2']['evidence'][k]['status'] for k in ('financial', 'cyber')},
                         {'financial': 'missing', 'cyber': 'expired'})
        self.assertEqual(facts['V2']['evidence']['cyber']['ageDays'], (as_of - date(2026, 3, 1)).days)
        verdicts = {s['sentenceId']: (s['status'], s['reasons']) for s in out['sentences']}
        self.assertEqual(verdicts, {
            'S1': ('accepted', []),
            'S2': ('rejected', ['positive_claim_on_expired_certification', 'positive_claim_on_stale_questionnaire',
                                'positive_language_on_expired_certification', 'positive_language_on_stale_questionnaire']),
            'S3': ('accepted', [])})
        self.assertEqual(out['summary'], {'sentences': 3, 'accepted': 2, 'rejected': 1, 'rejectedSentenceIds': ['S2'],
                                          'status': 'grounding_rejected'})

    def test_missing_not_yet_valid_and_not_approved_never_ground_positive_claims(self):
        def run(mutate):
            c = copy.deepcopy(SX['input'])
            mutate(c)
            out = check_assurance_summary(c)
            Draft202012Validator(SUMMARY['outputSchema']).validate(out)
            return out

        def claim(c, subject, text):
            c['sentences'] = [{'id': 'T', 'vendorId': 'V2', 'text': text, 'assertions': [{'subject': subject, 'polarity': 'positive'}]}]
        cases = {
            'missing_evidence': (lambda c: claim(c, 'evidence:financial', 'Example Hosting financial evidence is current.'),
                                 'positive_claim_on_missing_evidence'),
            'absent_certification': (lambda c: claim(c, 'certification:SOC2', 'Example Hosting holds SOC2.'),
                                     'positive_claim_on_absent_certification'),
            'missing_questionnaire': (lambda c: (c.update(questionnaires=[q for q in c['questionnaires'] if q['vendorId'] != 'V2']),
                                                 claim(c, 'questionnaire', 'Example Hosting questionnaire is satisfactory.')),
                                      'positive_claim_on_missing_questionnaire'),
            'not_yet_valid': (lambda c: (c['certifications'].append({'id': 'C9', 'vendorId': 'V2', 'scheme': 'SOC2', 'validFrom': '2027-01-01',
                                                                     'validUntil': '2027-12-31', 'recordedOn': '2026-11-20'}),
                                         claim(c, 'certification:SOC2', 'Example Hosting is SOC2 certified.')),
                              'positive_claim_on_not_yet_valid_certification')}
        for name, (mutate, reason) in cases.items():
            out = run(mutate)
            self.assertEqual(out['sentences'][0]['status'], 'rejected', name)
            self.assertIn(reason, out['sentences'][0]['reasons'], name)
        # A vendor that is not approved: evidence is not_assessed and a positive claim is rejected.
        out = run(lambda c: (c['vendors'][1].update(approvalStatus='pending'),
                             claim(c, 'evidence:cyber', 'Example Hosting cyber evidence is current.')))
        v2 = next(f for f in out['facts'] if f['vendorId'] == 'V2')
        self.assertEqual(v2['evidence'], {'financial': {'status': 'not_assessed'}, 'cyber': {'status': 'not_assessed'}})
        self.assertIn('positive_claim_on_not_approved_vendor', out['sentences'][0]['reasons'])

    def test_typed_refusals(self):
        def graph(mutate):
            c = copy.deepcopy(E['input'])
            mutate(c)
            return refused(analyse_dependencies, c)

        def summary(mutate):
            c = copy.deepcopy(SX['input'])
            mutate(c)
            return refused(check_assurance_summary, c)
        self.assertEqual(refused(analyse_dependencies, copy.deepcopy(E['refusal']['input'])),
                         (E['refusal']['error']['code'], E['refusal']['error']['field']))
        self.assertEqual(E['refusal']['error'], {'code': 'DEPENDENCY_CYCLE', 'field': 'subProcessors.subProcessorIds'})
        self.assertEqual(graph(lambda c: c['processes'][0]['requirements'][0]['serviceIds'].append('Z9')),
                         ('UNKNOWN_SERVICE', 'processes.requirements.serviceIds'))
        self.assertEqual(graph(lambda c: c['services'][0]['subProcessorIds'].append('Z9')),
                         ('UNKNOWN_SUBPROCESSOR', 'services.subProcessorIds'))
        self.assertEqual(graph(lambda c: c['services'].append({'id': 'VA', 'vendorId': 'VA', 'subProcessorIds': []})),
                         ('DUPLICATE_NODE_ID', 'services.id'))
        self.assertEqual(summary(lambda c: c['certifications'][0].update(validUntil='2025-12-31')),
                         ('CERT_VALIDITY_ORDER', 'certifications.validUntil'))
        self.assertEqual(summary(lambda c: c['questionnaires'][0].update(recordedOn='2026-08-31')),
                         ('RECORDED_BEFORE_COMPLETED', 'questionnaires.recordedOn'))
        self.assertEqual(summary(lambda c: c['sentences'][0]['assertions'].append({'subject': 'evidence:legal', 'polarity': 'positive'})),
                         ('INVALID_SUBJECT', 'sentences.assertions.subject'))

    def test_pins_cover_the_import_closure_and_retained_evidence_is_unchanged(self):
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
        walk('vendor_dependencies')
        walk('__init__')
        self.assertEqual(set(pins), visited)
        # The slice-1 producer this version reuses is the one vendor-risk-1.0.0 declares.
        vr = json.loads((Q / 'declarations' / 'vendor-risk-1.0.0.json').read_bytes())
        self.assertEqual(pins[vr['producer']['path']], vr['producer']['sha256'])
        ev = D['evidence']
        self.assertEqual((ev['productAvailability'], ev['empiricalStudy']['experimentStatus'],
                          ev['declarationExample']['experimentStatus']), ('planned', 'not_run', 'not_run'))
        # Retained GF-M09 outcomes are cited by digest and keep their recorded status.
        replay = ev['historicalIncidentStudy']
        self.assertEqual((replay['path'], replay['sha256']),
                         (vr['evidence']['incidentReplayStudy']['finalAttempt']['path'],
                          vr['evidence']['incidentReplayStudy']['finalAttempt']['sha256']))
        self.assertEqual(sha(replay['path']), replay['sha256'])
        report = json.loads((ROOT / replay['path']).read_bytes())
        self.assertEqual((report['contract']['states']['computation'], replay['recordedStatus']), ('inconclusive', 'inconclusive'))
        reviewer = ev['reviewerCaseFixture']
        self.assertEqual(sha(reviewer['path']), reviewer['sha256'])
        self.assertEqual(reviewer['sha256'], vr['evidence']['reviewerCaseFixture']['sha256'])
        self.assertEqual((json.loads((ROOT / reviewer['path']).read_bytes())['status'], reviewer['recordedStatus']), ('failed', 'failed'))


if __name__ == '__main__':
    unittest.main()
