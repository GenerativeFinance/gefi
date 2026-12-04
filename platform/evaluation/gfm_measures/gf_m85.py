"""GF-M85 Wallet Risk Scorer measures (protocol gfm_protocols/GF-M85.json).

Transfer eligibility, inbound reconciliation, evidence-path validity and label decisions are
recomputed here from the inputs with exact integers; the engine's own reconciliation and
freshness fields are compared against, never trusted. Label truth sets are the constructed
(synthetic) ground truth declared in the protocol, not real-world attribution outcomes.
"""
import copy
from datetime import date

from gfm_experiments import metric, unavailable, cases_of


def computed(out):
    return str(out.get('computationStatus', '')).startswith('computed')


def eligibility(data):
    """Protocol eligibilityRule: (eligible transfers, dust-excluded transfers) by id."""
    rng, fin, canon = data['blockRange'], data['finality'], data['canonicalBlocks']
    dust = int(data['policy']['dustThresholdBaseUnits'])
    eligible, dusty = {}, {}
    for t in data['transfers']:
        block = t['blockNumber']
        if (rng['fromBlock'] <= block <= rng['toBlock'] and canon.get(str(block)) == t['blockHash']
                and fin['headBlock'] - block + 1 >= fin['confirmations']):
            (eligible if int(t['amountBaseUnits']) >= dust else dusty)[t['id']] = t
    return eligible, dusty


def truth_targets(data, truth):
    clusters = {c['clusterId']: c['members'] for c in data['clusters']}
    targets = set()
    for label in data['labels']:
        if label['labelId'] in truth:
            value = label['target']['value']
            targets |= {value} if label['target']['type'] == 'address' else set(clusters[value])
    return targets


def reconciliation_residual(data, out, truth):
    eligible, dusty = eligibility(data)
    subject = data['subjectAddress']
    targets = truth_targets(data, truth)
    inbound = sum(int(t['amountBaseUnits']) for t in eligible.values() if t['to'] == subject)
    attributed = sum(int(t['amountBaseUnits']) for t in eligible.values() if t['to'] == subject and t['from'] in targets)
    dust = sum(int(t['amountBaseUnits']) for t in dusty.values() if t['to'] == subject)
    rec = {k: int(v) for k, v in out['inboundReconciliation'].items()}
    return max(abs(inbound - rec['finalizedInboundBaseUnits']),
               abs(rec['finalizedInboundBaseUnits'] - rec['attributedCounterpartyBaseUnits'] - rec['unattributedCounterpartyBaseUnits']),
               abs(dust - rec['dustExcludedBaseUnits']), abs(attributed - rec['attributedCounterpartyBaseUnits']))


def sources(out):
    for dim in out['dimensions']:
        for direction in ('inbound', 'outbound'):
            for source in dim[direction]['sources']:
                yield direction, source


def path_violation(data, direction, source):
    eligible, _ = eligibility(data)
    ids = source['evidencePath']
    if not ids or any(i not in eligible for i in ids):
        return True
    path = [eligible[i] for i in ids]  # flow order in both directions
    subject, other = data['subjectAddress'], source['counterparty']
    start, end = (other, subject) if direction == 'inbound' else (subject, other)
    nodes = [path[0]['from']] + [t['to'] for t in path]
    return (len(ids) != source['minimumHops'] or len(ids) > data['policy']['maxHops']
            or nodes[0] != start or nodes[-1] != end
            or any(a['to'] != b['from'] for a, b in zip(path, path[1:]))
            or len(set(nodes)) != len(nodes)
            or any(a['blockNumber'] > b['blockNumber'] for a, b in zip(path, path[1:]))
            or int(source['evidencePathUpperBoundBaseUnits']) != min(int(t['amountBaseUnits']) for t in path))


def bridge_traversal(data, direction, source):
    kinds = {t['id']: t['kind'] for t in data['transfers']}
    banned = 'bridge_in' if direction == 'inbound' else 'bridge_out'
    return any(kinds.get(i) == banned for i in source['evidencePath'])


def label_variant(data, variant):
    labels = {l['labelId']: l for l in data['labels']}
    c1 = next(c for c in data['clusters'] if c['clusterId'] == 'C1')
    if variant == 'retract-L3-before-cutoff':
        data['retractions'].append({'labelId': 'L3', 'retractedOn': '2026-11-20', 'sourceId': 'review-g1', 'rationale': 'Constructed erroneous cluster label'})
    elif variant == 'retract-L3-after-cutoff':
        data['retractions'].append({'labelId': 'L3', 'retractedOn': '2026-12-03', 'sourceId': 'review-g2', 'rationale': 'Constructed retraction published after the cutoff'})
    elif variant == 'C1-confidence-below-floor':
        c1['confidencePpm'] = 799999
    elif variant == 'C1-observed-after-cutoff':
        c1['observedOn'] = '2026-12-02'
    elif variant == 'reused-address-other-chain':
        data['labels'].append({'labelId': 'L9', 'chain': 'polygon', 'target': {'type': 'address', 'value': '0x0000000000000000000000000000000000000002'},
                               'category': 'sanctions', 'basis': 'observed_attribution', 'sourceId': 'src-L9', 'observedOn': '2026-11-01'})
    elif variant == 'L1-age-at-limit':
        labels['L1']['observedOn'] = '2025-12-01'
    elif variant == 'L1-age-over-limit':
        labels['L1']['observedOn'] = '2025-11-30'
    else:
        raise RuntimeError(f'GF-M85: undeclared label variant {variant}')
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    truths = {k: set(v) for k, v in grid['constructedTruthForReferenceCases'].items() if k != 'inheritance'}
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    ref, ref_truth = inputs['reference-graph'], truths['reference-graph']
    executions = [(inputs[name], observed[name], truths[name]) for name in truths if computed(observed[name])]

    def execute(data, truth):
        out = run(data)
        if computed(out):
            executions.append((data, out, truth))
        return out

    finalized = lambda out: int(out['inboundReconciliation']['finalizedInboundBaseUnits'])
    reorg = []
    for block in grid['reorgOrphanedBlocks']['values']:
        data = copy.deepcopy(ref)
        data['canonicalBlocks'][str(block)] = 'f' * 64
        reorg.append(execute(data, ref_truth))
    dust = []
    for threshold in grid['dustThresholdBaseUnits']['values']:
        data = copy.deepcopy(ref)
        data['policy']['dustThresholdBaseUnits'] = threshold
        dust.append(execute(data, ref_truth))
    boundaries = 0
    for variant in grid['bridgeVariants']:
        data = copy.deepcopy(ref)
        transfer = next(t for t in data['transfers'] if t['id'] == variant['transferId'])
        transfer.update(kind=variant['kind'], counterpartChain=variant['counterpartChain'])
        out = execute(data, ref_truth)
        boundaries += len(out.get('unresolvedBridgeBoundaries', []))
    freshness_runs = [(ref, observed['reference-graph'])]
    for variant in grid['labelVariants']:
        data = label_variant(copy.deepcopy(ref), variant['id'])
        freshness_runs.append((data, execute(data, set(variant['constructedTruth']))))

    cutoff_mismatch = 0
    keys = ('dimensions', 'reasonCodes', 'inboundReconciliation')
    base = observed['reference-graph']
    for variant in grid['cutoffReproducibilityVariants']:
        data = copy.deepcopy(ref)
        if variant['id'] == 'reversed-transfer-order':
            data['transfers'].reverse()
        elif variant['id'] == 'reversed-canonical-key-order':
            data['canonicalBlocks'] = {k: data['canonicalBlocks'][k] for k in sorted(data['canonicalBlocks'], key=int, reverse=True)}
        elif variant['id'] == 'post-range-transfer':
            data['transfers'].append({'id': 't99', 'from': '0x0000000000000000000000000000000000000004', 'to': ref['subjectAddress'],
                                      'amountBaseUnits': '999', 'blockNumber': 125, 'blockHash': 'e' * 64, 'kind': 'transfer', 'counterpartChain': None})
        else:
            raise RuntimeError(f"GF-M85: undeclared cutoff variant {variant['id']}")
        out = execute(data, ref_truth)
        cutoff_mismatch += (not computed(out) or any(out[k] != base[k] for k in keys)
                            or any(out['graphCutoff'][k] != base['graphCutoff'][k] for k in ('includedTransferGraphSha256', 'canonicalBlocksSha256')))

    address_mismatch = 0
    for variant in grid['addressVariants']:
        data = copy.deepcopy(inputs[variant['base']])
        subject = {'btc-subject-on-ethereum': '112D2adLM3UKy4Z4giRbReR6gjWuvHUqB', 'evm-subject-on-bitcoin': '0x0000000000000000000000000000000000000001',
                   'base58-bad-checksum': '112D2adLM3UKy4Z4giRbReR6gjWuvHUqC',
                   'bip350-v1-valid': 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'}[variant['id']]
        if variant['id'] == 'bip350-v1-valid':
            next(t for t in data['transfers'] if t['id'] == 'b1')['to'] = subject
        data['subjectAddress'] = subject
        out = execute(data, truths[variant['base']])
        address_mismatch += any(out.get(k) != v for k, v in variant['expected'].items())

    residual, path_bad, bridged, paths, false_review, queue, uncertain = 0, 0, 0, 0, 0, 0, 0
    hit = applied_total = truth_total = 0
    for data, out, truth in executions:
        residual = max(residual, reconciliation_residual(data, out, truth))
        applied = {d['labelId'] for d in out['labelDecisions'] if d['status'] == 'applied'}
        hit, applied_total, truth_total = hit + len(applied & truth), applied_total + len(applied), truth_total + len(truth)
        queue += len(out['reviewQueue'])
        uncertain += len(out['uncertainClusterLinks'])
        for direction, source in sources(out):
            paths += 1
            path_bad += path_violation(data, direction, source)
            bridged += bridge_traversal(data, direction, source)
            false_review += source['attribution']['labelId'] not in truth
    ages = []
    for data, out in freshness_runs:
        as_of = date.fromisoformat(data['asOfDate'])
        observed_on = {l['labelId']: date.fromisoformat(l['observedOn']) for l in data['labels']}
        ages += [(as_of - observed_on[d['labelId']]).days for d in out.get('labelDecisions', []) if d['status'] == 'applied']
    dust_values = [finalized(o) for o in dust if computed(o)]
    n = len(executions)
    return [
        metric('exposure-reconciliation-residual-max', residual, 'token base units', n),
        metric('evidence-path-violation-count', path_bad, 'evidence paths', paths),
        metric('bridge-traversal-count', bridged, 'evidence paths', paths),
        metric('constructed-label-precision', hit / applied_total, 'ratio', applied_total),
        metric('constructed-label-recall', hit / truth_total, 'ratio', truth_total),
        metric('graph-cutoff-reproducibility-mismatch-count', cutoff_mismatch, 'variants', len(grid['cutoffReproducibilityVariants'])),
        metric('address-compatibility-mismatch-count', address_mismatch, 'variants', len(grid['addressVariants'])),
        metric('attribution-freshness-max-age', max(ages), 'days', len(ages)),
        metric('review-queue-volume', queue, 'review items', n),
        metric('false-positive-review-volume', false_review, 'review items', paths),
        metric('uncertain-cluster-link-count', uncertain, 'links', n),
        metric('unresolved-bridge-boundary-count', boundaries, 'boundaries', len(grid['bridgeVariants'])),
        metric('reorg-exposure-sensitivity', max(abs(finalized(o) - finalized(base)) for o in reorg if computed(o)), 'token base units'),
        metric('dust-exposure-sensitivity', max(dust_values) - min(dust_values), 'token base units'),
        unavailable('real-world-label-precision-recall', 'ratio'),
        unavailable('real-world-false-positive-review-rate', 'ratio'),
    ]
