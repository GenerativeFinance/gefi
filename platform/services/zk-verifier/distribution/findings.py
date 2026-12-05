"""Group an exact candidate's findings by cause, and diff two candidates (#92).

    python3 findings.py --candidate OUT [--before BEFORE_OUT] [--report findings.json]

Reads only the producer/assessment outputs for the candidate bytes (inventory.json, report.json,
owner-assessment.json, license-evidence.json when present). Grouping explains; it never resolves a finding.
"""
import argparse
import collections
import json
from pathlib import Path

CAUSES = {
    'exact_component_rights_unresolved_or_prohibited': (
        'no_trusted_candidate_bound_rights_decision',
        'An approved rights authority issues a decision bound to this candidate digest, uses and expiry for each component; '
        'none exists, so every component blocks. Not resolvable by packaging.', 'release/rights owner'),
    'software_license_unresolved': (
        'license_metadata_or_license_text_missing',
        'Declare an SPDX expression and ship its text: first-party GeFi crates need an owner-chosen license; '
        'third-party crates need their license text preserved.', 'see subgroups'),
    'software_license_metadata_unavailable': (
        'first_party_license_not_declared',
        'GeFi owners choose and declare a license for the first-party crates and add the text. Cannot be inferred from FZKML Apache-2.0.',
        'GeFi maintainers'),
    'required_notice_unavailable': (
        'notice_text_not_shipped',
        'First-party: follows from the license decision. Third-party: recover the declared text from the exact upstream source.',
        'GeFi maintainers / packaging'),
    'exact_toolchain_notice_selection_requires_review': (
        'toolchain_notice_selection_review',
        'Review which Rust std/runtime notices apply to the linked binary instead of shipping the whole sysroot license set.',
        'release reviewer'),
}


def load(path):
    out = Path(path)
    read = lambda name: json.loads((out/name).read_text()) if (out/name).exists() else None
    return {'inventory': read('inventory.json'), 'report': read('report.json'), 'assessment': read('owner-assessment.json'),
            'evidence': read('license-evidence.json')}


def groups(c):
    components = {x['id']: x for x in c['inventory']['components']}
    label = lambda cid: f"{components[cid]['name']}@{components[cid]['version']}"
    first_party = lambda cid: components[cid]['kind'] in ('code', 'native_package')
    result = collections.OrderedDict()

    def add(source, reason, cid, subgroup=None):
        cause, action, owner = CAUSES[reason]
        if subgroup:
            cause += ':' + subgroup
        g = result.setdefault(cause, {'cause': cause, 'source': source, 'reason': reason, 'resolvingAction': action,
                                      'owner': owner, 'components': []})
        g['components'].append(label(cid))
    for f in c['assessment']['failures']:
        sub = None
        if f['reason'] == 'software_license_unresolved':
            sub = 'first_party' if first_party(f['componentId']) else (
                'toolchain_noassertion' if components[f['componentId']]['softwareLicenseExpression'] == 'NOASSERTION'
                else 'third_party_license_text_missing')
        add('owner-assessment', f['reason'], f['componentId'], sub)
    for f in c['report']['blockingFindings']:
        add('producer', f['reason'], f['component'])
    for g in result.values():
        g['count'] = len(g['components'])
        g['components'] = sorted(g['components'])
    return list(result.values())


def summary(c):
    a, r, i = c['assessment'], c['report'], c['inventory']
    return {'sourceRevision': i['sourceRevision'], 'candidateSha256': i['candidate']['sha256'], 'candidateBytes': i['candidate']['bytes'],
            'normalBinarySha256': r['normalBinarySha256'], 'cargoLockSha256': r['cargoLockSha256'], 'components': len(i['components']),
            'packagedFiles': len(i['files']), 'assessmentStatus': a['status'], 'assessmentFailures': len(a['failures']),
            'producerBlockingFindings': len(r['blockingFindings']),
            'assessmentFailuresByReason': dict(collections.Counter(f['reason'] for f in a['failures'])),
            'producerFindingsByReason': dict(collections.Counter(f['reason'] for f in r['blockingFindings']))}


def diff(before, after):
    key = lambda c: {f"{x['name']}@{x['version']}": x for x in c['inventory']['components']}
    b, a = key(before), key(after)
    bf = {f['path']: f['sha256'] for f in before['inventory']['files']}
    af = {f['path']: f['sha256'] for f in after['inventory']['files']}
    bg = {g['cause']: set(g['components']) for g in groups(before)}
    ag = {g['cause']: set(g['components']) for g in groups(after)}
    texts = lambda c: [(t['path'], t['role']) for t in c['requiredTexts']]
    return {'componentsAdded': sorted(a.keys() - b.keys()), 'componentsRemoved': sorted(b.keys() - a.keys()),
            'componentsWithChangedTexts': {k: {'before': texts(b[k]), 'after': texts(a[k])} for k in sorted(a.keys() & b.keys())
                                           if texts(a[k]) != texts(b[k])},
            'filesAdded': sorted(af.keys() - bf.keys()), 'filesRemoved': sorted(bf.keys() - af.keys()),
            'filesChanged': sorted(p for p in af.keys() & bf.keys() if af[p] != bf[p]),
            'findingsResolved': {k: sorted(bg[k] - ag.get(k, set())) for k in bg if bg[k] - ag.get(k, set())},
            'findingsIntroduced': {k: sorted(ag[k] - bg.get(k, set())) for k in ag if ag[k] - bg.get(k, set())}}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--candidate', required=True)
    parser.add_argument('--before')
    parser.add_argument('--report')
    args = parser.parse_args()
    after = load(args.candidate)
    result = {'candidate': summary(after), 'groups': groups(after)}
    if after['evidence']:
        e = after['evidence']
        result['licenseEvidence'] = {'componentsWithDeclaredLicense': sum(1 for x in e if x['declaredLicense']),
                                     'componentsWithShippedText': sum(1 for x in e if x['shippedEvidence']),
                                     'componentsWithUnresolvedInterpretation': sum(1 for x in e if x['unresolvedInterpretation']),
                                     'shippedTextOrigins': dict(collections.Counter(s['origin'].split(':')[0] for x in e for s in x['shippedEvidence']))}
    if args.before:
        before = load(args.before)
        result['before'] = summary(before)
        result['difference'] = diff(before, after)
    text = json.dumps(result, indent=2) + '\n'
    if args.report:
        Path(args.report).write_text(text)
    print(text)


if __name__ == '__main__':
    main()
