"""GF-M09 slice 3: supplier-identity merge test and alias-incident replay.

Caller-labelled vendor-record pairs (same supplier / different supplier) are scored against
slice 1's identity merge-candidate groups and a declared exact-normalised-name baseline.
Nothing is ever merged: candidate pairs are reported for manual review and spend is never
combined. The alias replay re-runs slice 1's point-in-time incident replay with incidents
re-attributed to a canonical record only as a declared counterfactual, to show how missed
merges change missed material incidents. Slice 1 (`vendor-risk-1.0.0`) is reused unchanged.
"""
from fractions import Fraction as F
from itertools import combinations
import copy
import re
from .reference_common import fields, identity, ratio, metadata, blocked, NumericalError
from . import vendor_risk as vr

VERSION = 'vendor-identity-eval-1.0.0'
MAX_PAIRS = 20000
PAIR_LABELS = ('same_supplier', 'different_supplier')
POLICIES = ('slice1_candidate_groups', 'exact_normalised_name_baseline')
SCENARIOS = ('as_recorded', 'confirmed_slice1_candidate_merges', 'confirmed_baseline_merges', 'all_labelled_merges')
SCENARIO_POLICY = {'confirmed_slice1_candidate_merges': 'slice1_candidate_groups',
                   'confirmed_baseline_merges': 'exact_normalised_name_baseline'}
UNITS = {'counts': 'integers (labelled pairs or incidents)', 'rates': 'exact ratios in [0,1]',
         'leadDays': 'calendar days (slice-1 replay)'}
RULES = {'labels': 'caller-labelled unordered vendor-record pairs: same_supplier or different_supplier; a '
                   'different_supplier pair inside a connected component of same_supplier pairs is rejected '
                   '(INCONSISTENT_LABELS)',
         'slice1Prediction': 'a pair is predicted same iff both records lie in one vendor-risk-1.0.0 merge-candidate '
                             'group (normalised taxId, or normalised legal name + country); conflict-flagged groups '
                             'still count and the conflict is reported',
         'baselinePrediction': 'a pair is predicted same iff lowercase-alphanumeric legal names are equal and '
                               'non-empty (no suffix stripping, country or taxId)',
         'evaluatedPairs': 'only labelled pairs are scored; unlabelled candidate pairs are neither rewarded nor '
                           'penalised',
         'confusion': 'truePositive = labelled same and predicted; falseMerge = labelled different and predicted; '
                      'missedMerge = labelled same and not predicted; trueNegative = labelled different and not '
                      'predicted',
         'precision': 'truePositive / (truePositive + falseMerge); null when nothing is predicted',
         'recall': 'truePositive / labelled same; null when no pair is labelled same',
         'falseMergeRate': 'falseMerge / labelled different; null when no pair is labelled different',
         'mergeAction': 'none applied: every predicted pair is manual_review_no_auto_merge; spend is never combined',
         'aliasScenario': 'counterfactual only: incidents are re-attributed to the canonical record of their '
                          'same-supplier cluster; clusters are connected components of the scenario\'s confirmed '
                          'pairs; evidence, spend and approval stay on the recorded record',
         'confirmedPairs': 'as_recorded: none; confirmed_<policy>_merges: that policy\'s true positives (a reviewer '
                           'is assumed to confirm exactly the labelled-same candidates and reject false merges); '
                           'all_labelled_merges: every labelled-same pair (reference)',
         'canonical': 'smallest approved vendor id in the cluster; if none is approved, the smallest id (its '
                      'incidents then stay outside the slice-1 replay, which scores approved vendors only)',
         'replay': 'each scenario runs vendor-risk-1.0.0 replay_incidents unchanged on the re-attributed incidents',
         'missedMergeEffect': 'per policy: material incidents detected before occurrence by the slice-1 model under '
                              'all_labelled_merges but missed or not evaluated under confirmed_<policy>_merges'}


def _name_key(name):
    return re.sub('[^a-z0-9]', '', name.lower())


def _tax_key(tax):
    return re.sub('[^A-Z0-9]', '', tax.upper()) if tax is not None else None


def _find(parent, x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


def _clusters(ids, pairs):
    parent = {v: v for v in ids}
    for a, b in pairs:
        ra, rb = _find(parent, a), _find(parent, b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
    return parent


def _pairs(ps, vendors):
    out, ids, keys = [], set(), set()
    for p in vr._list(ps, 'labelledPairs', MAX_PAIRS, 1):
        fields(p, 'id vendorIds label', 'labelledPairs')
        pid = identity(p['id'], 'labelledPairs.id')
        if pid in ids:
            raise NumericalError('DUPLICATE_PAIR_ID', 'labelledPairs.id')
        ids.add(pid)
        if not isinstance(p['vendorIds'], list) or len(p['vendorIds']) != 2:
            raise NumericalError('PAIR_SHAPE', 'labelledPairs.vendorIds')
        a, b = (identity(x, 'labelledPairs.vendorIds') for x in p['vendorIds'])
        if a not in vendors or b not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'labelledPairs.vendorIds')
        if a == b:
            raise NumericalError('SELF_PAIR', 'labelledPairs.vendorIds')
        key = (min(a, b), max(a, b))
        if key in keys:
            raise NumericalError('DUPLICATE_PAIR', 'labelledPairs.vendorIds')
        keys.add(key)
        if p['label'] not in PAIR_LABELS:
            raise NumericalError('INVALID_PAIR_LABEL', 'labelledPairs.label')
        out.append({'id': pid, 'pair': key, 'label': p['label']})
    parent = _clusters(vendors, [p['pair'] for p in out if p['label'] == 'same_supplier'])
    for p in out:
        if p['label'] == 'different_supplier' and _find(parent, p['pair'][0]) == _find(parent, p['pair'][1]):
            raise NumericalError('INCONSISTENT_LABELS', 'labelledPairs')
    return sorted(out, key=lambda p: p['id'])


def _predictions(vendors):
    """vendor -> slice-1 group memberships, and vendor -> baseline name key."""
    member = {}
    for g in vr._merge_candidates(vendors):
        for v in g['vendorIds']:
            member.setdefault(v, []).append(g)
    return member, {v: _name_key(vendors[v]['legalName']) for v in vendors}


def _score(pairs, vendors):
    member, names = _predictions(vendors)
    rows = []
    for p in pairs:
        a, b = p['pair']
        shared = [g for g in member.get(a, ()) if b in g['vendorIds']]
        rows.append({**p, 'predicted': {'slice1_candidate_groups': bool(shared),
                                        'exact_normalised_name_baseline': bool(names[a]) and names[a] == names[b]},
                     'matchedOn': sorted(g['matchedOn'] for g in shared),
                     'conflicts': sorted({g['conflict'] for g in shared if g['conflict']}),
                     'keys': {v: {'taxKey': _tax_key(vendors[v]['taxId']), 'nameCountryKey':
                                  vr._name_key(vendors[v]['legalName']) + '|' + vendors[v]['country'],
                                  'baselineNameKey': names[v]} for v in (a, b)}})
    results = {}
    for pol in POLICIES:
        tp, fm, mm, tn = [], [], [], []
        for r in rows:
            same, hit = r['label'] == 'same_supplier', r['predicted'][pol]
            (tp if same and hit else fm if hit else mm if same else tn).append(r)
        brief = [{'pairId': r['id'], 'vendorIds': list(r['pair']), 'label': r['label'], 'matchedOn': r['matchedOn'],
                  'conflicts': r['conflicts'], 'keys': r['keys']} for r in fm]
        missed = [{'pairId': r['id'], 'vendorIds': list(r['pair']), 'label': r['label'], 'keys': r['keys']} for r in mm]
        n_same, n_diff = len(tp) + len(mm), len(fm) + len(tn)
        results[pol] = {'truePositives': len(tp), 'falseMerges': len(fm), 'missedMerges': len(mm),
                        'trueNegatives': len(tn),
                        'precision': ratio(F(len(tp), len(tp) + len(fm))) if tp or fm else None,
                        'recall': ratio(F(len(tp), n_same)) if n_same else None,
                        'falseMergeRate': ratio(F(len(fm), n_diff)) if n_diff else None,
                        'falseMergeList': brief, 'missedMergeList': missed,
                        'truePositivePairIds': [r['id'] for r in tp],
                        'mergeAction': 'manual_review_no_auto_merge'}
    return rows, results


def _envelope(meta):
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'mergesApplied': 'none: candidate pairs are reported for manual review; records and spend are never merged',
            'thresholdSelection': 'none: both predictors are fixed declared rules; no threshold is tuned on labels',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}


def evaluate_identity_merges(c):
    """Pairwise precision/recall, false-merge and missed-merge lists for slice-1 groups and the name baseline."""
    fields(c, 'vendors labelledPairs requestedAssurance', 'vendorIdentityEval')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    vendors = vr._vendors(c['vendors'])
    pairs = _pairs(c['labelledPairs'], vendors)
    rows, results = _score(pairs, vendors)
    return {**_envelope(meta), 'sliceOneVersion': vr.VERSION, 'labelledPairs': len(rows),
            'labelCounts': {k: sum(r['label'] == k for r in rows) for k in PAIR_LABELS},
            'policies': results,
            'pairs': [{'pairId': r['id'], 'vendorIds': list(r['pair']), 'label': r['label'],
                       'predicted': r['predicted'], 'matchedOn': r['matchedOn'], 'conflicts': r['conflicts']}
                      for r in rows]}


def _outcome(result, policy):
    p = result['policies'][policy]
    detected = sorted(d['incidentId'] for d in p['incidents'] if d['detectedBeforeOccurrence'])
    return {'materialIncidents': p['materialIncidents'], 'missedMaterialIncidents': p['missedMaterialIncidents'],
            'missedIncidentIds': p['missedIncidentIds'], 'detectedIncidentIds': detected,
            'evaluatedIncidentIds': sorted(d['incidentId'] for d in p['incidents']),
            'alerts': p['alerts'], 'alertPrecision': p['alertPrecision']}


def replay_alias_incidents(c):
    """Slice-1 replay with incidents re-attributed per scenario; reports how missed merges change missed incidents."""
    fields(c, 'currency minorDigits ruleSet vendors evidence incidents checkpoints horizonDays labelledPairs '
              'requestedAssurance', 'vendorAliasReplay')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    vendors = vr._vendors(c['vendors'])
    vr._incidents(c['incidents'], vendors)  # slice-1 validation before any re-attribution
    pairs = _pairs(c['labelledPairs'], vendors)
    rows, scores = _score(pairs, vendors)
    confirmed = {'as_recorded': [],
                 'all_labelled_merges': [r['pair'] for r in rows if r['label'] == 'same_supplier']}
    for s, pol in SCENARIO_POLICY.items():
        confirmed[s] = [r['pair'] for r in rows if r['label'] == 'same_supplier' and r['predicted'][pol]]
    base = {k: c[k] for k in ('currency', 'minorDigits', 'ruleSet', 'vendors', 'evidence', 'checkpoints', 'horizonDays')}
    scenarios, canon_ref = {}, {}
    for s in SCENARIOS:
        parent = _clusters(vendors, confirmed[s])
        groups = {}
        for v in sorted(vendors):
            groups.setdefault(_find(parent, v), []).append(v)
        canon = {}
        for members in groups.values():
            approved = [v for v in members if vendors[v]['approved']]
            for v in members:
                canon[v] = (approved or members)[0]
        moved = []
        incidents = copy.deepcopy(c['incidents'])
        for x in incidents:
            if canon[x['vendorId']] != x['vendorId']:
                moved.append(x['id'])
                x['vendorId'] = canon[x['vendorId']]
        result = vr.replay_incidents({**copy.deepcopy(base), 'incidents': incidents, 'requestedAssurance': 'none'})
        if s == 'all_labelled_merges':
            canon_ref = canon
        scenarios[s] = {'confirmedPairs': sorted(r['id'] for r in rows if r['pair'] in set(confirmed[s])),
                        'clusters': sorted(m for m in groups.values() if len(m) > 1),
                        'reattributedIncidentIds': sorted(moved),
                        'policies': {p: _outcome(result, p) for p in ('model', 'incident_history_baseline')}}
    ref = scenarios['all_labelled_merges']['policies']['model']
    effect = {}
    for s, pol in SCENARIO_POLICY.items():
        got = scenarios[s]['policies']['model']
        lost = sorted(set(ref['detectedIncidentIds']) - set(got['detectedIncidentIds']))
        effect[pol] = {'scenario': s, 'missedMerges': scores[pol]['missedMerges'],
                       'incidentIdsLostToMissedMerges': lost,
                       'notEvaluatedUnderScenario': sorted(set(ref['evaluatedIncidentIds']) - set(got['evaluatedIncidentIds'])),
                       'missedMaterialIncidentsDelta': got['missedMaterialIncidents'] - ref['missedMaterialIncidents'],
                       'materialIncidentsDelta': got['materialIncidents'] - ref['materialIncidents']}
    alias = [{'incidentId': x['id'], 'recordedVendorId': x['vendorId'], 'canonicalVendorId': canon_ref[x['vendorId']],
              'severity': x['severity'], 'recordedVendorApproved': vendors[x['vendorId']]['approved']}
             for x in sorted(c['incidents'], key=lambda x: x['id']) if canon_ref[x['vendorId']] != x['vendorId']]
    return {**_envelope(meta), 'sliceOneVersion': vr.VERSION, 'scenarioKind': 'counterfactual_attribution_not_a_merge',
            'pairScores': {pol: {k: scores[pol][k] for k in ('truePositives', 'falseMerges', 'missedMerges',
                                                              'precision', 'recall')} for pol in POLICIES},
            'aliasIncidents': alias, 'scenarios': scenarios, 'missedMergeEffect': effect}
