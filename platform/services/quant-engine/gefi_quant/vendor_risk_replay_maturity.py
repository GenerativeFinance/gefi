"""Point-in-time validation for the labelled outcome side of vendor replay."""
from datetime import timedelta

from .cash import NumericalError, day, integer
from .forecast_common import rows
from .reference_common import blocked, fields, identity, metadata
from .vendor_risk import MAX_CHECKPOINTS, MAX_RECORDS, replay_incidents

VERSION = 'vendor-risk-replay-2.0.0'


def replay_mature_incidents(config):
    """Score only checkpoint windows covered by the frozen incident source."""
    fields(config, 'labelSnapshotId evidenceAsOf outcomesCompleteThrough replay', 'matureVendorReplay')
    identity(config['labelSnapshotId'], 'labelSnapshotId')
    as_of = day(config['evidenceAsOf'], 'evidenceAsOf')
    complete = day(config['outcomesCompleteThrough'], 'outcomesCompleteThrough')
    if complete > as_of:
        raise NumericalError('FUTURE_OUTCOME_COMPLETENESS', 'outcomesCompleteThrough')
    request = config['replay']
    fields(request, 'currency minorDigits ruleSet vendors evidence incidents checkpoints horizonDays requestedAssurance', 'replay')
    meta = metadata({**config, 'requestedAssurance': request['requestedAssurance']}, 'GF-M09', VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    horizon = integer(request['horizonDays'], 1, 3660, 'replay.horizonDays')
    checkpoints = [day(value, f'replay.checkpoints.{i}') for i, value in
                   enumerate(rows(request['checkpoints'], 'replay.checkpoints', MAX_CHECKPOINTS, 1))]
    if any(a >= b for a, b in zip(checkpoints, checkpoints[1:])):
        raise NumericalError('CHECKPOINT_ORDER', 'replay.checkpoints')
    mature, pending = [], []
    for checkpoint in checkpoints:
        try:
            end = checkpoint + timedelta(days=horizon)
        except OverflowError as error:
            raise NumericalError('DATE_RANGE', 'replay.checkpoints') from error
        if end <= complete:
            mature.append(checkpoint.isoformat())
        else:
            pending.append({'checkpoint': checkpoint.isoformat(), 'requiredThrough': end.isoformat(),
                            'reason': 'OUTCOME_WINDOW_NOT_MATURE'})
    known_incidents = []
    for i, incident in enumerate(rows(request['incidents'], 'replay.incidents', MAX_RECORDS)):
        path = f'replay.incidents.{i}'
        fields(incident, 'id vendorId occurredOn reportedOn severity', path)
        reported = day(incident['reportedOn'], f'{path}.reportedOn')
        occurred = day(incident['occurredOn'], f'{path}.occurredOn')
        if occurred > reported:
            raise NumericalError('REPORTED_BEFORE_OCCURRED', f'{path}.reportedOn')
        if reported <= as_of:
            known_incidents.append(incident)
    return {**meta, 'labelSnapshotId': config['labelSnapshotId'], 'evidenceAsOf': config['evidenceAsOf'],
            'outcomesCompleteThrough': config['outcomesCompleteThrough'],
            'status': 'scored_mature_checkpoints' if mature else 'inconclusive_no_mature_checkpoints',
            'matureCheckpoints': mature, 'pendingCheckpoints': pending,
            'replay': replay_incidents({**request, 'checkpoints': mature, 'incidents': known_incidents}) if mature else None,
            'limitations': ['Outcome completeness is declared by the caller and requires independent source evidence.',
                            'An alert without a recorded incident is an evaluation outcome for this window, not vendor clearance.']}
