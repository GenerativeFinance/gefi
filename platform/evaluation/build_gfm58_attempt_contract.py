"""Restate the retained GF-M58 frozen-pairs attempt (#835) in the shared #73 criteria form.

Every metric is read from the unchanged attempt bytes; nothing is re-run, re-sampled or re-scored. The decisive
criterion is the registered inference rule verbatim: pass only when the whole-case bootstrap lower bound is strictly
above zero, fail when the upper bound is strictly below zero, otherwise inconclusive (shared operator `gt 0`).
The coverage gates the protocol requires are projected as counts the attempt records.
"""
import hashlib
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PROTOCOL = PLATFORM / 'evaluation/protocols/gfm58-frozen-pairs-v1.json'
ATTEMPT = PLATFORM / 'evaluation/results/gfm58-frozen-pairs/attempt-1.json'
CONTRACT = ATTEMPT.with_name('attempt-1.contract.json')


def build():
    protocol_bytes, attempt_bytes = PROTOCOL.read_bytes(), ATTEMPT.read_bytes()
    protocol, attempt = json.loads(protocol_bytes), json.loads(attempt_bytes)
    protocol_sha = hashlib.sha256(protocol_bytes).hexdigest()
    if attempt['protocolSha256'] != protocol_sha:
        raise SystemExit('retained attempt is not bound to the registered protocol bytes')
    cases, primary = attempt['cases'], attempt['primaryCases']
    returns = [cases[c]['metrics']['netReturnOnCapital'] for c in primary]
    if len(primary) != attempt['sampleSize'] or abs(sum(returns) / len(returns) - attempt['meanNetReturnVersusCash']) > 1e-15:
        raise SystemExit('retained effect is not the mean of the primary cases')
    ordinary, delayed, recalled = (cases[k]['trades'][0] for k in ('reversion-a', 'delayed-fill', 'borrow-recall'))
    capital = protocol['capitalPerPairUsd']
    criteria = [
        {'id': 'net-return-versus-cash-above-zero', 'metricId': 'mean-net-return-versus-cash', 'unit': f'fraction of USD {capital} capital',
         'operator': 'gt', 'threshold': protocol['thresholds']['minimumEffectOverCash'],
         'description': 'Registered inference rule verbatim: pass only when the 95% whole-case bootstrap lower bound is strictly above zero; '
                        'fail when the upper bound is strictly below zero; otherwise inconclusive.'},
        {'id': 'all-cases-retained', 'metricId': 'retained-case-count', 'unit': 'cases', 'operator': 'eq', 'threshold': len(protocol['population']),
         'description': 'Coverage: all registered synthetic cases are retained (six primary plus the matched delay and recall stresses).'},
        {'id': 'structural-break-stop', 'metricId': 'structural-break-stop-exits', 'unit': 'trades', 'operator': 'gte', 'threshold': 1,
         'description': 'Coverage: the structural-break case exercises the stop.'},
        {'id': 'delayed-fill-later', 'metricId': 'delayed-fill-extra-entry-bars', 'unit': 'bars', 'operator': 'gt', 'threshold': 0,
         'description': 'Coverage: the matched delay keeps the same first decision and fills later than the ordinary case.'},
        {'id': 'borrow-recall-early-close', 'metricId': 'borrow-recall-early-exits', 'unit': 'trades', 'operator': 'gte', 'threshold': 1,
         'description': 'Coverage: the matched recall closes an entered trade before its scheduled exit on the short-leg availability timestamp.'},
    ]
    same_decision = delayed['decisionUtc'] == ordinary['decisionUtc']
    metrics = [
        {'id': 'mean-net-return-versus-cash', 'unit': f'fraction of USD {capital} capital', 'value': attempt['meanNetReturnVersusCash'],
         'interval': attempt['bootstrap95PercentileInterval'], 'denominator': attempt['sampleSize']},
        {'id': 'retained-case-count', 'unit': 'cases', 'value': len(cases), 'interval': None, 'denominator': None},
        {'id': 'structural-break-stop-exits', 'unit': 'trades', 'value': sum(t['exitReason'] == 'stop' for t in cases['structural-break']['trades']),
         'interval': None, 'denominator': len(cases['structural-break']['trades'])},
        {'id': 'delayed-fill-extra-entry-bars', 'unit': 'bars',
         'value': (delayed['entryBar'] - delayed['decisionBar']) - (ordinary['entryBar'] - ordinary['decisionBar']) if same_decision else None,
         'interval': None, 'denominator': None},
        {'id': 'borrow-recall-early-exits', 'unit': 'trades',
         'value': sum(t['exitReason'] == 'borrow_recalled' and t['exitUtc'] < t['scheduledExitUtc'] for t in cases['borrow-recall']['trades']),
         'interval': None, 'denominator': len(cases['borrow-recall']['trades'])},
    ]
    contract = {
        'registeredStatus': attempt['syntheticOutcome'],
        'criteria': criteria, 'metrics': metrics,
        'limitations': [
            'Projection of the immutable retained synthetic paper attempt (#835). Its bytes, protocol and recorded syntheticOutcome are unchanged.',
            'The bootstrap interval is the attempt\'s own 95% nearest-rank whole-case interval (4096 resamples, seed 170) over six fixed synthetic cases; it carries no market coverage claim.',
            'Coverage gates are counts read from the retained cases; ledger reconciliation and clock checks are enforced by the study runner, which refuses to write an attempt that fails them.',
            'The registered empirical GF-M58 experiment stays not_run. This validates the evidence criteria only; it admits no dataset and activates no model.'],
        'sourceProtocolSha256': protocol_sha,
        'sourceReportSha256': hashlib.sha256(attempt_bytes).hexdigest()}
    return contract


if __name__ == '__main__':
    text = json.dumps(build(), indent=2) + '\n'
    if sys.argv[1:] == ['--check']:
        sys.exit(0 if CONTRACT.read_text() == text else 'contract differs from the retained attempt projection')
    CONTRACT.write_text(text)
