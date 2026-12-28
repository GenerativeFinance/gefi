"""GF-M15 source freshness 1.1.0: a stale record that kept two records apart can no longer make coverage complete.

kyb-graph refuses to merge records with conflicting registry identifiers. When the record holding one of them is stale,
1.0.0 removes it, the other two merge, and incomplete ownership coverage can become complete. That breaks its own rule
that unknown evidence never becomes a clean result. This version calls 1.0.0 unchanged, lists such merges and applies the
stale guard when one is on the subject's ownership chain.
"""
from __future__ import annotations

from . import kyb_graph as graph
from . import kyb_source_freshness as v100

VERSION = 'kyb-source-freshness-1.1.0'
MERGE_RULE = ('a fresh-run entity whose records belonged to two or more baseline entities is listed. When it is the subject '
              'or an owner in the fresh run, the stale guard applies')
OUTCOMES = {'none_at_threshold_coverage_complete': 'undetermined', 'identified': 'identified_coverage_incomplete'}


def _entities(c, records, edges):
    out = graph.analyse_kyb_graph({**{k: c[k] for k in v100.GRAPH_FIELDS}, 'records': records, 'ownershipEdges': edges,
                                   'requestedAssurance': 'none'})
    return {record: e['entityId'] for e in out['entities'] for record in e['memberRecordIds']}


def _correct(c, out):
    """Add the merges that removing stale records allowed, and guard the result when one matters."""
    merges, fresh = [], out['freshAnalysis']
    if fresh is not None and out['counts']['stale']:
        stale = {r['recordId'] for r in out['records'] if r['status'] == 'stale'}
        dropped = {e['edgeId'] for e in out['excludedEdges']}
        before = _entities(c, c['records'], c['ownershipEdges'])
        after = _entities(c, [r for r in c['records'] if r['id'] not in stale],
                          [e for e in c['ownershipEdges'] if e['id'] not in dropped])
        chain = {fresh['subjectEntityId']} | {o['entityId'] for o in fresh['owners']}
        members = {}
        for record, entity in after.items():
            members.setdefault(entity, []).append(record)
        for entity, records in sorted(members.items()):
            baseline = sorted({before[r] for r in records})
            if len(baseline) > 1:
                merges.append({'entityId': entity, 'memberRecordIds': sorted(records), 'baselineEntityIds': baseline,
                               'onSubjectChain': entity in chain})
    out = {**out, 'mergesAfterStaleRemoval': merges}
    if any(m['onSubjectChain'] for m in merges):
        out['staleGuardApplied'] = True
        if out['coverageStatus'] == 'complete':
            out['coverageStatus'] = 'incomplete_stale_evidence_excluded'
        out['beneficialOwnerOutcome'] = OUTCOMES.get(out['beneficialOwnerOutcome'], out['beneficialOwnerOutcome'])
    return out


def _rules(out):
    return {**out['rules'], 'mergesAfterStaleRemoval': MERGE_RULE}


def assess_source_freshness_110(c):
    out = {**v100.assess_source_freshness(c), 'modelVersion': VERSION}
    return out if out['computationStatus'] == 'blocked' else {**_correct(c, out), 'rules': _rules(out)}


def evaluate_freshness_cases_110(c):
    out = {**v100.evaluate_freshness_cases(c), 'modelVersion': VERSION}
    if out['computationStatus'] == 'blocked':
        return out
    analyses = {k['caseId']: k['analysis'] for k in c['cases']}
    rows = []
    for row in out['cases']:
        fixed = _correct(analyses[row['caseId']], v100.assess_source_freshness(analyses[row['caseId']]))
        rows.append({**row, 'predictedClean': fixed['coverageStatus'] == 'complete', 'coverageStatus': fixed['coverageStatus'],
                     'staleGuardApplied': fixed['staleGuardApplied']})
    not_clean = [r for r in rows if not r['label']]
    agree, false_clean = sum(r['predictedClean'] == r['label'] for r in rows), sum(r['predictedClean'] for r in not_clean)
    model = {'agreement': agree, 'agreementRate': v100._rate(agree, len(rows)), 'falseClean': false_clean,
             'falseCleanRateOnLabelledNotClean': v100._rate(false_clean, len(not_clean)),
             'predictedClean': sum(r['predictedClean'] for r in rows)}
    return {**out, 'rules': _rules(out), 'cases': rows, 'model': model}
