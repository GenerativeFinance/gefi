"""The declaration of wallet-risk-1.1.0 (#197). The earlier version has none, so this one is complete in itself.

Run from anywhere: python3 platform/services/quant-engine/tests/build_wallet_risk_110_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import DATE, DRAFT, NULL, REPRESENTATION, pin, record, text  # noqa: E402
from build_owner_decision_declarations import ACCOUNTABILITY  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import wallet_risk_110  # noqa: E402
from gefi_quant.wallet_risk import BASES, CATEGORIES, CHAINS, HEURISTICS, MAX_EXPANSIONS  # noqa: E402

VERSION = wallet_risk_110.VERSION
STUDY = 'services/quant-engine/tests/reference_studies/wallet-risk-110-2026-12-29-inputs.json'

LABEL = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
ADDRESS = {'type': 'string', 'pattern': '^(0x[0-9a-f]{40}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|bc1[02-9ac-hj-np-z]{8,87})$'}
# Mixed letter case passes here, because the producer then says why it refuses the address.
SUPPLIED = {**ADDRESS, 'pattern': ADDRESS['pattern'].replace('0-9a-f', '0-9a-fA-F')}
AMOUNT = {'type': 'string', 'pattern': '^(0|[1-9][0-9]{0,77})$'}
TOTAL = {'type': 'string', 'pattern': '^(0|[1-9][0-9]{0,99})$'}
DIGEST = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
CODE = {'type': 'string', 'pattern': '^[A-Z_]{3,120}$'}
CHAIN, CATEGORY, BASIS, HEURISTIC = ({'enum': list(values)} for values in (CHAINS, CATEGORIES, BASES, HEURISTICS))
FLAG = {'type': 'boolean'}


def whole(low, high):
    return {'type': 'integer', 'minimum': low, 'maximum': high}


def either(*forms):
    return {'oneOf': list(forms)}


def rows(items, low, high):
    return {'type': 'array', 'minItems': low, 'maxItems': high, 'items': items}


BLOCK, PPM, DAYS = whole(0, 10 ** 12), whole(0, 1_000_000), whole(-4_000_000, 4_000_000)
TRANSFER = {'id': LABEL, 'from': SUPPLIED, 'to': SUPPLIED, 'amountBaseUnits': AMOUNT, 'blockNumber': BLOCK, 'blockHash': DIGEST}
MARK = {'labelId': LABEL, 'chain': CHAIN, 'category': CATEGORY, 'sourceId': LABEL, 'observedOn': DATE}
ASSET = record({'symbol': {'type': 'string', 'pattern': '^[A-Z0-9]{2,11}$'}, 'decimals': whole(0, 36)})
INPUT = record({
    'chain': CHAIN, 'subjectAddress': SUPPLIED, 'asset': ASSET, 'asOfDate': DATE,
    'blockRange': record({'fromBlock': BLOCK, 'toBlock': BLOCK}), 'finality': record({'headBlock': BLOCK, 'confirmations': whole(1, 10_000)}),
    'canonicalBlocks': {'type': 'object', 'additionalProperties': False, 'maxProperties': 5000, 'patternProperties': {'^(0|[1-9][0-9]{0,11})$': DIGEST}},
    'transfers': rows(either(record({**TRANSFER, 'kind': {'const': 'transfer'}, 'counterpartChain': NULL}), record({**TRANSFER, 'kind': {'enum': ['bridge_in', 'bridge_out']}, 'counterpartChain': CHAIN})), 0, 2000),
    'labels': rows(either(
        record({**MARK, 'target': record({'type': {'const': 'address'}, 'value': SUPPLIED}), 'basis': {'enum': ['verified_identity', 'observed_attribution']}}),
        record({**MARK, 'target': record({'type': {'const': 'cluster'}, 'value': LABEL}), 'basis': {'const': 'inferred_cluster'}})), 0, 500),
    'clusters': rows(record({'clusterId': LABEL, 'chain': CHAIN, 'members': {**rows(SUPPLIED, 1, 500), 'uniqueItems': True}, 'heuristic': HEURISTIC, 'confidencePpm': PPM, 'sourceId': LABEL, 'observedOn': DATE}), 0, 200),
    'retractions': rows(record({'labelId': LABEL, 'retractedOn': DATE, 'sourceId': LABEL, 'rationale': {'type': 'string', 'minLength': 1, 'maxLength': 2048}}), 0, 500),
    'policy': record({'maxHops': whole(1, 4), 'dustThresholdBaseUnits': AMOUNT, 'maxLabelAgeDays': whole(0, 3650), 'minClusterConfidencePpm': PPM}),
    'requestedAssurance': {'enum': ['none', 'proof_required']}})

META = {'model': {'const': 'GF-M85'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': DIGEST, 'experimentStatus': {'const': 'not_run'},
        'assurance': {'const': 'unsupported_complete_workload'}, 'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
HOPS = whole(1, 4)
SEEN = {'labelId': LABEL, 'category': CATEGORY, 'sourceId': LABEL, 'observedOn': DATE, 'ageDays': whole(0, 3650)}
ATTRIBUTION = either(
    record({**SEEN, 'basis': {'enum': ['verified_identity', 'observed_attribution']}, 'clusterId': NULL, 'clusterHeuristic': NULL, 'clusterConfidencePpm': NULL}),
    record({**SEEN, 'basis': {'const': 'inferred_cluster'}, 'clusterId': LABEL, 'clusterHeuristic': HEURISTIC, 'clusterConfidencePpm': PPM}))
SIDE = record({'directTransferCount': whole(0, 2000), 'directObservedBaseUnitsByAttributionBasis': record({basis: TOTAL for basis in BASES}), 'nearestHops': either(HOPS, NULL),
               'indirectLargestSinglePathUpperBoundBaseUnits': AMOUNT,
               'sources': rows(record({'counterparty': ADDRESS, 'minimumHops': HOPS, 'evidencePath': rows(LABEL, 1, 4), 'evidencePathUpperBoundBaseUnits': AMOUNT,
                                       'largestSinglePathUpperBoundBaseUnits': AMOUNT, 'attribution': ATTRIBUTION}), 0, 2000)})
POINT = {'cause': {'enum': [cause for cause, _ in wallet_risk_110.RULES] + [wallet_risk_110.TOGETHER]}, 'category': CATEGORY, 'counterparty': ADDRESS, 'labelId': LABEL, 'basis': BASIS}
OUTPUT = either(
    record({**META, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
    record({**META, 'computationStatus': {'const': 'computed_provisional'}, 'chain': CHAIN, 'subjectAddress': ADDRESS,
            'addressValidation': {'enum': ['evm_lowercase_hex_format_no_checksum', 'bitcoin_base58check', 'bitcoin_bech32_bip173_bip350']}, 'asset': ASSET, 'amountUnit': {'const': 'token_base_units_integer_string'},
            'graphCutoff': record({'asOfDate': DATE, 'fromBlock': BLOCK, 'toBlock': BLOCK, 'headBlock': BLOCK, 'confirmations': whole(1, 10_000), 'canonicalBlocksSha256': DIGEST, 'includedTransferGraphSha256': DIGEST}),
            'exposurePolicy': {'const': 'direct_observed_amounts_exact_indirect_single_path_time_ordered_bottleneck_upper_bound'},
            'dimensions': rows(record({'category': CATEGORY, 'inbound': SIDE, 'outbound': SIDE, 'exposureState': {'enum': ['direct', 'indirect', 'none']}}), len(CATEGORIES), len(CATEGORIES)),
            'reasonCodes': rows(CODE, 0, 100), 'reviewQueue': rows(record({'reasonCode': CODE, 'decision': {'const': 'manual_review_required'}}), 0, 100),
            'manualReviewRequired': FLAG, 'manualReviewReasons': rows({'enum': ['applied_label', 'label_or_transfer_left_out', 'bridge_not_traced', 'no_label_applied']}, 0, 4),
            'openPoints': rows(either(record({**POINT, 'direction': {'enum': ['inbound', 'outbound']}, 'minimumHops': HOPS}), record({**POINT, 'direction': {'const': 'subject'}, 'minimumHops': {'const': 0}})), 0, 60_000),
            'resultMeaning': {'const': 'no_finding_is_no_clearance'},
            'inboundReconciliation': record({key: TOTAL for key in ('finalizedInboundBaseUnits', 'attributedCounterpartyBaseUnits', 'unattributedCounterpartyBaseUnits', 'dustExcludedBaseUnits')}),
            'excludedTransfers': rows(record({'transferId': LABEL, 'reason': {'enum': ['outside_block_range', 'orphaned_reorg', 'unfinalized', 'dust_below_threshold']}, 'amountBaseUnits': AMOUNT}), 0, 2000),
            'unresolvedBridgeBoundaries': rows(record({'direction': {'enum': ['inbound', 'outbound']}, 'transferId': LABEL, 'hops': HOPS, 'counterpartChain': CHAIN, 'path': rows(LABEL, 1, 4),
                                                       'status': {'const': 'unresolved_cross_chain_boundary_not_traced'}}), 0, MAX_EXPANSIONS),
            'labelDecisions': rows(record({'labelId': LABEL, 'category': CATEGORY, 'basis': BASIS, 'ageDays': DAYS, 'status': {'enum': [
                'applied', 'excluded_other_chain_address_reuse', 'excluded_after_cutoff', 'excluded_retracted', 'excluded_stale', 'uncertain_cluster_link_not_applied']}}), 0, 500),
            'uncertainClusterLinks': rows(record({'labelId': LABEL, 'clusterId': LABEL, 'heuristic': HEURISTIC, 'confidencePpm': PPM, 'minimumConfidencePpm': PPM, 'members': rows(ADDRESS, 1, 500)}), 0, 500),
            'attributionFreshness': record({'appliedLabelCount': whole(0, 600_000), 'oldestAppliedAgeDays': either(whole(0, 3650), NULL), 'maximumPermittedAgeDays': whole(0, 3650)}),
            'graphWork': record({'pathExpansions': whole(0, MAX_EXPANSIONS), 'limit': {'const': MAX_EXPANSIONS}}),
            'compositeScore': NULL, 'compositeScorePolicy': {'const': 'not_supplied_no_reviewed_aggregation_policy'},
            'intentDetermination': {'const': 'not_assessed_graph_proximity_is_not_intent_or_identity'},
            'travelRuleReadiness': {'const': 'not_assessed_separate_operational_workflow'}, 'labelPrecisionRecall': {'const': 'not_run_permitted_ground_truth_required'}}))


def build():
    scope = ('Supplied transfers of one wallet compared with supplied labels, up to four steps away. Hits that a rule leaves out, such as an old label or a small payment, are listed as open points '
             'and ask for a review.')
    request = next(case['input'] for case in json.loads((DECLARATIONS.parents[2] / STUDY).read_text())['cases'] if case['id'] == 'a_shorter_way')
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-wallet-risk-scorer', 'experimentId': 'GF-M85', 'issue': 197, **deepcopy(ACCOUNTABILITY),
        'producer': producer('wallet_risk_110', VERSION, 'wallet_risk'),
        'evidence': {'revised': revised(['test_wallet_risk_110.py'], scope), 'independentInputs': pin(STUDY), 'productAvailability': 'planned'},
        'capability': 'deterministic', 'operationScope': 'one_wallet_supplied_transfers_and_labels_no_sanctions_decision',
        'units': {
            'amounts': 'Whole numbers of the smallest unit of the token, as text. One token is 10 to the power of asset.decimals of them.',
            'indirect': 'An amount over several steps is the smallest payment on one path. It is an upper bound of what one path could carry, and paths are never added up.',
            'hops': 'Payments between the wallet and the counterparty. 1 is direct, and 0 is a label of the wallet itself.',
            'confidence': 'Parts per million, so 800000 is 80 percent.',
            'ageDays': 'Calendar days from the date of a label to asOfDate.'},
        'horizon': {
            'blocks': 'Transfers from fromBlock to toBlock, both included, with at least the required confirmations at headBlock. Others are listed in excludedTransfers.',
            'labels': 'Labels dated at most maxLabelAgeDays before asOfDate are applied. The limit does not apply to the date of a cluster link.',
            'order': 'Along a path, no payment is in an earlier block than the one before it. Payments in one block count as possible in both orders.'},
        'rounding': {'exact': 'Every amount is a whole number. Nothing is rounded.'},
        'missingValues': {
            'findings': 'No finding means that no applied label was reached. It never means that the wallet is safe, and resultMeaning says so.',
            'labels': 'If no label applies, manualReviewRequired is true with the reason no_label_applied.',
            'leftOut': 'A hit that only an old label, a small payment, a payment that is not final or a weak cluster link shows is an open point. It enters no amount and no reason code.',
            'bridges': 'Money from or to another chain is not followed. The bridge is listed, and a review is required.',
            'oldestAppliedAgeDays': 'Null if no label applies.'},
        'permittedUse': ['Prepare a manual review of one wallet with made-up or lawfully held data, for research.'],
        'limitations': [
            scope,
            'This is no sanctions check in the sense of the law and no decision about a person. A trained reviewer must decide every case.',
            'A short distance to a labelled address does not show intent or who owns a wallet.',
            'The labels are supplied. The model has no list of its own, and it does not check that a label is right or that the list is complete.',
            'Transfers outside the supplied blocks, on other chains or more than four steps away are not seen.',
            'On Bitcoin one payment can have many senders. The supplied sender is taken as it is.',
            'A transfer of 0 is no open point, because anyone can send one. A label that its source withdrew is none either.',
            'What counts as an open point is a rule of this version.', NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'runtimeValidation': [
            'Closed schemas define shapes. The producer enforces the address format of the chain, real dates, unique ids, the hash of every block in the range, and that labels point to known clusters. '
            'A network with more than 200000 path steps is refused, also if it only gets that large with a rule lifted.'],
        'errors': {
            'representation': REPRESENTATION,
            'sharedCodes': ['ASSURANCE_POLICY', 'INPUT_FIELDS', 'INVALID_DATE', 'INVALID_ID', 'INVALID_INTEGER', 'INVALID_JSON_INPUT'],
            'graphCodes': ['BRIDGE_CONTEXT', 'CANONICAL_BLOCK_LIMIT', 'DUPLICATE_ID', 'GRAPH_WORK_LIMIT', 'INVALID_ASSET', 'INVALID_BASE_UNITS', 'INVALID_BLOCK_HASH', 'INVALID_CANONICAL_BLOCK', 'MISSING_CANONICAL_BLOCK',
                           'SELF_TRANSFER', 'TRANSFER_KIND', 'TRANSFER_LIMIT', 'UNSUPPORTED_CHAIN'],
            'attributionCodes': ['ADDRESS_CASE_UNSUPPORTED', 'ADDRESS_CHAIN_MISMATCH', 'CLUSTER_CONTEXT', 'CLUSTER_LIMIT', 'CLUSTER_MEMBERS', 'INVALID_ADDRESS', 'LABEL_BASIS', 'LABEL_CONTEXT', 'LABEL_LIMIT', 'LABEL_TARGET',
                                 'RETRACTION_CONTEXT', 'RETRACTION_LIMIT']},
        'inputSchema': {'$schema': DRAFT, **INPUT}, 'outputSchema': {'$schema': DRAFT, **OUTPUT}}
    return declaration, {'scope': f'Observed {VERSION} output on a synthetic case of its reference study. Not an independent oracle.',
                         'input': request, 'output': wallet_risk_110.wallet_risk(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
