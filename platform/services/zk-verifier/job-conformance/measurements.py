"""Evidence-only normalization of trusted host Rust supervisor observations.

These records cannot authorize job stop, acceptance, release, or ledger changes.
"""
import hashlib
import json
import math


def canonical(value):
    # Local evidence identity only, never a proof/statement encoding.
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False)


def number(value):
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise ValueError('invalid_observed_measurement')
    return value


def producer_sequence(observed):
    value = observed.get('observationSequence')
    if type(value) is not int or value < 0:
        raise ValueError('missing_producer_observation_sequence')
    return value


def merged_observations(execution):
    """Union of every ring snapshot taken for one execution, keyed by the producer's sequence.

    The supervisor stamps each record with a monotonic sequence when it is produced, so the same record has
    the same sequence in every snapshot even after older records are evicted from its 64-entry ring. A
    sequence that maps to different content in two snapshots is refused, never renumbered.
    """
    snapshots = [*execution.get('earlierObservationSnapshots', []), execution['outcome']['observations']]
    merged = {}
    for snapshot in snapshots:
        for observed in snapshot:
            sequence = producer_sequence(observed)
            if sequence in merged and canonical(merged[sequence]) != canonical(observed):
                raise ValueError('conflicting_producer_sequence')
            merged[sequence] = observed
    return [merged[k] for k in sorted(merged)]


def normalize(report):
    records = []
    for execution in report['executions']:
        identity = execution['execution']
        outcome = execution['outcome']
        # Pre-verification rejection is returned by the driver with an error
        # and cleanup observations, before WorkerClient builds its full result.
        # Its tuple comes from the already registered trusted host invocation.
        if 'execution' not in outcome and not isinstance(outcome.get('error'), str):
            raise ValueError('missing_execution_identity')
        if outcome.get('execution', identity) != identity:
            raise ValueError('execution_identity_mismatch')
        if execution['sourceRevision'] != report['sourceRevision']:
            raise ValueError('source_identity_mismatch')
        if execution['nativeBinarySha256'] not in [report['normalBinarySha256'], report['genuineWorkFixtureBinarySha256']]:
            raise ValueError('executable_identity_mismatch')
        if execution['driverSha256'] != report['driverSha256']:
            raise ValueError('driver_identity_mismatch')
        contexts = {}
        for observed in merged_observations(execution):
            sequence = producer_sequence(observed)
            pid = observed['pid']
            if type(pid) is not int or pid <= 0:
                raise ValueError('invalid_observed_pid')
            if observed.get('event') == 'worker_ready':
                contexts[pid] = (observed['key']['keyContextId'], observed['limits']['addressSpaceBytes'])
            if pid not in contexts:
                raise ValueError('missing_process_initialization')
            context, address = contexts[pid]
            if observed.get('key', {}).get('keyContextId', context) != context:
                raise ValueError('process_key_context_mismatch')
            proc, exit_ = observed.get('processObservation') or {}, observed.get('exit') or {}
            event = observed.get('event') or 'native_operation_observed'
            record = {'execution':identity, 'sourceRevision':execution['sourceRevision'],
                      'executionIdentitySource':'trusted_host_invocation', 'earlyRejection':outcome.get('error'),
                      'nativeBinarySha256':execution['nativeBinarySha256'], 'driverSha256':execution['driverSha256'],
                      'observationSequence':sequence, 'event':event, 'pid':pid, 'keyContextId':context,
                      'nativeOperationId':observed.get('jobId'),
                      'configuredPerProcessAddressSpaceBytes':number(address),
                      'observedProcessPeakRssBytes':number(proc['VmHWM']) if 'VmHWM' in proc else None,
                      'wait4ResidentLifetimePeakRssBytes':number(exit_['maximumResidentSetBytes']) if 'maximumResidentSetBytes' in exit_ else None,
                      'residentLifetimeUserCpuSeconds':number(exit_['userCpuSeconds']) if 'userCpuSeconds' in exit_ else None,
                      'residentLifetimeSystemCpuSeconds':number(exit_['systemCpuSeconds']) if 'systemCpuSeconds' in exit_ else None,
                      'nativeOperationWallSeconds':number(observed['wallSeconds']) if 'wallSeconds' in observed else None,
                      'reaped':exit_.get('reaped'), 'cleanupComplete':exit_.get('cleanupComplete'),
                      'perAttemptCpuSeconds':None, 'costMicros':None, 'gpuUsage':None,
                      'scope':'Resident lifetime includes setup and prior operations; operation wall time excludes setup. No container-wide accounting.'}
            locator = {k:record[k] for k in ['execution','sourceRevision','nativeBinarySha256','driverSha256','observationSequence']}
            record['observationId'] = hashlib.sha256(canonical(locator).encode()).hexdigest()
            records.append(record)
    return records


def reconcile(records):
    """Order-independent evidence replay. Unknown deltas stay unknown."""
    unique = {}
    for record in records:
        identity = record['observationId']
        if identity in unique and canonical(unique[identity]) != canonical(record):
            raise ValueError('conflicting_duplicate_observation')
        unique[identity] = record
    ordered = sorted(unique.values(), key=lambda r: (canonical(r['execution']), r['observationSequence']))
    attempts = {}
    bindings = {}
    for record in ordered:
        key = canonical(record['execution'])
        binding = tuple(record[k] for k in ['sourceRevision','nativeBinarySha256','driverSha256'])
        if key in bindings and bindings[key] != binding:
            raise ValueError('attempt_source_binding_conflict')
        bindings[key] = binding
        summary = attempts.setdefault(key, {'execution':record['execution'], 'processes':{}, 'peakObservedRssBytes':None,
                                          'perAttemptCpuSeconds':None,'costMicros':None,'gpuUsage':None})
        process_key = f"{record['pid']}:{record['keyContextId']}"
        process = summary['processes'].setdefault(process_key, {'residentLifetimeUserCpuSeconds':None,'residentLifetimeSystemCpuSeconds':None})
        for field in ['residentLifetimeUserCpuSeconds','residentLifetimeSystemCpuSeconds']:
            value = record[field]
            if value is not None: process[field] = max(process[field] or 0, number(value))
        for field in ['observedProcessPeakRssBytes','wait4ResidentLifetimePeakRssBytes']:
            if record[field] is not None: summary['peakObservedRssBytes'] = max(summary['peakObservedRssBytes'] or 0, number(record[field]))
    return {'records':ordered,'attempts':list(attempts.values()),'duplicatesIgnored':len(records)-len(unique),
            'authority':'evidence_only_no_acceptance_or_executionStopped_authority'}
