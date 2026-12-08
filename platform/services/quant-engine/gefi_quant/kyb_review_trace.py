"""Evidence-bound research review projection; never a completed KYB/legal decision."""
from copy import deepcopy

from .reference_common import metadata
from . import kyb_graph as graph
from . import kyb_source_freshness as freshness

VERSION = 'kyb-review-trace-1.0.0'


def build_kyb_review_trace(c):
    """Keep exact paths, source conflicts, uncertainty and record freshness inspectable.

    Numeric coverage and review coverage are different: an assumed same-name merge
    can numerically attribute 100% without resolving who the person actually is.
    This local projection neither changes the accepted resolver nor authenticates
    the supplied records. It must be adopted through the authorized shared API.
    """
    fresh = freshness.assess_source_freshness(c)
    if fresh['computationStatus'] != 'computed_provisional':
        return fresh
    stale = {r['recordId'] for r in fresh['records'] if r['status'] == 'stale'}
    analysis = None
    if c['subject'] not in stale:
        cfg = {k: deepcopy(c[k]) for k in freshness.GRAPH_FIELDS}
        cfg['records'] = [r for r in cfg['records'] if r['id'] not in stale]
        cfg['ownershipEdges'] = [e for e in cfg['ownershipEdges'] if e['owner'] not in stale and e['owned'] not in stale]
        analysis = graph.analyse_kyb_graph({**cfg, 'requestedAssurance': 'none'})
    blockers = set()
    numeric = fresh['coverageStatus']
    if numeric != 'complete':
        blockers.add('ownership_' + numeric)
    if fresh['staleGuardApplied']:
        blockers.add('stale_chain_evidence')
    entities = {} if analysis is None else {e['entityId']: e for e in analysis['entities']}
    chain = set() if analysis is None else {analysis['subjectEntityId']} | {o['entityId'] for o in analysis['owners']}
    chain_records = {m for eid in chain for m in entities[eid]['memberRecordIds']}
    candidates = []
    if analysis is not None:
        for cand in analysis['matchCandidates']:
            if not ({cand['recordA'], cand['recordB']} & chain_records):
                continue
            candidates.append(deepcopy(cand))
            if cand['decision'] == 'review':
                blockers.add('unresolved_identity_match')
            if cand['mergeOutcome'] == 'refused_transitive_identifier_conflict':
                blockers.add('unresolved_identifier_conflict')
        if any(m['rule'] != 'registry_identifier_equal' for eid in chain for m in entities[eid]['mergeEvidence']):
            blockers.add('name_only_entity_merge')
    records = {r['id']: r for r in c['records']}
    edge_by_id = {e['id']: e for e in c['ownershipEdges']}
    consolidated = {} if analysis is None else {(e['owner'], e['owned']): e for e in analysis['consolidatedEdges']}
    owners = []
    for owner in ([] if analysis is None else analysis['owners']):
        paths = None
        if owner['paths'] is not None:
            paths = []
            for path in owner['paths']:
                hops = []
                for a, b in zip(path['entities'], path['entities'][1:]):
                    edge = consolidated[(a, b)]
                    hops.append({'ownerEntityId': a, 'ownedEntityId': b, 'declaredShare': deepcopy(edge['share']),
                                 'evidence': [deepcopy(edge_by_id[i]) for i in edge['evidenceEdgeIds']]})
                paths.append({'entities': list(path['entities']), 'share': deepcopy(path['share']), 'hops': hops,
                              'entityRecordIds': [list(entities[eid]['memberRecordIds']) for eid in path['entities']]})
        owners.append({'entityId': owner['entityId'], 'type': owner['type'], 'status': owner['status'],
                       'declaredDirectShare': deepcopy(owner['directShare']),
                       'effectiveEconomicInterest': deepcopy(owner['effectiveOwnership']), 'paths': paths})
    ownership_evidence = []
    for edge in sorted(c['ownershipEdges'], key=lambda e: e['id']):
        if edge['observedDate'] > c['informationCutoff']:
            availability = 'withheld_after_cutoff'
        elif any(records[r]['observedDate'] > c['informationCutoff'] for r in (edge['owner'], edge['owned'])):
            availability = 'references_withheld_record'
        elif {edge['owner'], edge['owned']} & stale:
            availability = 'references_stale_record'
        else:
            availability = 'fresh_graph_unavailable' if analysis is None else 'included_in_fresh_graph'
        ownership_evidence.append({**deepcopy(edge), 'availability': availability})
    source_rows = [{**deepcopy(r), 'declaredName': records[r['recordId']]['name'],
                    'declaredJurisdiction': records[r['recordId']]['jurisdiction'],
                    'declaredRegistryId': records[r['recordId']]['registryId']} for r in fresh['records']]
    return {**metadata(c, 'GF-M15', VERSION), 'computationStatus': 'computed_provisional',
            'producerVersions': {'graph': graph.VERSION, 'freshness': freshness.VERSION},
            'freshnessConfigurationSha256': fresh['configurationSha256'],
            'freshGraphConfigurationSha256': None if analysis is None else analysis['configurationSha256'],
            'informationCutoff': c['informationCutoff'], 'asOfDate': c['asOfDate'], 'subjectRecordId': c['subject'],
            'beneficialOwnerPolicy': deepcopy(c['beneficialOwnerPolicy']),
            'numericCoverageStatus': numeric,
            'reviewCoverageStatus': 'undetermined' if analysis is None else 'incomplete' if blockers else 'complete',
            'coverageMeaning': 'enumerated supplied ownership paths and unresolved identity evidence; not verified KYB',
            'blockingReasons': sorted(blockers), 'reviewStatus': 'unreviewed', 'overallKYBAssessment': 'not_assessed',
            'registryOperatingState': 'not_available_in_record_schema', 'screeningStatus': 'not_assessed',
            'sourceFreshness': source_rows, 'freshnessByRegistry': deepcopy(fresh['byRegistry']),
            'excludedEdges': deepcopy(fresh['excludedEdges']),
            'withheld': None if analysis is None else deepcopy(analysis['withheld']),
            'relevantEntities': [deepcopy(entities[eid]) for eid in sorted(chain)],
            'competingMatches': candidates, 'owners': owners, 'ownershipEvidence': ownership_evidence,
            'cycles': [] if analysis is None else deepcopy(analysis['cycles']),
            'consolidatedEdges': [] if analysis is None else deepcopy(analysis['consolidatedEdges']),
            'unresolvedNodes': [] if analysis is None else deepcopy(analysis['unresolvedNodes']),
            'beneficialOwners': [] if analysis is None else deepcopy(analysis['beneficialOwners']),
            'beneficialOwnerOutcome': fresh['beneficialOwnerOutcome'],
            'arithmeticUnattributedShare': deepcopy(fresh['unresolvedExposure']['freshOnly']),
            'unresolvedIdentityExposureShare': None,  # Never convert identity uncertainty into numeric zero.
            'controlIndicators': [] if analysis is None else deepcopy(analysis['controlIndicators']),
            'controlAssessment': 'not_assessed', 'edgeFreshnessPolicy': 'not_defined_cutoff_only',
            'units': {'shares': 'exact fractions of subject equity; not voting/control or identity probabilities',
                      'sourceAge': 'calendar days at asOfDate; freshness applies to records only'},
            'limitations': [fresh['limitations'], 'Reviewer coverage is not registry, legal or screening approval.',
                            'Match scores are declared token rules, not calibrated confidence.',
                            'No human review or authorization is performed by this local projection.']}


def validate_kyb_review_trace(c, result):
    """Reject stale/substituted research readbacks against the exact selected input."""
    if result != build_kyb_review_trace(c):
        raise ValueError('KYB reviewer trace does not match selected configuration and source evidence')
