"""Frozen synthetic GF-M16 conformance; not jurisdictional or legal validation."""
from __future__ import annotations

import argparse
import calendar
from copy import deepcopy
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / 'services/quant-engine'
# The evaluation worker is a separate process; use the canonical quant producer.
if str(QUANT) not in sys.path:
    sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.tax_residency import classify_tax_residency  # noqa: E402
from gefi_quant.tax_residency_tests import classify_with_domestic_tests  # noqa: E402

PROTOCOL = HERE / 'protocols/gfm16-boundary-matrix-v1.json'
FIXTURE = HERE / 'fixtures/gfm16-boundary-matrix-v1.json'
PRODUCERS = {'v1': classify_tax_residency, 'v2': classify_with_domestic_tests}
VERSIONS = {'v1': 'tax-residency-1.0.0', 'v2': 'tax-residency-tests-1.0.0'}
TIES = {'permanent_home': 'permanentHome', 'centre_of_vital_interests': 'centreOfVitalInterests',
        'habitual_abode': 'habitualAbode', 'nationality': 'nationality'}


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def load_fixture():
    return json.loads(FIXTURE.read_text())


def producer_input(case, producer):
    c = deepcopy(case['input'])
    if producer == 'v2':
        for rule in c['ruleSets']:
            rule['domesticTests'] = []
        c['facts']['connectingFactors'] = []
    return c


def calendar_evidence(c):
    """Enumerate month/day triples, without producer arithmetic or its generator."""
    lo, hi = c['period']['start'], c['period']['end']
    days = [f'{y:04}-{m:02}-{d:02}'
            for y in range(int(lo[:4]), int(hi[:4]) + 1)
            for m in range(1, 13) for d in range(1, calendar.monthrange(y, m)[1] + 1)
            if lo <= f'{y:04}-{m:02}-{d:02}' <= hi]
    rule = next(r for r in c['ruleSets'] if (r['id'], r['version']) ==
                (c['ruleSetRef']['id'], c['ruleSetRef']['version']))
    current = [s for s in c['facts']['presence'] if s['recordedDate'] <= c['asOfDate']]
    covered = {d for d in days if any(s['arrival'] <= d <= s['departure'] for s in current)}
    counts, used = {}, {}
    for j in sorted(rule['jurisdictions']):
        stays = [s for s in current if s['jurisdiction'] == j]
        counts[j] = sum(any((s['arrival'] <= d <= s['departure']) if rule['partialDaysCount'] else
                            (s['arrival'] < d < s['departure']) for s in stays) for d in days)
        used[j] = sorted(s['id'] for s in stays if any(s['arrival'] <= d <= s['departure'] for d in days))
    missing = [d for d in days if d not in covered]
    ranges = []
    for d in missing:
        if ranges and date.fromisoformat(d).toordinal() == date.fromisoformat(ranges[-1]['end']).toordinal() + 1:
            ranges[-1]['end'] = d
        else:
            ranges.append({'start': d, 'end': d})
    return {'periodDays': len(days), 'counts': counts, 'used': used, 'missing': missing,
            'ranges': ranges, 'stays': sorted(s['id'] for s in current
                                             if any(s['arrival'] <= d <= s['departure'] for d in days))}


def audit(case, producer, observed):
    """Compare full identifying metadata and inspectable trace to frozen expectations.

    This is a research readback validator, not an admission or authorization API.
    """
    issues = []
    def eq(got, want, field):
        if got != want:
            issues.append({'field': field, 'expected': want, 'observed': got})
    if 'expectedError' in case:
        eq(observed, {'error': case['expectedError']}, 'error')
        return issues
    if 'error' in observed:
        eq(observed, {'computed': True}, 'unexpectedError')
        return issues
    c, e = producer_input(case, producer), case['expected']
    cal = calendar_evidence(c)
    rs = next(r for r in c['ruleSets'] if r['id'] == c['ruleSetRef']['id'] and r['version'] == c['ruleSetRef']['version'])
    for k in ('outcome', 'residentJurisdiction', 'periodDays', 'unaccountedDays'):
        eq(observed.get(k), e[k], k)
    decisive = e['decisiveRule']
    if producer == 'v2' and decisive == 'day_count_tests':
        decisive = 'domestic_tests'  # Documented slice-2 name, not a changed decision.
    eq(observed.get('decisiveRule'), decisive, 'decisiveRule')
    for k, v in {'model': 'GF-M16', 'modelVersion': VERSIONS[producer], 'configurationSha256': digest(c),
                 'computationStatus': 'computed_provisional', 'sourceIdentityStatus': 'caller_declared_not_registry_verified',
                 'reportability': 'not_assessed', 'experimentStatus': 'not_run', 'notTaxAdvice': True,
                 'asOfDate': c['asOfDate'], 'period': c['period']}.items():
        eq(observed.get(k), v, k)
    # Compare selected rule body as well as id: an untrusted same-id replacement is detectable.
    out_rule = observed.get('ruleSet', {})
    for k in ('id', 'version', 'effectiveFrom', 'effectiveTo', 'partialDaysCount', 'treatyTieBreaker', 'tieBreakerOrder'):
        eq(out_rule.get(k), rs[k], 'ruleSet.' + k)
    eq(out_rule.get('jurisdictions'), sorted(rs['jurisdictions']), 'ruleSet.jurisdictions')
    eq(out_rule.get('thresholdDays'), {r['jurisdiction']: r['thresholdDays'] for r in rs['dayCountTests']},
       'ruleSet.thresholdDays')
    if producer == 'v2':
        eq(out_rule.get('domesticTests'), [], 'ruleSet.domesticTests')
        eq(observed.get('slice1Version'), VERSIONS['v1'], 'slice1Version')
    eq(cal['periodDays'], e['periodDays'], 'independent.periodDays')
    eq(list(cal['counts'].values()), e['countedDays'], 'independent.countedDays')
    eq(len(cal['missing']), e['unaccountedDays'], 'independent.unaccountedDays')
    eq(observed.get('staysInPeriod'), cal['stays'], 'staysInPeriod')
    trace = observed.get('trace', [])
    eq([[t.get('step'), t.get('result')] for t in trace], e['trace'], 'trace.orderAndResults')
    used = set()
    for index, t in enumerate(trace):
        if index >= len(e['trace']):
            break
        step, result = e['trace'][index]
        if step.startswith('day_count:'):
            j = step.split(':')[1]
            eq(t.get('countedDays'), cal['counts'][j], step + '.countedDays')
            eq(t.get('thresholdDays'), next(r['thresholdDays'] for r in rs['dayCountTests'] if r['jurisdiction'] == j),
               step + '.thresholdDays')
            eq(t.get('unaccountedDays'), len(cal['missing']), step + '.unaccountedDays')
            facts = cal['used'][j]
        else:
            name = TIES.get(step.split(':')[1])
            f = c['facts'].get(name)
            facts = [f['id']] if f and f['recordedDate'] <= c['asOfDate'] else []
            if facts:
                eq(t.get('value'), f['value'], step + '.value')
        eq(t.get('factsUsed'), facts, step + '.factsUsed')
        used.update(facts)
    eq(observed.get('factsUsed'), sorted(used), 'factsUsed')
    eq(observed.get('withheldFactIds'), e['withheldFactIds'], 'withheldFactIds')
    eq(observed.get('withheldFactCount'), len(e['withheldFactIds']), 'withheldFactCount')
    missing = []
    for name in e['missingFacts']:
        if name == 'presence':
            js = [t[0].split(':')[1] for t in e['trace'] if t[1] == 'indeterminate']
            missing.append({'fact': 'presence' if producer == 'v1' else 'presence_or_connecting_factors',
                            'reason': 'unaccounted_days_could_change_day_count_test' if producer == 'v1'
                                      else 'unknown_facts_could_change_domestic_test',
                            'jurisdictions': js, 'unaccountedDays': len(cal['missing']), 'unaccountedRanges': cal['ranges']})
            if producer == 'v2':
                missing[-1]['tests'] = ['day_count:' + j for j in js]
        else:
            f = c['facts'][name]
            missing.append({'fact': name, 'reason': 'recorded_after_as_of_date' if f and
                            f['recordedDate'] > c['asOfDate'] else 'not_supplied'})
    eq(observed.get('missingFacts'), missing, 'missingFacts')
    met = [t[0].split(':')[1] for t in e['trace'] if t[0].startswith('day_count:') and t[1] == 'met']
    indeterminate = any(t[1] == 'indeterminate' for t in e['trace'])
    eq(observed.get('domesticResidence'), None if indeterminate else met, 'domesticResidence')
    return issues


def invoke(case, producer):
    try:
        return PRODUCERS[producer](producer_input(case, producer))
    except NumericalError as error:
        return {'error': {'code': error.code, 'field': error.field}}


def baseline(case):
    c = case['input']
    cal = calendar_evidence(c)
    rs = next(r for r in c['ruleSets'] if (r['id'], r['version']) ==
              (c['ruleSetRef']['id'], c['ruleSetRef']['version']))
    met = [t['jurisdiction'] for t in rs['dayCountTests'] if cal['counts'][t['jurisdiction']] >= t['thresholdDays']]
    return {'outcome': 'resident' if len(met) == 1 else 'dual_resident' if met else 'not_resident_in_declared_jurisdictions',
            'residentJurisdiction': met[0] if len(met) == 1 else None}


def score(fixture=None):
    fixture = fixture or load_fixture()
    if fixture != load_fixture():
        raise ValueError('only the committed fixed matrix may be scored')
    rows = []
    computed = [c for c in fixture['cases'] if 'expected' in c]
    for c in fixture['cases']:
        for producer in PRODUCERS:
            observed = invoke(c, producer)
            issues = audit(c, producer, observed)
            rows.append({'caseId': c['id'], 'producer': producer, 'inputSha256': digest(producer_input(c, producer)),
                         'observed': observed, 'issues': issues, 'passed': not issues})
    b = [{'caseId': c['id'], **baseline(c), 'agrees': baseline(c) ==
          {k: c['expected'][k] for k in ('outcome', 'residentJurisdiction')}} for c in computed]
    abstentions = [c for c in computed if c['expected']['outcome'] == 'insufficient_information']
    return {'schema': 'gfm16-boundary-matrix-result-1', 'dataKind': 'synthetic',
            'scope': 'author-labelled conformance only; no legal accuracy or real-world performance estimate',
            'reportability': 'not_assessed', 'modelExperimentStatus': 'not_run',
            'protocolSha256': sha256(PROTOCOL.read_bytes()).hexdigest(),
            'fixtureSha256': sha256(FIXTURE.read_bytes()).hexdigest(),
            'status': 'passed' if all(r['passed'] for r in rows) else 'failed',
            'counts': {'cases': len(fixture['cases']), 'computedCases': len(computed),
                       'expectedRejectedCases': len(fixture['cases']) - len(computed), 'producerCalls': len(rows),
                       'exactReadbacks': sum(r['passed'] for r in rows), 'expectedAbstentionCases': len(abstentions),
                       'correctAbstentions': sum(r['observed'].get('outcome') == 'insufficient_information'
                                                for r in rows if r['caseId'] in {c['id'] for c in abstentions}),
                       'baselineAgreements': sum(r['agrees'] for r in b), 'baselineAbstentions': 0},
            'baseline': b, 'rows': rows}


def validate_coverage(report, fixture=None):
    fixture = fixture or load_fixture()
    expected = {(c['id'], p) for c in fixture['cases'] for p in PRODUCERS}
    keys = [(r['caseId'], r['producer']) for r in report['rows']]
    if len(keys) != len(expected) or set(keys) != expected:
        raise ValueError('result coverage mismatch')
    if report['protocolSha256'] != sha256(PROTOCOL.read_bytes()).hexdigest() or report['fixtureSha256'] != sha256(FIXTURE.read_bytes()).hexdigest():
        raise ValueError('protocol or fixture identity mismatch')
    if (report['schema'], report['dataKind'], report['reportability'], report['modelExperimentStatus'], report['status']) != (
            'gfm16-boundary-matrix-result-1', 'synthetic', 'not_assessed', 'not_run', 'passed'):
        raise ValueError('scope or status mismatch')
    # Re-audit rather than trusting a retained passed flag.
    cases = {c['id']: c for c in fixture['cases']}
    for r in report['rows']:
        if r['passed'] is not True or r['issues'] != [] or audit(cases[r['caseId']], r['producer'], r['observed']):
            raise ValueError('retained result mismatch: ' + r['caseId'])
        if r['inputSha256'] != digest(producer_input(cases[r['caseId']], r['producer'])):
            raise ValueError('input identity mismatch')
    computed = [c for c in fixture['cases'] if 'expected' in c]
    baseline_rows = [{'caseId': c['id'], **baseline(c), 'agrees': baseline(c) ==
                      {k: c['expected'][k] for k in ('outcome', 'residentJurisdiction')}} for c in computed]
    abstentions = sum(c['expected']['outcome'] == 'insufficient_information' for c in computed)
    expected_counts = {'cases': len(fixture['cases']), 'computedCases': len(computed),
                       'expectedRejectedCases': len(fixture['cases']) - len(computed),
                       'producerCalls': len(expected), 'exactReadbacks': len(expected),
                       'expectedAbstentionCases': abstentions, 'correctAbstentions': abstentions * len(PRODUCERS),
                       'baselineAgreements': sum(r['agrees'] for r in baseline_rows), 'baselineAbstentions': 0}
    if report['baseline'] != baseline_rows or report['counts'] != expected_counts:
        raise ValueError('retained summary mismatch')



def negative_controls(report=None):
    """Deliberately corrupt genuine readbacks; every changed result must be rejected."""
    report = report or score()
    cases = {c['id']: c for c in load_fixture()['cases']}
    controls = [
        ('threshold-183', ['outcome'], 'insufficient_information'),
        ('threshold-183', ['residentJurisdiction'], 'BB'),
        ('threshold-183', ['decisiveRule'], 'day_count:BB'),
        ('threshold-183', ['trace', 0, 'countedDays'], 182),
        ('threshold-183', ['trace', 0, 'factsUsed'], ['invented-source']),
        ('threshold-183', ['factsUsed'], ['invented-source']),
        ('both-homes-vital-BB', ['trace', 3, 'value'], 'AA'),
        ('decisive-gap', ['missingFacts', 0, 'unaccountedRanges', 0, 'start'], '2026-01-06'),
        ('future-home-withheld', ['missingFacts', 0, 'reason'], 'observed_absent'),
        ('future-home-withheld', ['withheldFactIds'], []),
        ('threshold-183', ['ruleSet', 'version'], 'wrong-version'),
        ('threshold-183', ['ruleSet', 'effectiveFrom'], '2026-01-01'),
        ('threshold-183', ['ruleSet', 'effectiveTo'], None),
        ('threshold-183', ['ruleSet', 'thresholdDays', 'AA'], 184),
        ('threshold-183', ['configurationSha256'], '0' * 64),
        ('threshold-183', ['asOfDate'], '2027-01-16'),
        ('threshold-183', ['period', 'end'], '2026-12-30'),
        ('threshold-183', ['reportability'], 'reportable'),
        ('threshold-183', ['experimentStatus'], 'passed'),
        ('threshold-183', ['modelVersion'], 'unknown'),
    ]
    results = []
    for producer in PRODUCERS:
        for cid, path, value in controls:
            original = next(r['observed'] for r in report['rows'] if r['caseId'] == cid and r['producer'] == producer)
            changed = deepcopy(original)
            target = changed
            for part in path[:-1]:
                target = target[part]
            before = target[path[-1]]
            target[path[-1]] = value
            issues = audit(cases[cid], producer, changed)
            results.append({'caseId': cid, 'producer': producer, 'path': path, 'before': before, 'after': value,
                            'rejected': bool(issues), 'issueFields': [i['field'] for i in issues]})
        cid = 'both-homes-vital-BB'
        changed = deepcopy(next(r['observed'] for r in report['rows'] if r['caseId'] == cid and r['producer'] == producer))
        changed['trace'][2], changed['trace'][3] = changed['trace'][3], changed['trace'][2]
        issues = audit(cases[cid], producer, changed)
        results.append({'caseId': cid, 'producer': producer, 'path': ['trace'], 'mutation': 'swap tie-breaker order',
                        'rejected': bool(issues), 'issueFields': [i['field'] for i in issues]})
    return results

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    report = score()
    with args.out.open('x') as f:
        json.dump(report, f, indent=2, allow_nan=False)
        f.write('\n')
    print(json.dumps({k: report[k] for k in ('status', 'counts', 'protocolSha256', 'fixtureSha256')}))
    raise SystemExit(0 if report['status'] == 'passed' else 1)


if __name__ == '__main__':
    main()
