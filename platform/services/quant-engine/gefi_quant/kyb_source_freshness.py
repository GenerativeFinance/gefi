"""GF-M15 slice 3: registry source freshness, stale-record exclusion and recomputed unresolved exposure.

Research reference only. Extends `kyb-graph-1.0.0` (unchanged), whose entity resolution and exact
ownership traversal are reused as-is. Every registry record gets an age at a declared as-of date,
judged against a caller-declared per-registry maximum age. Stale records are never treated as current:
they and every ownership or control edge touching them are excluded, the slice-1 analysis is rerun on
the fresh evidence only, and the unresolved-exposure share is recomputed. Exclusion can only add
unknown exposure: when a stale-excluded shareholding edge pointed into the subject's ownership chain,
the result is never reported as complete coverage, whatever the fresh-only arithmetic says.
Freshness and coverage are reported by registry. An evaluation helper scores the clean/not-clean
coverage call against caller labels, with the freshness-ignoring slice-1 analysis as baseline.
"""
from fractions import Fraction as F
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from . import kyb_graph as s1

VERSION = 'kyb-source-freshness-1.0.0'
MAX_POLICIES = 100
MAX_CASES = 200
MAX_AGE_DAYS = 36600
GRAPH_FIELDS = ('informationCutoff', 'matchRules', 'records', 'ownershipEdges', 'subject', 'beneficialOwnerPolicy')
UNITS = {**s1.UNITS, 'ageDays': 'integer calendar days from observedDate to asOfDate',
         'maxAgeDays': 'integer calendar days, caller-declared per registry',
         'freshShare': 'fresh records / (fresh + stale) records (exact ratio); null when the denominator is 0',
         'rates': 'fraction of scored cases (exact ratio); null when the denominator is 0'}
RULES = {
    'graphReuse': 'kyb-graph-1.0.0 unchanged: the baseline run uses every record; the fresh run uses fresh records '
                  'and edges not touching a stale record',
    'asOf': 'asOfDate >= informationCutoff, else AS_OF_BEFORE_CUTOFF',
    'freshnessPolicy': 'one maxAgeDays per registry (registry null = records without a registry); every registry '
                       'present among the records must have a policy, else MISSING_FRESHNESS_POLICY',
    'recordStatus': 'observedDate > informationCutoff -> withheld_after_cutoff (slice-1 point in time, no age); '
                    'else ageDays = asOfDate - observedDate; ageDays > maxAgeDays -> stale; else fresh (age equal to '
                    'the maximum is fresh)',
    'staleExclusion': 'stale records are removed from the fresh run; every ownership or control edge with a stale '
                      'owner or owned record is excluded and listed (references_stale_record); stale evidence is '
                      'never treated as current',
    'subjectStale': 'a stale subject record -> no fresh analysis; coverage undetermined_subject_stale, exposure null, '
                    'beneficial-owner outcome undetermined',
    'unresolvedExposure': 'recomputed by kyb-graph-1.0.0 on the fresh run; freshMinusBaseline when both are computed',
    'staleGuard': 'an excluded shareholding edge is relevant when its owned record maps (baseline resolution) to the '
                  'subject or a baseline owner of it. Any relevant exclusion: coverage complete -> '
                  'incomplete_stale_evidence_excluded; outcome none_at_threshold_coverage_complete -> undetermined; '
                  'identified -> identified_coverage_incomplete. Unknown evidence never becomes a clean result',
    'byRegistry': 'per declared registry: record counts by status, fresh share, oldest/newest age, excluded edges, '
                  'and coverage = fresh records among baseline subject-chain records',
    'cleanCall': 'clean = coverageStatus complete (fresh run after the stale guard); baseline clean = slice-1 '
                 'coverageStatus complete ignoring freshness',
    'evaluationPointInTime': 'a label with labelledDate after its case asOfDate is withheld and counted',
    'falseClean': 'predicted clean while the label says not clean'}
LIMITATIONS = (s1.LIMITATIONS + ' Maximum ages are caller-declared synthetic policy, not any registry\'s or '
               'jurisdiction\'s requirement. Freshness is judged per registry record only; edges have no separate '
               'age policy beyond their slice-1 cutoff. Labels are caller-supplied and describe those fixtures only.')


def _err(code, field):
    raise NumericalError(code, field)


def _policies(rows, registries):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_POLICIES:
        _err('FRESHNESS_POLICY_COUNT', 'freshnessPolicy')
    out = {}
    for i, p in enumerate(rows):
        f = f'freshnessPolicy[{i}]'
        fields(p, 'registry maxAgeDays', f)
        reg = None if p['registry'] is None else identity(p['registry'], f + '.registry')
        if reg in out:
            _err('DUPLICATE_FRESHNESS_POLICY', f + '.registry')
        out[reg] = integer(p['maxAgeDays'], 0, MAX_AGE_DAYS, f + '.maxAgeDays')
    for reg in registries:
        if reg not in out:
            _err('MISSING_FRESHNESS_POLICY', 'freshnessPolicy.' + str(reg))
    return out


def _regkey(reg):
    return (reg is not None, reg or '')


def _assess(c):
    fields(c, 'asOfDate freshnessPolicy ' + ' '.join(GRAPH_FIELDS) + ' requestedAssurance', 'kybSourceFreshness')
    graph = {k: c[k] for k in GRAPH_FIELDS}
    base = s1.analyse_kyb_graph({**graph, 'requestedAssurance': 'none'})
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    as_of = day(c['asOfDate'], 'asOfDate')
    if as_of < cutoff:
        _err('AS_OF_BEFORE_CUTOFF', 'asOfDate')
    policy = _policies(c['freshnessPolicy'], {r['registry'] for r in c['records']})
    records = []
    for r in sorted(c['records'], key=lambda r: r['id']):
        observed = day(r['observedDate'], 'records.observedDate')
        row = {'recordId': r['id'], 'type': r['type'], 'registry': r['registry'], 'sourceId': r['sourceId'],
               'observedDate': r['observedDate'], 'maxAgeDays': policy[r['registry']], 'ageDays': None}
        if observed > cutoff:
            row['status'] = 'withheld_after_cutoff'
        else:
            row['ageDays'] = (as_of - observed).days
            row['status'] = 'stale' if row['ageDays'] > row['maxAgeDays'] else 'fresh'
        records.append(row)
    stale = {r['recordId'] for r in records if r['status'] == 'stale'}
    withheld = {r['recordId'] for r in records if r['status'] == 'withheld_after_cutoff'}
    of = {m: e['entityId'] for e in base['entities'] for m in e['memberRecordIds']}
    chain = {base['subjectEntityId']} | {o['entityId'] for o in base['owners']}
    excluded, kept = [], []
    for e in c['ownershipEdges']:
        touched = sorted({e['owner'], e['owned']} & stale)
        if not touched:
            kept.append(e)
            continue
        current = day(e['observedDate'], 'ownershipEdges.observedDate') <= cutoff and not ({e['owner'], e['owned']} & withheld)
        excluded.append({'edgeId': e['id'], 'kind': e['kind'], 'owner': e['owner'], 'owned': e['owned'],
                         'staleRecords': touched, 'reason': 'references_stale_record',
                         'relevantToSubjectChain': bool(current and e['kind'] == 'shareholding' and of[e['owned']] in chain)})
    excluded.sort(key=lambda x: x['edgeId'])
    guard = any(x['relevantToSubjectChain'] for x in excluded)
    fresh = None
    if c['subject'] in stale:
        coverage, exposure, outcome = 'undetermined_subject_stale', None, 'undetermined'
    else:
        fresh = s1.analyse_kyb_graph({**graph, 'records': [r for r in c['records'] if r['id'] not in stale],
                                      'ownershipEdges': kept, 'requestedAssurance': 'none'})
        coverage, outcome = fresh['coverageStatus'], fresh['beneficialOwnerOutcome']
        exposure = fresh['unresolvedExposureShare']
        if guard:
            coverage = 'incomplete_stale_evidence_excluded' if coverage == 'complete' else coverage
            outcome = {'none_at_threshold_coverage_complete': 'undetermined',
                       'identified': 'identified_coverage_incomplete'}.get(outcome, outcome)
    b_exp = base['unresolvedExposureShare']
    diff = None
    if exposure is not None and b_exp is not None:
        diff = ratio(F(int(exposure['numerator']), int(exposure['denominator'])) -
                     F(int(b_exp['numerator']), int(b_exp['denominator'])))
    by_registry = []
    for reg in sorted(policy, key=_regkey):
        rows = [r for r in records if r['registry'] == reg]
        ages = [r['ageDays'] for r in rows if r['ageDays'] is not None]
        n_fresh, n_stale = sum(r['status'] == 'fresh' for r in rows), sum(r['status'] == 'stale' for r in rows)
        relevant = [r for r in rows if r['status'] != 'withheld_after_cutoff' and of[r['recordId']] in chain]
        rel_fresh = sum(r['status'] == 'fresh' for r in relevant)
        ids = {r['recordId'] for r in rows}
        by_registry.append({'registry': reg, 'maxAgeDays': policy[reg], 'records': len(rows), 'fresh': n_fresh,
                            'stale': n_stale, 'withheldAfterCutoff': len(rows) - n_fresh - n_stale,
                            'freshShare': ratio(F(n_fresh, n_fresh + n_stale)) if n_fresh + n_stale else None,
                            'oldestAgeDays': max(ages) if ages else None, 'newestAgeDays': min(ages) if ages else None,
                            'staleRecordIds': sorted(r['recordId'] for r in rows if r['status'] == 'stale'),
                            'excludedEdges': sum(bool(ids & set(x['staleRecords'])) for x in excluded),
                            'subjectChainRecords': len(relevant), 'subjectChainFresh': rel_fresh,
                            'subjectChainFreshShare': ratio(F(rel_fresh, len(relevant))) if relevant else None})
    return {'asOfDate': c['asOfDate'], 'informationCutoff': c['informationCutoff'], 'records': records,
            'byRegistry': by_registry,
            'counts': {'records': len(records), 'fresh': sum(r['status'] == 'fresh' for r in records),
                       'stale': len(stale), 'withheldAfterCutoff': len(withheld), 'excludedEdges': len(excluded),
                       'relevantExcludedEdges': sum(x['relevantToSubjectChain'] for x in excluded)},
            'excludedEdges': excluded, 'staleGuardApplied': guard,
            'coverageStatus': coverage, 'beneficialOwnerOutcome': outcome,
            'unresolvedExposure': {'freshOnly': exposure, 'baselineIgnoringFreshness': b_exp, 'freshMinusBaseline': diff},
            'baseline': {'rule': 'kyb-graph-1.0.0 on every record, freshness ignored',
                         'coverageStatus': base['coverageStatus'], 'beneficialOwnerOutcome': base['beneficialOwnerOutcome']},
            'freshAnalysis': None if fresh is None else
            {k: fresh[k] for k in ('subjectEntityId', 'owners', 'unresolvedNodes', 'cycles', 'beneficialOwners',
                                   'controlIndicators', 'coverageStatus', 'beneficialOwnerOutcome')}}


def assess_source_freshness(c):
    """Age every registry record, exclude stale evidence and recompute ownership coverage and unresolved exposure."""
    fields(c, 'asOfDate freshnessPolicy ' + ' '.join(GRAPH_FIELDS) + ' requestedAssurance', 'kybSourceFreshness')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'slice1Version': s1.VERSION, **_assess(c),
            'notClaimed': 'no registry lookup, identity authentication, legal ownership conclusion or screening result'}


def _rate(num, den):
    return ratio(F(num, den)) if den else None


def evaluate_freshness_cases(c):
    """Clean/not-clean coverage calls vs caller labels: freshness-aware model vs freshness-ignoring baseline."""
    fields(c, 'cases requestedAssurance', 'freshnessEvaluation')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= MAX_CASES:
        _err('CASE_COUNT', 'cases')
    rows, seen, withheld, pooled = [], set(), [], {}
    for i, k in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(k, 'caseId analysis label', f)
        cid = identity(k['caseId'], f + '.caseId')
        if cid in seen:
            _err('DUPLICATE_CASE_ID', 'cases.caseId')
        seen.add(cid)
        if not isinstance(k['analysis'], dict) or k['analysis'].get('requestedAssurance') != 'none':
            _err('ASSURANCE_POLICY', f + '.analysis.requestedAssurance')
        fields(k['label'], 'cleanCoverage labelledDate reviewerId', f + '.label')
        if type(k['label']['cleanCoverage']) is not bool:
            _err('INVALID_FLAG', f + '.label.cleanCoverage')
        identity(k['label']['reviewerId'], f + '.label.reviewerId')
        labelled = day(k['label']['labelledDate'], f + '.label.labelledDate')
        r = _assess(k['analysis'])
        for reg in r['byRegistry']:
            p = pooled.setdefault(reg['registry'], {'fresh': 0, 'stale': 0, 'withheldAfterCutoff': 0})
            for key in p:
                p[key] += reg[key]
        if labelled > day(k['analysis']['asOfDate'], f + '.analysis.asOfDate'):
            withheld.append(cid)
            continue
        rows.append({'caseId': cid, 'label': k['label']['cleanCoverage'],
                     'predictedClean': r['coverageStatus'] == 'complete',
                     'baselineClean': r['baseline']['coverageStatus'] == 'complete',
                     'coverageStatus': r['coverageStatus'], 'baselineCoverageStatus': r['baseline']['coverageStatus'],
                     'staleRecords': r['counts']['stale'], 'staleGuardApplied': r['staleGuardApplied']})
    rows.sort(key=lambda x: x['caseId'])
    n, not_clean = len(rows), [x for x in rows if not x['label']]

    def score(key):
        return {'agreement': sum(x[key] == x['label'] for x in rows), 'agreementRate': _rate(sum(x[key] == x['label']
                                                                                                for x in rows), n),
                'falseClean': sum(x[key] for x in not_clean),
                'falseCleanRateOnLabelledNotClean': _rate(sum(x[key] for x in not_clean), len(not_clean)),
                'predictedClean': sum(x[key] for x in rows)}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'slice1Version': s1.VERSION, 'scoredCases': n,
            'withheldLabelCaseIds': sorted(withheld), 'withheldLabelCount': len(withheld), 'cases': rows,
            'model': score('predictedClean'), 'baseline': {'rule': RULES['cleanCall'], **score('baselineClean')},
            'freshnessByRegistryPooled': [{'registry': reg, **p,
                                           'freshShare': _rate(p['fresh'], p['fresh'] + p['stale'])}
                                          for reg, p in sorted(pooled.items(), key=lambda t: _regkey(t[0]))],
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'agreement with caller labels on synthetic fixtures; not evidence of production coverage'}
