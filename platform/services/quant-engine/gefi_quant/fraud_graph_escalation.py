"""GF-M10 review escalation: apply a caller-declared review policy to one point-in-time rule score.

The score comes from the unchanged fraud-graph-transaction-1.0.0 `score_transaction`. This module adds the
three things that entry leaves out: a decision to send the payment to a person under an explicit policy, a
graph that is behind the payment, and the edges behind each reason.

No payment is blocked or cleared, no policy value has a default, and the points stay uncalibrated.
"""
from .reference_common import fields, identity, integer, metadata, blocked, NumericalError
from . import fraud_graph as fg
from . import fraud_graph_transaction as ft

VERSION = 'fraud-graph-escalation-1.0.0'
SCORE_KEYS = 'tenantId currency minorDigits edges labels ruleBaseline transactionId requestedAssurance'
NEW_PAYER = ('review', 'score_only')
MAX_AGE_SECONDS = 10 ** 9
UNITS = {**fg.UNITS, 'graphAge': 'seconds'}
RULES = {'score': ft.RULES['transactionScoring'],
         'graphAge': 'max(0, payment time - graphUpdatedThrough); the graph is stale iff graphAge > maxGraphAgeSeconds',
         'escalate': 'escalate_to_review iff ruleScore >= reviewAtOrAbovePoints, or the graph is not stale, the payer '
                     'is new and newPayer is review',
         'stale': 'a missing edge can only raise a feature and weights are not negative, so a stale score is a lower '
                  'bound: at or above the threshold it still escalates, below it the outcome is undetermined',
         'doNotEscalate': 'only when the graph is not stale and no policy reason applies; it does not clear the payment',
         'evidence': 'for each reason, every admitted edge its feature counts: uses_device edges of the payer\'s '
                     'devices, account_link edges of the payer, payments from or to the payer; componentSize lists '
                     'every edge of the payer\'s component'}


def _policy(p, base):
    fields(p, 'policyId reviewAtOrAbovePoints newPayer maxGraphAgeSeconds', 'reviewPolicy')
    policy = {'policyId': identity(p['policyId'], 'reviewPolicy.policyId'),
              'reviewAtOrAbovePoints': integer(p['reviewAtOrAbovePoints'], 1, 5000, 'reviewPolicy.reviewAtOrAbovePoints'),
              'newPayer': p['newPayer'],
              'maxGraphAgeSeconds': integer(p['maxGraphAgeSeconds'], 0, MAX_AGE_SECONDS,
                                            'reviewPolicy.maxGraphAgeSeconds')}
    if policy['newPayer'] not in NEW_PAYER:
        raise NumericalError('NEW_PAYER_POLICY', 'reviewPolicy.newPayer')
    if policy['reviewAtOrAbovePoints'] > sum(base['weights'].values()):
        raise NumericalError('UNREACHABLE_THRESHOLD', 'reviewPolicy.reviewAtOrAbovePoints')
    return policy


def _evidence(edges, payer, reasons):
    """Admitted edge ids behind each fired rule, in (at, id) order."""
    devices = {e['to'] for e in edges if e['kind'] == 'uses_device' and e['from'] == payer}
    neighbours, member, queue = {}, {payer}, [payer]
    if 'rule:componentSize' in reasons:
        for e in edges:
            neighbours.setdefault(e['from'], []).append(e['to'])
            neighbours.setdefault(e['to'], []).append(e['from'])
        while queue:
            for x in neighbours.get(queue.pop(), ()):
                if x not in member:
                    member.add(x)
                    queue.append(x)
    counts = {'rule:sharedDevice': lambda e: e['kind'] == 'uses_device' and e['to'] in devices,
              'rule:sharedAccount': lambda e: e['kind'] == 'account_link' and payer in (e['from'], e['to']),
              'rule:fanOut': lambda e: e['kind'] == 'payment' and e['from'] == payer,
              'rule:fanIn': lambda e: e['kind'] == 'payment' and e['to'] == payer,
              'rule:componentSize': lambda e: e['from'] in member}
    return [{'reasonCode': r, 'edgeIds': [e['id'] for e in edges if counts[r](e)]} for r in reasons]


def review_escalation(c):
    """Whether a declared policy sends one payment to human review; undetermined when the graph is too old to say no."""
    fields(c, SCORE_KEYS + ' graphUpdatedThrough reviewPolicy', 'fraudEscalation')
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    scored = ft.score_transaction({k: c[k] for k in SCORE_KEYS.split()})
    policy = _policy(c['reviewPolicy'], scored['ruleBaseline'])
    payment, points = scored['transaction'], scored['ruleScore']
    at = fg._ts(payment['at'], 'edges.at')
    age = max(0, int((at - fg._ts(c['graphUpdatedThrough'], 'graphUpdatedThrough')).total_seconds()))
    stale = age > policy['maxGraphAgeSeconds']
    reasons = ['policy:ruleScore'] if points >= policy['reviewAtOrAbovePoints'] else []
    if scored['payerHistory'] == 'new' and policy['newPayer'] == 'review' and not stale:
        reasons.append('policy:newPayer')
    outcome = 'escalate_to_review' if reasons else 'undetermined_stale_graph' if stale else 'do_not_escalate'
    admitted = [e for e in fg._edges(c['edges'], c['tenantId']) if e['at'] < at]
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'scoreVersion': ft.VERSION, 'scoringKernelVersion': fg.VERSION, 'tenantId': scored['tenantId'],
            'currency': scored['currency'], 'minorDigits': scored['minorDigits'], 'transaction': payment,
            'ruleScore': points, 'ruleScoreIsLowerBound': stale, 'payerHistory': scored['payerHistory'],
            'payerFeatures': scored['payerFeatures'], 'reviewPolicy': policy,
            'graph': {'updatedThrough': c['graphUpdatedThrough'], 'ageSeconds': age, 'stale': stale,
                      'admittedEdges': scored['admittedEdges'],
                      'withheldEdgesAtOrAfterPayment': scored['withheldEdgesAtOrAfterPayment']},
            'outcome': outcome, 'outcomeReasons': reasons, 'evidence': _evidence(admitted, payment['payer'],
                                                                              scored['reasonCodes']),
            'riskEstimate': scored['riskEstimate'],
            'escalation': 'caller_policy_on_uncalibrated_points; no action is taken and no payment is blocked or cleared'}
