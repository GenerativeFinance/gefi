"""Stateless synthetic registry revision/readback checks; no review or identity authority."""
from copy import deepcopy
import re
from .cash import day
from .reference_common import fields, identity, metadata
from .kyb_review_trace import build_kyb_review_trace

VERSION = 'kyb-registry-correction-1.0.0'
SCOPE = 'synthetic_registry_assertion_not_verified'


def fingerprint(payload):
    """Reuse existing model-local configuration serialization, with an explicit wrapper.

    This is not a new canonical wire encoding or authenticated registry signature.
    """
    return metadata({'requestedAssurance': 'none', 'payload': payload}, 'GF-M15', VERSION)['configurationSha256']


def _hash(value):
    if not isinstance(value, str) or not re.fullmatch('[a-f0-9]{64}', value):
        raise ValueError('snapshot_digest_required')
    return value


def registry_snapshot(source, configuration, parent_snapshot_id=None):
    fields(source, 'id documentId revision effectiveFrom availableOn scope', 'sourceVersion')
    for key in ('id', 'documentId', 'revision'):
        identity(source[key], 'sourceVersion.' + key)
    effective = day(source['effectiveFrom'], 'effectiveFrom')
    available = day(source['availableOn'], 'availableOn')
    cutoff = day(configuration['informationCutoff'], 'informationCutoff')
    as_of = day(configuration['asOfDate'], 'asOfDate')
    if source['scope'] != SCOPE:
        raise ValueError('synthetic_source_scope_required')
    if available > cutoff:
        raise ValueError('source_revision_not_available_at_cutoff')
    if effective > as_of:
        raise ValueError('source_revision_not_effective_at_asof')
    if parent_snapshot_id is not None:
        _hash(parent_snapshot_id)
    packet = build_kyb_review_trace(deepcopy(configuration))
    if packet['computationStatus'] != 'computed_provisional':
        raise ValueError('computed_reviewer_trace_required')
    body = {'modelVersion': VERSION, 'sourceVersion': deepcopy(source),
            'parentSnapshotId': parent_snapshot_id, 'configuration': deepcopy(configuration),
            'packet': packet, 'packetConfigurationSha256': fingerprint(packet),
            'scope': 'public_synthetic_snapshot_not_authorized_registry_or_review'}
    return {**body, 'snapshotId': fingerprint(body)}


def validate_registry_snapshot(snapshot):
    fields(snapshot, 'modelVersion sourceVersion parentSnapshotId configuration packet packetConfigurationSha256 scope snapshotId', 'snapshot')
    rebuilt = registry_snapshot(snapshot['sourceVersion'], snapshot['configuration'], snapshot['parentSnapshotId'])
    if snapshot != rebuilt:
        raise ValueError('registry_snapshot_does_not_replay')
    return rebuilt


def replay_investigation_reference(snapshot, annotation):
    """An illustrative review reference must stay on its exact historical source/packet.

    No human review is performed or inferred; original packet remains unreviewed.
    A production owner must authorize and durably bind actual review records.
    """
    snapshot = validate_registry_snapshot(snapshot)
    fields(annotation, 'id sourceVersionId snapshotId packetConfigurationSha256 recordedOn scope finding', 'annotation')
    identity(annotation['id'], 'annotation.id')
    if annotation['scope'] != 'synthetic_fixture_annotation_not_human_review' or annotation['finding'] != 'unresolved_ownership_requires_follow_up':
        raise ValueError('synthetic_follow_up_reference_required')
    if annotation['sourceVersionId'] != snapshot['sourceVersion']['id'] or annotation['snapshotId'] != snapshot['snapshotId'] or annotation['packetConfigurationSha256'] != snapshot['packetConfigurationSha256']:
        raise ValueError('investigation_reference_source_mismatch')
    if day(annotation['recordedOn'], 'recordedOn') < day(snapshot['sourceVersion']['availableOn'], 'availableOn'):
        raise ValueError('investigation_precedes_available_source')
    return {'annotation': deepcopy(annotation), 'sourceVersion': snapshot['sourceVersion'],
            'snapshotId': snapshot['snapshotId'], 'packet': snapshot['packet'],
            'applicability': 'exact_historical_snapshot_only_not_current_approval'}


def _membership(snapshot, record_id):
    group = next((e['memberRecordIds'] for e in snapshot['packet']['relevantEntities'] if record_id in e['memberRecordIds']), None)
    if group is None:
        raise ValueError('correction_record_not_in_investigated_chain')
    return sorted(group)


def compare_registry_correction(before, after, correction, earlier_annotation):
    before, after = validate_registry_snapshot(before), validate_registry_snapshot(after)
    old_readback = replay_investigation_reference(before, earlier_annotation)
    fields(correction, 'id kind recordIds sourceVersionId effectiveFrom availableOn', 'correction')
    identity(correction['id'], 'correction.id')
    if correction['kind'] not in ('link', 'split'):
        raise ValueError('unsupported_correction_kind')
    ids = correction['recordIds']
    if not isinstance(ids, list) or len(ids) != 2:
        raise ValueError('two_distinct_existing_record_anchors_required')
    for rid in ids:
        identity(rid, 'recordIds')
    if len(set(ids)) != 2:
        raise ValueError('two_distinct_existing_record_anchors_required')
    a, b = before['sourceVersion'], after['sourceVersion']
    if after['parentSnapshotId'] != before['snapshotId'] or a['documentId'] != b['documentId'] or a['id'] == b['id'] or a['revision'] == b['revision'] or b['availableOn'] <= a['availableOn']:
        raise ValueError('registry_revision_chain_mismatch')
    if any(correction[k] != b[k] for k in ('effectiveFrom', 'availableOn')) or correction['sourceVersionId'] != b['id']:
        raise ValueError('correction_source_context_mismatch')
    old_groups = [_membership(before, rid) for rid in ids]
    new_groups = [_membership(after, rid) for rid in ids]
    linked_before, linked_after = old_groups[0] == old_groups[1], new_groups[0] == new_groups[1]
    if (correction['kind'] == 'link' and (linked_before or not linked_after)) or (correction['kind'] == 'split' and (not linked_before or linked_after)):
        raise ValueError('correction_kind_membership_mismatch')
    return {'modelVersion': VERSION, 'correction': deepcopy(correction),
            'beforeSnapshotId': before['snapshotId'], 'afterSnapshotId': after['snapshotId'],
            'recordMembershipChanges': [{'recordId': rid, 'beforeMembers': old_groups[i], 'afterMembers': new_groups[i]} for i, rid in enumerate(ids)],
            'earlierInvestigationReadback': old_readback, 'earlierReferenceApplicability': 'historical_only',
            'newVersionReviewStatus': after['packet']['reviewStatus'], 'requiresIndependentNewReview': True,
            'newUnresolvedEvidence': {key: deepcopy(after['packet'][key]) for key in ('numericCoverageStatus', 'reviewCoverageStatus', 'blockingReasons', 'arithmeticUnattributedShare', 'unresolvedIdentityExposureShare', 'unresolvedNodes', 'competingMatches', 'consolidatedEdges', 'ownershipEvidence')},
            'overallKYBAssessment': 'not_assessed',
            'limitations': ['Supplied source revision/effective dates are not authenticated registry/legal facts.',
                            'Illustrative investigation annotations are not completed human reviews or approvals.',
                            'Two existing record anchors only; no persistent ledger or production source fetch.',
                            'Current authorization, durable review/receipt admission and expert adjudication remain owner requirements.']}
