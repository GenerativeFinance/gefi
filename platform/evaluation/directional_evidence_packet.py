"""Read-only evidence packet for GF-M51 (#163), GF-M53 (#165) and GF-M54 (#166).

The packet maps the named mechanical properties of the three directional models (GF-M51 position lag, GF-M53
confirmation lag, duplicate events and prior-only levels, GF-M54 purged label-feature separation) to:

- the retained attempt that measured each property, with its recorded criterion outcome, metric value, denominator
  and unit read verbatim and the outcome recomputed from the registered protocol criterion;
- the collected tests that check the property (unittest ids under the existing python lanes, checked to exist);
- the digests of every byte the declarations pin, recomputed here.

It also carries every retained non-pass forward unchanged (GF-M51 inconclusive final and development attempts, the
GF-M54 Python 3.11 reference replay that failed on three last-digit float differences) and lists what stays missing
with its decision owner.

Nothing here runs a producer, rescores a population, edits a declaration, protocol or attempt, or admits a result.
A changed pinned byte, a missing file, a contradicted outcome or a promoted status is refused (PacketError), never
written. The packet has no clock or revision field, so it regenerates byte-identically from the same bytes.

Usage (from platform/):
    python3 evaluation/directional_evidence_packet.py            # write evaluation/packets/gfm51-53-54-directional.json
    python3 evaluation/directional_evidence_packet.py --verify   # refuse if the committed packet differs
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Callable

PLATFORM = Path(__file__).resolve().parents[1]
PACKET_PATH = 'evaluation/packets/gfm51-53-54-directional.json'
PACKET_VERSION = 'directional-evidence-packet-1.0.0'


class PacketError(ValueError):
    """The packet cannot be built from these bytes; nothing is written."""


# Retained files that no declaration pins, but that the packet reads or carries. A changed digest is refused: these
# are frozen records, and a new record needs a new packet version, not an edited pin.
PINNED = {
    'services/quant-engine/declarations/trend-following-1.0.0.json': '04baf31441915e62805e3b525d469303cb3e003359f90dc6e28baa447f2ef468',
    'services/quant-engine/declarations/breakout-1.0.0.json': 'd4056c458cbe54b6dc42ca0aafbcf5f9df61f89f669ae26a1599e641e196dde5',
    'services/quant-engine/declarations/reversal-detector-1.0.0.json': '5bdbf4fd7825bfb49226b70889e9a23ca0cb08a668a266d04f9850ab8695e80c',
    'evaluation/results/gfm51-trend-following/retained-readback.json': 'da37b443060f25835f12a86845cdd0fb900580e048a1717abffe66029aa77a24',
    'evaluation/results/gfm54-purged-replay/reference-python311.json': '9edd87cac61f6b023a5a0436d64235e8b39b3f4435a0d7bbeb12c97c72b85a47',
}

# The statuses each retained record holds. The packet never promotes them: a different recorded value is refused.
EXPECTED = {
    'evaluation/results/gfm51-trend-following/development-attempt-1.json': {'status': 'inconclusive', 'admission': 'not_admitted'},
    'evaluation/results/gfm51-trend-following/final-attempt-1.json': {'status': 'inconclusive', 'admission': 'not_admitted'},
    'evaluation/results/gfm53-event-replay/attempt-1.json': {'status': 'passed', 'admission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
    'evaluation/results/gfm54-purged-replay/attempt-1.json': {'status': 'passed', 'admission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
    'evaluation/results/gfm54-purged-replay/reference-python311.json': {'status': 'failed'},
}

EVAL = 'evaluation/tests'
QUANT = 'services/quant-engine/tests'


def tests(path: str, cls: str, *names: str) -> list[dict]:
    """Collected unittest ids (module.Class.method) as the python lanes discover them, with their file."""
    return [{'file': path, 'id': f'{Path(path).stem}.{cls}.{name}'} for name in names]


MODELS = [
    {
        'experimentId': 'GF-M51', 'issue': 163, 'modelDefinitionId': 'model-trend-following-engine',
        'declaration': 'services/quant-engine/declarations/trend-following-1.0.0.json',
        'protocol': 'evaluation/protocols/gfm51-trend-following-v1.json',
        'attempts': ['evaluation/results/gfm51-trend-following/development-attempt-1.json',
                     'evaluation/results/gfm51-trend-following/final-attempt-1.json'],
        'carried': ['evaluation/results/gfm51-trend-following/retained-readback.json'],
        'properties': [
            {'id': 'position-lag',
             'statement': 'Exposure over (t, t+1] is the signal closed at t - executionLagBars + 1; no exposure reads a '
                          'bar after its signal close.',
             'criteria': ['replay-mismatch-count', 'lookahead-violation-count'],
             'tests': tests(f'{QUANT}/test_trend_following.py', 'TrendFollowingTests',
                            'test_future_bar_perturbation_cannot_change_past_exposure',
                            'test_shifted_timestamps_shift_positions_and_leakage_is_detectable')
                      + tests(f'{EVAL}/test_gfm51_trend_experiment.py', 'Market',
                              'test_exposure_is_lagged_signal', 'test_lookahead_check_passes_and_detects')
                      + tests(f'{EVAL}/test_trend_following_declaration.py', 'TrendFollowingDeclarationTests',
                              'test_exposure_is_the_lagged_closed_bar_signal')},
            {'id': 'roll-and-parameter-refusals',
             'statement': 'Roll closes without a roll, rolls without a roll close, fast >= slow windows and unsupported '
                          'rules are refused with their declared codes.',
             'criteria': ['planted-refusal-failure-count'],
             'tests': tests(f'{EVAL}/test_gfm51_trend_experiment.py', 'Market', 'test_plants')
                      + tests(f'{QUANT}/test_trend_following.py', 'TrendFollowingTests', 'test_contract_roll_continuity')},
            {'id': 'primary-sharpe-difference',
             'statement': 'Registered primary criterion. Carried as recorded; an interval spanning zero is inconclusive '
                          'and is never reported as a pass.',
             'criteria': ['sharpe-difference'],
             'tests': tests(f'{EVAL}/test_gfm51_trend_experiment.py', 'Protocol', 'test_stored_attempts_are_consistent')
                      + tests(f'{EVAL}/test_trend_following_declaration.py', 'TrendFollowingDeclarationTests',
                              'test_pins_bind_the_bytes_the_retained_attempts_measured')},
        ],
        'sharedReadbacks': [
            {'file': 'apps/api/src/model-results/trend-retained-reader.test.mjs',
             'test': 'GF-M51 shared discovery and coverage display the final decision without implying admission'},
        ],
    },
    {
        'experimentId': 'GF-M53', 'issue': 165, 'modelDefinitionId': 'model-breakout-signal-engine',
        'declaration': 'services/quant-engine/declarations/breakout-1.0.0.json',
        'protocol': 'evaluation/protocols/gfm53-event-replay-v1.json',
        'attempts': ['evaluation/results/gfm53-event-replay/attempt-1.json'],
        'carried': [],
        'properties': [
            {'id': 'confirmation-lag',
             'statement': 'Confirmation, failure and outcomes appear only at the bar where they became observable; a '
                          'next-bar paper entry never uses a later confirmation.',
             'criteria': ['timing-errors'],
             'tests': tests(f'{QUANT}/test_breakout.py', 'BreakoutTests',
                            'test_pre_event_levels_freeze_and_states_appear_only_when_observable')
                      + tests(f'{EVAL}/test_gfm53_event_replay.py', 'BreakoutEventReplayTests',
                              'test_prefixes_do_not_backdate_confirmation_or_outcomes',
                              'test_next_bar_paper_entry_does_not_use_later_confirmation',
                              'test_confirmation_cannot_enter_after_horizon_exhaustion')},
            {'id': 'duplicate-events',
             'statement': 'A same-direction crossing while that direction is unresolved (including its resolution bar) '
                          'is suppressed and counted; duplicate or out-of-order daily timestamps are refused.',
             'criteria': ['duplicate-errors'],
             'tests': tests(f'{QUANT}/test_breakout.py', 'BreakoutTests', 'test_duplicates_suppressed_opposite_directions_overlap')
                      + tests(f'{EVAL}/test_gfm53_event_replay.py', 'BreakoutEventReplayTests',
                              'test_resolution_bar_is_still_suppressed',
                              'test_duplicate_daily_timestamps_and_order_are_refused')},
            {'id': 'prior-only-levels',
             'statement': 'Resistance and support come from the lookback bars strictly before the event bar and are '
                          'frozen at the event; later bars cannot change them.',
             'criteria': ['prior-level-errors'],
             'tests': tests(f'{QUANT}/test_breakout.py', 'BreakoutTests', 'test_future_bars_cannot_change_frozen_event_fields')
                      + tests(f'{EVAL}/test_gfm53_event_replay.py', 'BreakoutEventReplayTests',
                              'test_hand_levels_confirmation_and_outcome_are_independent',
                              'test_future_values_do_not_change_earlier_state_or_levels')},
        ],
        'sharedReadbacks': [
            {'file': 'apps/api/src/model-results/breakout-retained-reader.test.mjs',
             'test': 'GF-M53 event replay reads back through shared discovery at its exact bytes as passed, not admitted'},
        ],
    },
    {
        'experimentId': 'GF-M54', 'issue': 166, 'modelDefinitionId': 'model-reversal-detector',
        'declaration': 'services/quant-engine/declarations/reversal-detector-1.0.0.json',
        'protocol': 'evaluation/protocols/gfm54-purged-replay-v1.json',
        'attempts': ['evaluation/results/gfm54-purged-replay/attempt-1.json'],
        'carried': ['evaluation/results/gfm54-purged-replay/reference-python311.json'],
        'properties': [
            {'id': 'purged-partitions',
             'statement': 'Training target windows that intersect a test target window are purged and embargo bars '
                          'follow each test partition; touching closed-interval boundaries are caught.',
             'criteria': ['purge-errors'],
             'tests': tests(f'{QUANT}/test_reversal_detector.py', 'ReversalDetectorTests',
                            'test_purge_and_embargo_prevent_overlapping_target_windows')
                      + tests(f'{EVAL}/test_gfm54_purged_replay.py', 'PurgedReversalReplayTests',
                              'test_purge_closed_intervals_catches_touching_boundary',
                              'test_outer_origins_do_not_share_target_windows')},
            {'id': 'label-availability',
             'statement': 'A turning-point label is usable only from its confirmation bar; independent exact labels '
                          'and first confirmations match.',
             'criteria': ['label-reference-errors'],
             'tests': tests(f'{QUANT}/test_reversal_detector.py', 'ReversalDetectorTests',
                            'test_hand_reference_labels_and_confirmation_bars')
                      + tests(f'{EVAL}/test_gfm54_purged_replay.py', 'PurgedReversalReplayTests',
                              'test_manual_labels_first_confirmation_and_maturity_are_independent')},
            {'id': 'feature-provenance',
             'statement': 'Features read prices up to their decision bar only; no future-only field is admitted as a '
                          'feature.',
             'criteria': ['feature-provenance-errors'],
             'tests': tests(f'{QUANT}/test_reversal_detector.py', 'ReversalDetectorTests',
                            'test_features_read_no_future_bars_and_leakage_trap_detects_future_reads')
                      + tests(f'{EVAL}/test_gfm54_purged_replay.py', 'PurgedReversalReplayTests',
                              'test_feature_allowlist_excludes_future_only_labels_and_hash')},
            {'id': 'future-controls',
             'statement': 'Future values cannot change earlier features or scores; shifted and unavailable sources are '
                          'refused, never forward-filled.',
             'criteria': ['future-control-errors'],
             'tests': tests(f'{EVAL}/test_gfm54_purged_replay.py', 'PurgedReversalReplayTests',
                            'test_shifted_source_with_fresh_digest_is_refused',
                            'test_delayed_source_abstains_then_recovers_without_forward_fill')},
        ],
        'sharedReadbacks': [
            {'file': 'ci/tests/registered-studies.test.mts',
             'test': 'reads back the retained GF-M54, GF-M56 and GF-M58 studies at their exact bytes and recorded outcomes'},
        ],
    },
]

# What stays missing. Owners are the decision owners named in the S15 brief and the decision register; nothing here
# records an answer, and a default is not applied.
BLOCKERS = [
    {'id': 'registered-empirical-study', 'models': ['GF-M51', 'GF-M53', 'GF-M54'], 'state': 'not_run',
     'requirement': 'Registered empirical studies on permitted point-in-time price, volume and futures roll histories.',
     'decisionOwner': 'repository owner and counsel', 'refs': ['#85', 'DEC-04 #1257']},
    {'id': 'thresholds-and-retrospective-access', 'models': ['GF-M51', 'GF-M53', 'GF-M54'], 'state': 'undecided',
     'requirement': 'Empirical thresholds and retrospective-access policy for those studies.',
     'decisionOwner': 'repository owner', 'refs': ['DEC-05 #1258']},
    {'id': 'shared-admission-registry-activation', 'models': ['GF-M51', 'GF-M53', 'GF-M54'], 'state': 'not_admitted',
     'requirement': 'Shared result admission, registry version, activation, API producer and UI availability '
                    '(acceptance criteria 2, 4 and the UI part of 6).',
     'decisionOwner': 'S09 (declaration and catalogue register), S13 (capability register and shared readers), S12 (pages)',
     'refs': ['#82']},
    {'id': 'scheduled-statistical-tier', 'models': ['GF-M51', 'GF-M53', 'GF-M54'], 'state': 'absent',
     'requirement': 'Scheduled or release tier for broader statistical work (acceptance criterion 5), including any '
                    'registration of this packet in a CI lane.',
     'decisionOwner': 'S02 (CI)', 'refs': []},
    {'id': 'gfm51-final-per-market-rows', 'models': ['GF-M51'], 'state': 'sealed_final_rows_not_retained',
     'requirement': 'Final-attempt per-market rows, window receipts and bootstrap draws were never retained; recovering '
                    'them needs a new execution under owner-approved admission handling.',
     'decisionOwner': 'repository owner via S01/S02', 'refs': ['#163']},
    {'id': 'gfm54-python311-reference', 'models': ['GF-M54'], 'state': 'failed',
     'requirement': 'The Python 3.11 reference replay stays failed. Any producer or rounding change needs a successor '
                    'version; none exists.',
     'decisionOwner': 'repository owner and the S08 numerical-fixture owner', 'refs': ['#166']},
    {'id': 'public-pages', 'models': ['GF-M54'], 'state': 'routed',
     'requirement': 'PR #744 (public reversal page) is merged; any further shared public page or status edit routes '
                    'through S11.',
     'decisionOwner': 'S11 (public templates and status mapping)', 'refs': ['#744']},
]


def default_read(rel: str) -> bytes:
    return (PLATFORM / rel).read_bytes()


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def recompute(criterion: dict, metric: dict) -> str:
    """The registered outcome of one criterion on its recorded metric."""
    operator, threshold, value = criterion['operator'], criterion['threshold'], metric['value']
    if value is None:
        return 'inconclusive'
    if operator == 'eq':
        return 'passed' if value == threshold else 'failed'
    if operator == 'gte' and criterion['id'] == 'sharpe-difference':
        # GF-M51 statusRule: passed if the interval's lower end is above 0, failed if its upper end is 0 or below.
        interval = metric['interval']
        if interval is None:
            return 'inconclusive'
        return 'passed' if interval['lower'] >= threshold else 'failed' if interval['upper'] <= 0 else 'inconclusive'
    raise PacketError(f"criterion_unsupported:{criterion['id']}:{operator}")


class Reader:
    def __init__(self, read: Callable[[str], bytes], pins: dict[str, str]):
        self._read, self.pins, self.digests = read, pins, {}

    def raw(self, rel: str) -> bytes:
        try:
            data = self._read(rel)
        except FileNotFoundError:
            raise PacketError(f'missing_file:{rel}') from None
        self.digests[rel] = sha(data)
        if rel in self.pins and self.digests[rel] != self.pins[rel]:
            raise PacketError(f'pin_mismatch:{rel}')
        return data

    def json(self, rel: str):
        try:
            return json.loads(self.raw(rel))
        except json.JSONDecodeError:
            raise PacketError(f'invalid_json:{rel}') from None

    def pinned(self, rel: str, expected: str) -> dict:
        actual = sha(self.raw(rel))
        if actual != expected:
            raise PacketError(f'pin_mismatch:{rel}')
        return {'path': rel, 'sha256': actual}


def expect(rel: str, field: str, recorded) -> None:
    want = EXPECTED[rel].get(field)
    if want is not None and recorded != want:
        raise PacketError(f'retained_status_changed:{rel}:{field}:{recorded!r}!={want!r}')


def attempt_record(reader: Reader, rel: str, protocol: dict, protocol_sha: str) -> dict:
    report = reader.json(rel)
    contract = report.get('contract')
    status = report['status'] if 'status' in report else contract['states']['computation'] if contract else None
    admission = report.get('admission', 'not_admitted' if contract else None)
    expect(rel, 'status', status)
    expect(rel, 'admission', admission)
    if 'fullModelExperimentStatus' in EXPECTED[rel]:
        expect(rel, 'fullModelExperimentStatus', report.get('fullModelExperimentStatus'))
    # Producers bind the protocol by the digest of its bytes or of its canonical JSON (sorted keys, no spaces).
    canonical = sha(json.dumps(protocol, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())
    recorded = report.get('protocolSha256')
    binding = 'bytes' if recorded == protocol_sha else 'canonical_json' if recorded == canonical else None
    if binding is None:
        raise PacketError(f'protocol_changed:{rel}')
    outcomes = contract['criterionOutcomes'] if contract else report['criterionOutcomes']
    metrics = report['metrics'] if isinstance(report['metrics'], dict) else {m['id']: m for m in report['metrics']}
    criteria = {}
    for criterion in protocol['criteria']:
        cid = criterion['id']
        if cid not in outcomes or criterion['metricId'] not in metrics:
            raise PacketError(f'criterion_missing:{rel}:{cid}')
        metric = metrics[criterion['metricId']]
        own = recompute(criterion, metric)
        if outcomes[cid] != own:
            raise PacketError(f'outcome_contradiction:{rel}:{cid}:{outcomes[cid]}!={own}')
        criteria[cid] = {'recordedOutcome': outcomes[cid], 'recomputedOutcome': own, 'operator': criterion['operator'],
                         'threshold': criterion['threshold'], 'value': metric['value'],
                         'denominator': metric.get('denominator'), 'unit': metric.get('unit'),
                         'interval': metric.get('interval')}
    record = {'path': rel, 'sha256': reader.digests[rel], 'experimentId': report.get('experimentId'),
              'protocolBinding': binding, 'recordedStatus': status, 'admission': admission,
              'fullModelExperimentStatus': report.get('fullModelExperimentStatus'),
              'stage': report.get('stage'), 'sourceRevision': report.get('sourceRevision'),
              'environment': report.get('environment'), 'criteria': criteria}
    if 'coverage' in report:
        record['coverage'] = report['coverage']
    return record


def carried_record(reader: Reader, rel: str) -> dict:
    report = reader.json(rel)
    record = {'path': rel, 'sha256': reader.digests[rel]}
    if rel.endswith('reference-python311.json'):
        expect(rel, 'status', report.get('status'))
        if not report.get('differences'):
            raise PacketError(f'retained_status_changed:{rel}:differences')
        record.update({'recordedStatus': report['status'], 'reason': report['reason'], 'scope': report['scope'],
                       'python': report['python'], 'producerMatchesBase': report['producerMatchesBase'],
                       'differences': report['differences']})
    else:
        record.update({'artifactValidation': report.get('artifactValidation'),
                       'attempts': [{'attempt': a.get('attempt'), 'admission': a.get('admission')}
                                    for a in report.get('attempts', [])]})
        if any(a['admission'] != 'not_admitted' for a in record['attempts']):
            raise PacketError(f'retained_status_changed:{rel}:admission')
    return record


def model_packet(reader: Reader, model: dict) -> dict:
    declaration = reader.json(model['declaration'])
    if declaration['experimentId'] != model['experimentId'] or declaration['issue'] != model['issue']:
        raise PacketError(f"declaration_identity:{model['declaration']}")
    producer = declaration['producer']
    pins = [reader.pinned(producer['path'], producer['sha256'])]
    pins += [reader.pinned(dep['path'], dep['sha256']) for dep in producer['dependencies']]
    evidence = declaration['evidence']
    evidence_pins = {key: reader.pinned(value['path'], value['sha256'])
                     for key, value in sorted(evidence.items()) if isinstance(value, dict)}
    if evidence['protocol']['path'] != model['protocol']:
        raise PacketError(f"protocol_path:{model['declaration']}")
    if evidence['sharedAdmission'] != 'not_admitted':
        raise PacketError(f"retained_status_changed:{model['declaration']}:sharedAdmission")
    protocol = reader.json(model['protocol'])
    attempts = [attempt_record(reader, rel, protocol, evidence_pins['protocol']['sha256']) for rel in model['attempts']]
    final = next((a for a in attempts if a['path'] == evidence['finalAttempt']['path']), None)
    if final is None:
        raise PacketError(f"final_attempt_unlisted:{model['experimentId']}")
    declared = evidence['finalOutcome']
    if declared not in (final['recordedStatus'], f"{final['recordedStatus']}_mechanical_criteria"):
        raise PacketError(f"retained_status_changed:{model['declaration']}:finalOutcome:{declared}")
    properties = []
    for prop in model['properties']:
        properties.append({'id': prop['id'], 'statement': prop['statement'],
                           'retained': [{'attempt': a['path'], 'criterion': cid, **a['criteria'][cid]}
                                        for a in attempts for cid in prop['criteria']],
                           'collectedTests': prop['tests']})
    return {
        'experimentId': model['experimentId'], 'issue': model['issue'], 'modelDefinitionId': model['modelDefinitionId'],
        'declaration': {'path': model['declaration'], 'sha256': reader.digests[model['declaration']],
                        'producerVersion': producer['version'], 'finalOutcome': declared,
                        'fullModelExperimentStatus': evidence.get('fullModelExperimentStatus'),
                        'sharedAdmission': evidence['sharedAdmission'],
                        'productAvailability': evidence['productAvailability'], 'population': evidence['population']},
        'producerPins': pins, 'evidencePins': evidence_pins,
        'attempts': attempts,
        'carried': [carried_record(reader, rel) for rel in model['carried']],
        'properties': properties,
        'sharedReadbacks': model['sharedReadbacks'],
        'blockers': [b['id'] for b in BLOCKERS if model['experimentId'] in b['models']],
    }


def build_packet(read: Callable[[str], bytes] = default_read, pins: dict[str, str] | None = None) -> dict:
    reader = Reader(read, PINNED if pins is None else pins)
    models = [model_packet(reader, model) for model in MODELS]
    missing = sorted(rel for rel in (pins if pins is not None else PINNED) if rel not in reader.digests)
    if missing:
        raise PacketError(f'pin_unread:{",".join(missing)}')
    return {
        'packet': PACKET_VERSION,
        'issues': [163, 165, 166],
        'scope': 'read_only_mechanical_evidence_map_synthetic_populations_no_empirical_performance_no_admission',
        'note': 'Every outcome is read from retained bytes and recomputed from its registered criterion; nothing is '
                'rerun, rescored or admitted. Passed mechanical criteria are not empirical performance.',
        'models': models,
        'blockers': BLOCKERS,
    }


def render(packet: dict) -> bytes:
    return (json.dumps(packet, indent=2, sort_keys=True, ensure_ascii=False) + '\n').encode()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--verify', action='store_true', help='refuse if the committed packet differs')
    args = parser.parse_args(argv)
    try:
        data = render(build_packet())
    except PacketError as error:
        print(f'refused: {error}', file=sys.stderr)
        return 2
    target = PLATFORM / PACKET_PATH
    if args.verify:
        if not target.exists() or target.read_bytes() != data:
            print(f'refused: {PACKET_PATH} differs from the regenerated packet', file=sys.stderr)
            return 1
        print(f'verified {PACKET_PATH} sha256={sha(data)}')
        return 0
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    print(f'wrote {PACKET_PATH} sha256={sha(data)}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
