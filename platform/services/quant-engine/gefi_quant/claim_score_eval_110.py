"""GF-M12 claim score evaluation 1.1.0: one claim in both training and test data is leakage.

1.0.0 checks near-duplicate images, claimants and devices. Records of one claim that name different claimants pass, the
split is reported as clean and metrics are published. The 1.0.0 function is called unchanged.
"""
from __future__ import annotations

from .claim_score_eval import evaluate_claim_scores

VERSION = 'claim-score-eval-1.1.0'
CLAIM_RULE = 'a claim with records in both partitions is leakage; its ids are listed in splitCheck.sharedClaimIds'
SCORED = ('baseline', 'robustnessStrata')


def evaluate_claim_scores_110(c):
    out = {**evaluate_claim_scores(c), 'modelVersion': VERSION}
    if out['computationStatus'] == 'blocked':
        return out
    train, test = ({r['claimId'] for r in c['records'] if r['partition'] == side} for side in ('train', 'test'))
    shared = sorted(train & test)
    out['rules'] = {**out['rules'], 'claimHoldout': CLAIM_RULE}
    out['splitCheck'] = {**out['splitCheck'], 'sharedClaimIds': shared}
    if shared:
        out = {k: v for k, v in out.items() if k not in SCORED}
        out['splitCheck']['status'] = 'leakage_detected'
        out.update(evaluationStatus='blocked_split_leakage', splitVerified=False, metrics=None)
    return out
