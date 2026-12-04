"""Synthetic GF-M85 transfer graph with hand-derived exposures (no producer output copied)."""
import copy
from hashlib import sha256


def a(n):
    return '0x' + format(n, '040x')


def h(n):
    return sha256(str(n).encode()).hexdigest()


S, M, I, X, Y, Z, D, B = (a(n) for n in range(1, 9))


def t(tid, src, dst, units, block, kind='transfer', other=None, block_hash=None):
    return dict(id=tid, **{'from': src}, to=dst, amountBaseUnits=str(units), blockNumber=block,
                blockHash=block_hash or h(block), kind=kind, counterpartChain=other)


def label(lid, target, category, basis, observed, chain='ethereum', kind='address'):
    return dict(labelId=lid, chain=chain, target=dict(type=kind, value=target), category=category, basis=basis,
                sourceId='src-' + lid, observedOn=observed)


def config():
    return copy.deepcopy(dict(
        chain='ethereum', subjectAddress=S, asset=dict(symbol='USDC', decimals=6), asOfDate='2026-12-01',
        blockRange=dict(fromBlock=100, toBlock=120), finality=dict(headBlock=130, confirmations=12),
        canonicalBlocks={str(n): h(n) for n in range(100, 121)},
        transfers=[
            t('t1', M, S, 500, 105), t('t2', X, I, 1000, 101), t('t3', I, S, 300, 103), t('t4', X, I, 200, 104),
            t('t5', I, S, 700, 110), t('t6', Z, S, 50, 106), t('t7', D, S, 1, 107), t('t8', Y, S, 400, 108),
            t('t9', S, M, 100, 111), t('t10', Z, S, 999, 120), t('t11', M, S, 77, 109, block_hash='0' * 64),
            t('t12', B, S, 250, 112, 'bridge_in', 'polygon'), t('t13', Z, S, 5, 99),
        ],
        labels=[
            label('L1', M, 'mixer', 'observed_attribution', '2026-06-01'),
            label('L2', X, 'sanctions', 'verified_identity', '2026-11-01'),
            label('L3', 'C1', 'scam', 'inferred_cluster', '2026-10-01', kind='cluster'),
            label('L4', 'C2', 'darknet_market', 'inferred_cluster', '2026-10-01', kind='cluster'),
            label('L5', Z, 'stolen_funds', 'observed_attribution', '2026-10-01', chain='polygon'),
            label('L6', Z, 'ransomware', 'observed_attribution', '2025-01-01'),
            label('L7', Z, 'scam', 'observed_attribution', '2026-07-01'),
            label('L8', Z, 'sanctions', 'observed_attribution', '2026-12-02'),
        ],
        clusters=[
            dict(clusterId='C1', chain='ethereum', members=[Y], heuristic='co_spend', confidencePpm=900000,
                 sourceId='cluster-src-1', observedOn='2026-09-01'),
            dict(clusterId='C2', chain='ethereum', members=[Z], heuristic='behavioral', confidencePpm=500000,
                 sourceId='cluster-src-2', observedOn='2026-09-01'),
        ],
        retractions=[dict(labelId='L7', retractedOn='2026-11-15', sourceId='review-7',
                          rationale='Analyst disposition: erroneous cluster/label attribution')],
        policy=dict(maxHops=3, dustThresholdBaseUnits='10', maxLabelAgeDays=365, minClusterConfidencePpm=800000),
        requestedAssurance='none'))


# Independent vectors: base58 2.1.1 / bech32 1.2.0 (BIP173 reference) / embit (BIP350 bech32m).
BITCOIN_VALID = ['112D2adLM3UKy4Z4giRbReR6gjWuvHUqB', '33XChUsuxcekAfANBtqZ37zK8yPsgyMwSC',
                 'bc1qqqqsyqcyq5rqwzqfpg9scrgwpugpzysn4v0345',
                 'bc1pqqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9ccrydpk8qarc0sg5tmnz']
BITCOIN_INVALID = ['112D2adLM3UKy4Z4giRbReR6gjWuvHUqC', 'bc1qqqqsyqcyq5rqwzqfpg9scrgwpugpzysn4v0346',
                   # witness v1 with the BIP173 constant: valid under bech32 1.2.0, invalid under BIP350.
                   'bc1pqqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9ccrydpk8qarc0sagmhkq']


def bitcoin(subject=BITCOIN_VALID[2], source=BITCOIN_VALID[0]):
    c = config()
    c.update(chain='bitcoin', subjectAddress=subject, asset=dict(symbol='BTC', decimals=8),
             transfers=[t('b1', source, subject, 5000, 105)],
             labels=[label('BL1', source, 'ransomware', 'observed_attribution', '2026-11-01', chain='bitcoin'),
                     label('BL2', source, 'mixer', 'observed_attribution', '2026-11-01', chain='bitcoin')],
             clusters=[], retractions=[])
    return c
