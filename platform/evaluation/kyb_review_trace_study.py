"""Fixed synthetic KYB reviewer-trace conformance and retained #640 readback."""
from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import date
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
QUANT = HERE.parent/'services/quant-engine'
if str(QUANT) not in sys.path:
    sys.path.insert(0, str(QUANT))
from gefi_quant.kyb_review_trace import build_kyb_review_trace, validate_kyb_review_trace  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
import gfm15_kyb_experiment as retained  # noqa: E402

PLAN = HERE/'protocols/gfm15-review-trace-v1.json'
FIXTURE = HERE/'fixtures/gfm15-review-trace-v1.json'
RETAINED_HASHES = {'development-attempt-1.json': 'cc71d05411f6e0f54033e531d6eee2949d77d81dba2bfb3145d7875a8aa0b517',
                   'final-attempt-1.json': '1ee8f946becbb78a6a10ca4f84f35a1888426fcd731cad77a8b4d66d09387a82'}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def fixture():
    return json.loads(FIXTURE.read_text())


def frac(r):
    return Fraction(int(r['numerator']), int(r['denominator']))


def retained_readback():
    """Read archived reports only; never generate, fit or score their final population."""
    protocol = json.loads(retained.PROTOCOL.read_text())
    results = []
    for name, digest in RETAINED_HASHES.items():
        raw = (retained.RESULTS/name).read_bytes()
        report = json.loads(raw)
        valid = sha256(raw).hexdigest() == digest and report['contract'] == retained.to_contract(protocol, report)
        valid = valid and report['protocolSha256'] == sha256(canonical(protocol)).hexdigest()
        results.append({'path': 'results/gfm15-kyb-entity-resolution/'+name, 'fileSha256': sha256(raw).hexdigest(),
                        'unchangedAndContractConsistent': valid, 'states': report['contract']['states'],
                        'model': report['holdout']['model'], 'baseline': report['holdout']['exactNameBaseline'],
                        'scope': 'original declared synthetic population only; no fresh holdout execution'})
    return results


def invoke(c):
    try:
        return build_kyb_review_trace(c)
    except NumericalError as error:
        return {'error': {'code': error.code, 'field': error.field}}


def audit(row, actual):
    issues = []
    def eq(a, b, field):
        if a != b:
            issues.append({'field': field, 'expected': b, 'actual': a})
    if 'expectedError' in row:
        eq(actual, {'error': row['expectedError']}, 'typedInputRefusal')
        return issues
    if 'error' in actual:
        return [{'field': 'unexpectedError', 'actual': actual}]
    expected, c = row['expected'], row['input']
    for key in ('numericCoverageStatus', 'reviewCoverageStatus', 'arithmeticUnattributedShare', 'blockingReasons'):
        eq(actual.get(key), expected[key], key)
    people = [o for o in actual['owners'] if o['type'] == 'person']
    eq({o['entityId']: o['effectiveEconomicInterest'] for o in people}, expected['personShares'], 'personShares')
    eq({o['entityId']: None if o['paths'] is None else [p['entities'] for p in o['paths']] for o in people},
       expected['personPaths'], 'personPaths')
    for key, value in {'configurationSha256': sha256(canonical(c)).hexdigest(), 'informationCutoff': c['informationCutoff'],
                       'asOfDate': c['asOfDate'], 'subjectRecordId': c['subject'], 'modelVersion': 'kyb-review-trace-1.0.0',
                       'overallKYBAssessment': 'not_assessed', 'registryOperatingState': 'not_available_in_record_schema',
                       'reviewStatus': 'unreviewed', 'sourceIdentityStatus': 'caller_declared_not_registry_verified',
                       'unresolvedIdentityExposureShare': None, 'screeningStatus': 'not_assessed',
                       'controlAssessment': 'not_assessed', 'beneficialOwnerPolicy': c['beneficialOwnerPolicy']}.items():
        eq(actual.get(key), value, key)
    records = {r['id']: r for r in c['records']}
    policies = {p['registry']: p['maxAgeDays'] for p in c['freshnessPolicy']}
    source_rows = []
    stale = set()
    for rid, r in sorted(records.items()):
        age = None if r['observedDate'] > c['informationCutoff'] else (date.fromisoformat(c['asOfDate'])-date.fromisoformat(r['observedDate'])).days
        status = 'withheld_after_cutoff' if age is None else 'stale' if age > policies[r['registry']] else 'fresh'
        if status == 'stale':
            stale.add(rid)
        source_rows.append({'recordId': rid, 'type': r['type'], 'registry': r['registry'], 'sourceId': r['sourceId'],
                            'observedDate': r['observedDate'], 'maxAgeDays': policies[r['registry']], 'ageDays': age,
                            'status': status, 'declaredName': r['name'], 'declaredJurisdiction': r['jurisdiction'],
                            'declaredRegistryId': r['registryId']})
    eq(actual['sourceFreshness'], source_rows, 'sourceFreshness')
    evidence = []
    for edge in sorted(c['ownershipEdges'], key=lambda e: e['id']):
        status = ('withheld_after_cutoff' if edge['observedDate'] > c['informationCutoff'] else
                  'references_withheld_record' if any(records[r]['observedDate'] > c['informationCutoff']
                                                       for r in (edge['owner'], edge['owned'])) else
                  'references_stale_record' if {edge['owner'], edge['owned']} & stale else
                  'fresh_graph_unavailable' if c['subject'] in stale else 'included_in_fresh_graph')
        evidence.append({**edge, 'availability': status})
    eq(actual['ownershipEvidence'], evidence, 'path.ownershipEvidence')
    expected_excluded = sorted(e['id'] for e in c['ownershipEdges'] if {e['owner'], e['owned']} & stale)
    eq([e['edgeId'] for e in actual['excludedEdges']], expected_excluded, 'excludedEdges')
    edge_map = {e['id']: e for e in c['ownershipEdges']}
    entity_map = {e['entityId']: set(e['memberRecordIds']) for e in actual['relevantEntities']}
    for owner in actual['owners']:
        total = Fraction(0)
        for path in owner['paths'] or []:
            product = Fraction(1)
            eq(path['entityRecordIds'], [sorted(entity_map[x]) for x in path['entities']], 'path.recordSources')
            eq(len(path['hops']), len(path['entities'])-1, 'path.hopCount')
            for i, hop in enumerate(path['hops']):
                a, b = path['entities'][i:i+2]
                eq((hop['ownerEntityId'], hop['ownedEntityId']), (a, b), 'path.hopIdentity')
                eq(bool(hop['evidence']), True, 'path.hasEvidence')
                for e in hop['evidence']:
                    eq(e, edge_map.get(e['id']), 'path.exactSource')
                    eq(e['observedDate'] <= c['informationCutoff'], True, 'path.availableAtCutoff')
                    eq(e['owner'] in entity_map[a] and e['owned'] in entity_map[b], True, 'path.sourceEndpoints')
                    eq(e['owner'] not in stale and e['owned'] not in stale, True, 'path.freshEndpoints')
                    eq(Fraction(e['share']), frac(hop['declaredShare']), 'path.sourceShare')
                product *= frac(hop['declaredShare'])
            eq(frac(path['share']), product, 'path.product')
            total += product
        if owner['paths'] is not None:
            eq(frac(owner['effectiveEconomicInterest']), total, 'owner.pathSum')
    return issues


def negative_controls(rows):
    cases = {r['id']: r for r in fixture()['cases']}
    by_id = {r['caseId']: r['observed'] for r in rows}
    changes = [('nested-complete', ['owners', 1, 'paths', 0, 'hops', 0, 'evidence', 0, 'sourceId'], 'unrelated-source'),
               ('nested-complete', ['owners', 1, 'effectiveEconomicInterest'], {'numerator': '1', 'denominator': '1'}),
               ('ownership-cycle', ['cycles'], []),
               ('ambiguous-competing-name', ['reviewCoverageStatus'], 'complete'),
               ('ambiguous-name-only-merge', ['blockingReasons'], []),
               ('conflicting-registry-ownership', ['consolidatedEdges', 0, 'status'], 'consistent'),
               ('unresolved-beneficial-owner', ['unresolvedNodes'], []),
               ('stale-owner-day31', ['sourceFreshness', 0, 'status'], 'fresh'),
               ('fresh-owner-day30', ['sourceFreshness', 0, 'ageDays'], 29),
               ('future-owner-and-report', ['withheld'], {'records': [], 'edges': [], 'recordCount': 0, 'edgeCount': 0}),
               ('excluded-conflict-zero-numeric-exposure', ['reviewCoverageStatus'], 'complete'),
               ('nested-complete', ['registryOperatingState'], 'active'),
               ('nested-complete', ['overallKYBAssessment'], 'verified'),
               ('nested-complete', ['reviewStatus'], 'approved'),
               ('nested-complete', ['configurationSha256'], '0'*64)]
    controls = []
    for cid, path, replacement in changes:
        value = deepcopy(by_id[cid]); target = value
        for p in path[:-1]:
            target = target[p]
        before = target[path[-1]]; target[path[-1]] = replacement
        rejected = False
        try:
            validate_kyb_review_trace(cases[cid]['input'], value)
        except ValueError:
            rejected = True
        controls.append({'caseId': cid, 'path': path, 'before': before, 'after': replacement, 'rejected': rejected})
    return controls


def run():
    plan = json.loads(PLAN.read_text())
    rows = []
    for case in fixture()['cases']:
        value = invoke(case['input'])
        rows.append({'caseId': case['id'], 'inputSha256': sha256(canonical(case['input'])).hexdigest(),
                     'observed': value, 'issues': audit(case, value)})
    original = retained_readback()
    controls = negative_controls(rows)
    computed = [r for r in rows if 'error' not in r['observed']]
    expected = {c['id']: c for c in fixture()['cases']}
    counts = {'readback-mismatch-count': sum(bool(r['issues']) for r in rows),
              'false-complete-count': sum(r['observed']['reviewCoverageStatus'] == 'complete' and
                                         expected[r['caseId']]['expected']['reviewCoverageStatus'] != 'complete' for r in computed),
              'citation-error-count': sum(any(i['field'].startswith(('path.', 'owner.', 'sourceFreshness', 'excludedEdges')) for i in r['issues']) for r in rows),
              'input-refusal-mismatch-count': sum(bool(r['issues']) for r in rows if 'expectedError' in expected[r['caseId']]),
              'mutation-escape-count': sum(not c['rejected'] for c in controls),
              'retained-study-change-count': sum(not r['unchangedAndContractConsistent'] for r in original)}
    denominators = {'readback-mismatch':len(rows), 'false-complete':len(computed), 'citation-error':len(computed),
                    'input-refusal-mismatch':len(rows)-len(computed), 'mutation-escape':len(controls), 'retained-study-change':len(original)}
    metrics = [{'id': c['metricId'], 'unit': c['unit'], 'value': counts[c['metricId']],
                'denominator': denominators[c['id']],
                'interval': None} for c in plan['criteria']]
    outcomes = {c['id']: retained.criterion_outcome(c, next(m for m in metrics if m['id'] == c['metricId'])) for c in plan['criteria']}
    contract = {'criteria': plan['criteria'], 'metrics': metrics, 'criterionOutcomes': outcomes,
                'states': {'computation': retained.contract_status(plan['criteria'], metrics), 'proof': 'not_run',
                           'privacy': 'not_run', 'review': 'unreviewed'}, 'limitations': plan['limitations']}
    baseline_false = sum(r['observed']['numericCoverageStatus'] == 'complete' and
                         expected[r['caseId']]['expected']['reviewCoverageStatus'] != 'complete' for r in computed)
    return {'protocolSha256': sha256(PLAN.read_bytes()).hexdigest(), 'fixtureSha256': sha256(FIXTURE.read_bytes()).hexdigest(),
            'profile': plan['id'], 'dataKind': 'synthetic', 'contract': contract,
            'counts': {'cases': len(rows), 'computed': len(computed), 'expectedRefusals': 2,
                       'exactReadbacks': sum(not r['issues'] for r in rows), 'mutationControls': len(controls),
                       'baselineNumericFalseComplete': baseline_false, 'reviewerFalseComplete': counts['false-complete-count']},
            'originalStudyReadback': original, 'negativeControls': controls, 'rows': rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = run()
    with args.out.open('x') as f:
        json.dump(result, f, indent=2, allow_nan=False); f.write('\n')
    print(json.dumps({'states': result['contract']['states'], 'counts': result['counts'], 'criteria': result['contract']['criterionOutcomes']}))
    raise SystemExit(0 if result['contract']['states']['computation'] == 'passed' else 1)


if __name__ == '__main__':
    main()
