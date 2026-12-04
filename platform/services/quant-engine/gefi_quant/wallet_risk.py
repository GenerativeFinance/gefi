"""GF-M85 bounded wallet exposure assessment over a caller-supplied transfer graph.

Model-local numerical interface, not a shared compliance schema. The result separates an
observed transfer, a dated source attribution, an inferred cluster link and a verified
identity. Graph proximity is reported in hops with evidence paths; it is never an intent,
identity or sanctions determination, and every reason code requires manual review.
"""
from datetime import date
from hashlib import sha256
import json
import re
from .reference_common import fields, identity, metadata, blocked, day, integer, NumericalError

VERSION = 'wallet-risk-1.0.0'
EVM_CHAINS = ('ethereum', 'polygon', 'arbitrum')
CHAINS = EVM_CHAINS + ('bitcoin',)
CATEGORIES = ('sanctions', 'mixer', 'darknet_market', 'scam', 'stolen_funds', 'ransomware')
BASES = ('verified_identity', 'observed_attribution', 'inferred_cluster')
HEURISTICS = ('co_spend', 'deposit_address_reuse', 'behavioral')
KINDS = ('transfer', 'bridge_in', 'bridge_out')
MAX_EXPANSIONS = 200_000
UINT256 = 2 ** 256 - 1
B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'


def base_units(value, field):
    """Non-negative integer token base units (uint256), exact."""
    if not isinstance(value, str) or not re.fullmatch(r'0|[1-9][0-9]{0,77}', value) or int(value) > UINT256:
        raise NumericalError('INVALID_BASE_UNITS', field)
    return int(value)


def _base58check(text):
    number = 0
    for char in text:
        number = number * 58 + B58.index(char)
    raw = number.to_bytes((number.bit_length() + 7) // 8, 'big')
    raw = b'\0' * (len(text) - len(text.lstrip('1'))) + raw
    if len(raw) != 25 or raw[0] not in (0x00, 0x05):
        return False
    return sha256(sha256(raw[:-4]).digest()).digest()[:4] == raw[-4:]


def _polymod(values):
    check = 1
    for value in values:
        top = check >> 25
        check = (check & 0x1ffffff) << 5 ^ value
        for bit, generator in enumerate((0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3)):
            check ^= generator if (top >> bit) & 1 else 0
    return check


def _segwit(text):
    hrp, _, data = text.rpartition('1')
    if hrp != 'bc' or len(data) < 7 or any(char not in BECH32 for char in data):
        return False
    values = [BECH32.index(char) for char in data]
    constant = _polymod([ord(c) >> 5 for c in hrp] + [0] + [ord(c) & 31 for c in hrp] + values)
    version = values[0]
    if version > 16 or constant != (1 if version == 0 else 0x2bc830a3):
        return False
    accumulator, bits, program = 0, 0, []
    for value in values[1:-6]:
        accumulator, bits = accumulator << 5 | value, bits + 5
        while bits >= 8:
            bits -= 8
            program.append(accumulator >> bits & 0xff)
    if bits >= 5 or accumulator & ((1 << bits) - 1):
        return False
    return 2 <= len(program) <= 40 and (version != 0 or len(program) in (20, 32))


def address(chain, text, field):
    """Chain-specific address compatibility; returns the declared validation method."""
    if not isinstance(text, str):
        raise NumericalError('INVALID_ADDRESS', field)
    if chain in EVM_CHAINS:
        if re.fullmatch(r'0x[0-9a-f]{40}', text):
            return 'evm_lowercase_hex_format_no_checksum'
        if re.fullmatch(r'0x[0-9a-fA-F]{40}', text):
            raise NumericalError('ADDRESS_CASE_UNSUPPORTED', field)
        raise NumericalError('ADDRESS_CHAIN_MISMATCH', field)
    if re.fullmatch(r'[13][1-9A-HJ-NP-Za-km-z]{25,34}', text) and _base58check(text):
        return 'bitcoin_base58check'
    if re.fullmatch(r'bc1[02-9ac-hj-np-z]{8,87}', text) and len(text) <= 90 and _segwit(text):
        return 'bitcoin_bech32_bip173_bip350'
    raise NumericalError('ADDRESS_CHAIN_MISMATCH', field)


def _label_age(label, as_of):
    return (as_of - label['_observed']).days


def wallet_risk(c):
    fields(c, 'chain subjectAddress asset asOfDate blockRange finality canonicalBlocks transfers labels clusters '
              'retractions policy requestedAssurance', 'wallet_risk')
    meta = metadata(c, 'GF-M85', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    chain = c['chain']
    if chain not in CHAINS:
        raise NumericalError('UNSUPPORTED_CHAIN', 'chain')
    validation = address(chain, c['subjectAddress'], 'subjectAddress')
    subject = c['subjectAddress']
    fields(c['asset'], 'symbol decimals', 'asset')
    if not isinstance(c['asset']['symbol'], str) or not re.fullmatch(r'[A-Z0-9]{2,11}', c['asset']['symbol']):
        raise NumericalError('INVALID_ASSET', 'asset.symbol')
    integer(c['asset']['decimals'], 0, 36, 'asset.decimals')
    as_of = day(c['asOfDate'], 'asOfDate')

    fields(c['blockRange'], 'fromBlock toBlock', 'blockRange')
    fields(c['finality'], 'headBlock confirmations', 'finality')
    first = integer(c['blockRange']['fromBlock'], 0, 10 ** 12, 'blockRange.fromBlock')
    last = integer(c['blockRange']['toBlock'], first, 10 ** 12, 'blockRange.toBlock')
    head = integer(c['finality']['headBlock'], last, 10 ** 12, 'finality.headBlock')
    confirmations = integer(c['finality']['confirmations'], 1, 10_000, 'finality.confirmations')
    canonical = c['canonicalBlocks']
    if not isinstance(canonical, dict) or len(canonical) > 5000:
        raise NumericalError('CANONICAL_BLOCK_LIMIT', 'canonicalBlocks')
    for key, value in canonical.items():
        if not re.fullmatch(r'0|[1-9][0-9]{0,11}', key) or not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{64}', value):
            raise NumericalError('INVALID_CANONICAL_BLOCK', 'canonicalBlocks')

    policy = c['policy']
    fields(policy, 'maxHops dustThresholdBaseUnits maxLabelAgeDays minClusterConfidencePpm', 'policy')
    max_hops = integer(policy['maxHops'], 1, 4, 'policy.maxHops')
    dust = base_units(policy['dustThresholdBaseUnits'], 'policy.dustThresholdBaseUnits')
    max_age = integer(policy['maxLabelAgeDays'], 0, 3650, 'policy.maxLabelAgeDays')
    floor = integer(policy['minClusterConfidencePpm'], 0, 1_000_000, 'policy.minClusterConfidencePpm')

    transfers = c['transfers']
    if not isinstance(transfers, list) or len(transfers) > 2000:
        raise NumericalError('TRANSFER_LIMIT', 'transfers')
    seen, excluded, edges, dust_inbound = set(), [], [], 0
    for t in transfers:
        fields(t, 'id from to amountBaseUnits blockNumber blockHash kind counterpartChain', 'transfers')
        tid = identity(t['id'], 'transfers.id')
        if tid in seen:
            raise NumericalError('DUPLICATE_ID', 'transfers.id')
        seen.add(tid)
        if t['kind'] not in KINDS:
            raise NumericalError('TRANSFER_KIND', 'transfers.kind')
        if (t['kind'] == 'transfer') != (t['counterpartChain'] is None):
            raise NumericalError('BRIDGE_CONTEXT', 'transfers.counterpartChain')
        if t['counterpartChain'] is not None and (t['counterpartChain'] not in CHAINS or t['counterpartChain'] == chain):
            raise NumericalError('BRIDGE_CONTEXT', 'transfers.counterpartChain')
        address(chain, t['from'], 'transfers.from'); address(chain, t['to'], 'transfers.to')
        if t['from'] == t['to']:
            raise NumericalError('SELF_TRANSFER', 'transfers')
        amount = base_units(t['amountBaseUnits'], 'transfers.amountBaseUnits')
        block = integer(t['blockNumber'], 0, 10 ** 12, 'transfers.blockNumber')
        if not isinstance(t['blockHash'], str) or not re.fullmatch(r'[0-9a-f]{64}', t['blockHash']):
            raise NumericalError('INVALID_BLOCK_HASH', 'transfers.blockHash')
        reason = None
        if not first <= block <= last:
            reason = 'outside_block_range'
        elif str(block) not in canonical:
            raise NumericalError('MISSING_CANONICAL_BLOCK', 'canonicalBlocks')
        elif canonical[str(block)] != t['blockHash']:
            reason = 'orphaned_reorg'
        elif head - block + 1 < confirmations:
            reason = 'unfinalized'
        elif amount < dust:
            reason = 'dust_below_threshold'
        if reason:
            excluded.append({'transferId': tid, 'reason': reason, 'amountBaseUnits': str(amount)})
            if reason == 'dust_below_threshold' and t['to'] == subject:
                dust_inbound += amount
        else:
            edges.append({'id': tid, 'from': t['from'], 'to': t['to'], 'amount': amount, 'block': block,
                          'kind': t['kind'], 'counterpartChain': t['counterpartChain']})

    # Attribution: chain-scoped labels, cluster inference, retractions, cutoff and freshness.
    clusters = {}
    if not isinstance(c['clusters'], list) or len(c['clusters']) > 200:
        raise NumericalError('CLUSTER_LIMIT', 'clusters')
    for cl in c['clusters']:
        fields(cl, 'clusterId chain members heuristic confidencePpm sourceId observedOn', 'clusters')
        cid = identity(cl['clusterId'], 'clusters.clusterId'); identity(cl['sourceId'], 'clusters.sourceId')
        if cid in clusters or cl['chain'] not in CHAINS or cl['heuristic'] not in HEURISTICS:
            raise NumericalError('CLUSTER_CONTEXT', 'clusters')
        if not isinstance(cl['members'], list) or not 1 <= len(cl['members']) <= 500 or len(set(cl['members'])) != len(cl['members']):
            raise NumericalError('CLUSTER_MEMBERS', 'clusters.members')
        for member in cl['members']:
            address(cl['chain'], member, 'clusters.members')
        clusters[cid] = {**cl, '_observed': day(cl['observedOn'], 'clusters.observedOn'),
                         '_confidence': integer(cl['confidencePpm'], 0, 1_000_000, 'clusters.confidencePpm')}
    retracted = {}
    if not isinstance(c['retractions'], list) or len(c['retractions']) > 500:
        raise NumericalError('RETRACTION_LIMIT', 'retractions')
    for r in c['retractions']:
        fields(r, 'labelId retractedOn sourceId rationale', 'retractions')
        identity(r['labelId'], 'retractions.labelId'); identity(r['sourceId'], 'retractions.sourceId')
        if not isinstance(r['rationale'], str) or not 1 <= len(r['rationale'].strip()) <= 2048 or r['labelId'] in retracted:
            raise NumericalError('RETRACTION_CONTEXT', 'retractions')
        retracted[r['labelId']] = day(r['retractedOn'], 'retractions.retractedOn')
    if not isinstance(c['labels'], list) or len(c['labels']) > 500:
        raise NumericalError('LABEL_LIMIT', 'labels')
    attributed, label_decisions, uncertain, label_ids = {}, [], [], set()
    for lab in c['labels']:
        fields(lab, 'labelId chain target category basis sourceId observedOn', 'labels')
        lid = identity(lab['labelId'], 'labels.labelId'); identity(lab['sourceId'], 'labels.sourceId')
        if lid in label_ids or lab['category'] not in CATEGORIES or lab['chain'] not in CHAINS:
            raise NumericalError('LABEL_CONTEXT', 'labels')
        label_ids.add(lid)
        fields(lab['target'], 'type value', 'labels.target')
        observed = day(lab['observedOn'], 'labels.observedOn')
        if lab['target']['type'] == 'address':
            if lab['basis'] not in ('verified_identity', 'observed_attribution'):
                raise NumericalError('LABEL_BASIS', 'labels.basis')
            address(lab['chain'], lab['target']['value'], 'labels.target.value')
        elif lab['target']['type'] == 'cluster':
            if lab['basis'] != 'inferred_cluster' or lab['target']['value'] not in clusters or clusters[lab['target']['value']]['chain'] != lab['chain']:
                raise NumericalError('LABEL_BASIS', 'labels.basis')
        else:
            raise NumericalError('LABEL_TARGET', 'labels.target.type')
        status = 'applied'
        if lab['chain'] != chain:
            status = 'excluded_other_chain_address_reuse'
        elif observed > as_of:
            status = 'excluded_after_cutoff'
        elif lid in retracted and retracted[lid] <= as_of:
            status = 'excluded_retracted'
        elif (as_of - observed).days > max_age:
            status = 'excluded_stale'
        targets = []
        if lab['target']['type'] == 'address':
            targets = [(lab['target']['value'], None)]
        else:
            cl = clusters[lab['target']['value']]
            if status == 'applied' and cl['_observed'] > as_of:
                status = 'excluded_after_cutoff'
            elif status == 'applied' and cl['_confidence'] < floor:
                status = 'uncertain_cluster_link_not_applied'
                uncertain.append({'labelId': lid, 'clusterId': cl['clusterId'], 'heuristic': cl['heuristic'],
                                  'confidencePpm': cl['_confidence'], 'minimumConfidencePpm': floor,
                                  'members': sorted(cl['members'])})
            targets = [(member, cl) for member in sorted(cl['members'])]
        label_decisions.append({'labelId': lid, 'category': lab['category'], 'basis': lab['basis'], 'status': status,
                                'ageDays': (as_of - observed).days})
        if status != 'applied':
            continue
        for target, cl in targets:
            record = {'labelId': lid, 'category': lab['category'], 'basis': lab['basis'], 'sourceId': lab['sourceId'],
                      'observedOn': lab['observedOn'], 'ageDays': (as_of - observed).days,
                      'clusterId': cl['clusterId'] if cl else None, 'clusterHeuristic': cl['heuristic'] if cl else None,
                      'clusterConfidencePpm': cl['_confidence'] if cl else None}
            current = attributed.setdefault(target, {}).get(lab['category'])
            key = lambda item: (BASES.index(item['basis']), item['ageDays'], item['labelId'])
            if current is None or key(record) < key(current):
                attributed[target][lab['category']] = record

    # Time-ordered simple paths. Same-block ordering is unknown, so equal blocks are permitted.
    incoming, outgoing = {}, {}
    for e in sorted(edges, key=lambda e: (e['block'], e['id'])):
        incoming.setdefault(e['to'], []).append(e)
        outgoing.setdefault(e['from'], []).append(e)
    work = [0]
    found, boundaries = [], []

    def search(direction, node, hops, bound, visited, path, bottleneck):
        options = incoming.get(node, []) if direction == 'inbound' else outgoing.get(node, [])
        for e in options:
            work[0] += 1
            if work[0] > MAX_EXPANSIONS:
                raise NumericalError('GRAPH_WORK_LIMIT', 'transfers')
            nxt = e['from'] if direction == 'inbound' else e['to']
            if nxt in visited or (bound is not None and (e['block'] > bound if direction == 'inbound' else e['block'] < bound)):
                continue
            chain_path = [e['id']] + path if direction == 'inbound' else path + [e['id']]
            width = e['amount'] if bottleneck is None else min(bottleneck, e['amount'])
            if e['kind'] == ('bridge_in' if direction == 'inbound' else 'bridge_out'):
                boundaries.append({'direction': direction, 'transferId': e['id'], 'hops': hops,
                                   'counterpartChain': e['counterpartChain'], 'path': chain_path,
                                   'status': 'unresolved_cross_chain_boundary_not_traced'})
                continue
            for category, record in sorted(attributed.get(nxt, {}).items()):
                found.append({'direction': direction, 'category': category, 'counterparty': nxt, 'hops': hops,
                              'pathUpperBoundBaseUnits': width, 'path': chain_path, 'attribution': record})
            if hops < max_hops:
                search(direction, nxt, hops + 1, e['block'], visited | {nxt}, chain_path, width)

    search('inbound', subject, 1, None, {subject}, [], None)
    search('outbound', subject, 1, None, {subject}, [], None)

    dimensions, reasons = [], []
    for category in CATEGORIES:
        dim = {'category': category}
        for direction in ('inbound', 'outbound'):
            rows = [f for f in found if f['category'] == category and f['direction'] == direction]
            direct = [f for f in rows if f['hops'] == 1]
            by_basis = {basis: str(sum(f['pathUpperBoundBaseUnits'] for f in direct if f['attribution']['basis'] == basis))
                        for basis in BASES}
            sources = {}
            for f in rows:
                rank = (f['hops'], -f['pathUpperBoundBaseUnits'], f['path'])
                best = sources.get(f['counterparty'])
                if best is None or rank < best['_rank']:
                    sources[f['counterparty']] = {**f, '_rank': rank,
                                                  'maxPathUpperBoundBaseUnits': max(f['pathUpperBoundBaseUnits'], best['maxPathUpperBoundBaseUnits'] if best else 0)}
                else:
                    best['maxPathUpperBoundBaseUnits'] = max(best['maxPathUpperBoundBaseUnits'], f['pathUpperBoundBaseUnits'])
            evidence = [{'counterparty': s['counterparty'], 'minimumHops': s['hops'], 'evidencePath': s['path'],
                         'evidencePathUpperBoundBaseUnits': str(s['pathUpperBoundBaseUnits']),
                         'largestSinglePathUpperBoundBaseUnits': str(s['maxPathUpperBoundBaseUnits']),
                         'attribution': s['attribution']} for s in sorted(sources.values(), key=lambda s: (s['hops'], s['counterparty']))]
            indirect = [s for s in evidence if s['minimumHops'] > 1]
            dim[direction] = {
                'directTransferCount': len(direct),
                'directObservedBaseUnitsByAttributionBasis': by_basis,
                'nearestHops': min((s['minimumHops'] for s in evidence), default=None),
                'indirectLargestSinglePathUpperBoundBaseUnits': str(max((int(s['largestSinglePathUpperBoundBaseUnits']) for s in indirect), default=0)),
                'sources': evidence,
            }
            for s in evidence:
                code = f"{category.upper()}_{'DIRECT' if s['minimumHops'] == 1 else 'INDIRECT'}_{direction.upper()}_{s['attribution']['basis'].upper()}"
                if code not in reasons:
                    reasons.append(code)
        dim['exposureState'] = ('direct' if any(dim[d]['nearestHops'] == 1 for d in ('inbound', 'outbound'))
                                else 'indirect' if any(dim[d]['nearestHops'] for d in ('inbound', 'outbound')) else 'none')
        dimensions.append(dim)
    for category, record in sorted(attributed.get(subject, {}).items()):
        reasons.insert(0, f"SUBJECT_LABELED_{category.upper()}_{record['basis'].upper()}")

    inbound_edges = [e for e in edges if e['to'] == subject]
    attributed_inbound = sum(e['amount'] for e in inbound_edges if attributed.get(e['from']))
    total_inbound = sum(e['amount'] for e in inbound_edges)
    applied_ages = [rec['ageDays'] for recs in attributed.values() for rec in recs.values()]
    graph_digest = sha256(json.dumps(sorted((e['id'], e['from'], e['to'], str(e['amount']), e['block'], e['kind']) for e in edges),
                                     separators=(',', ':')).encode()).hexdigest()
    canonical_digest = sha256(json.dumps(canonical, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return {**meta, 'chain': chain, 'subjectAddress': subject, 'addressValidation': validation,
            'asset': dict(c['asset']), 'amountUnit': 'token_base_units_integer_string',
            'graphCutoff': {'asOfDate': c['asOfDate'], 'fromBlock': first, 'toBlock': last, 'headBlock': head,
                            'confirmations': confirmations, 'canonicalBlocksSha256': canonical_digest,
                            'includedTransferGraphSha256': graph_digest},
            'computationStatus': 'computed_provisional',
            'exposurePolicy': 'direct_observed_amounts_exact_indirect_single_path_time_ordered_bottleneck_upper_bound',
            'dimensions': dimensions, 'reasonCodes': reasons,
            'reviewQueue': [{'reasonCode': code, 'decision': 'manual_review_required'} for code in reasons],
            'manualReviewRequired': bool(reasons),
            'inboundReconciliation': {'finalizedInboundBaseUnits': str(total_inbound),
                                      'attributedCounterpartyBaseUnits': str(attributed_inbound),
                                      'unattributedCounterpartyBaseUnits': str(total_inbound - attributed_inbound),
                                      'dustExcludedBaseUnits': str(dust_inbound)},
            'excludedTransfers': excluded, 'unresolvedBridgeBoundaries': boundaries,
            'labelDecisions': label_decisions, 'uncertainClusterLinks': uncertain,
            'attributionFreshness': {'appliedLabelCount': len(applied_ages), 'oldestAppliedAgeDays': max(applied_ages, default=None),
                                     'maximumPermittedAgeDays': max_age},
            'graphWork': {'pathExpansions': work[0], 'limit': MAX_EXPANSIONS},
            'compositeScore': None, 'compositeScorePolicy': 'not_supplied_no_reviewed_aggregation_policy',
            'intentDetermination': 'not_assessed_graph_proximity_is_not_intent_or_identity',
            'travelRuleReadiness': 'not_assessed_separate_operational_workflow',
            'labelPrecisionRecall': 'not_run_permitted_ground_truth_required'}
