"""Bounded, environment-dependent wall-clock latency measurement for model-local functions.

The numbers this returns depend on the machine, its load and the Python build. They are measurements of one
environment, never conformance values, so tests may check structure and bounds but must not assert timings.
"""
import os
import platform
import sys
import time
from .cash import NumericalError

VERSION = 'latency-probe-1.0.0'
MAX_REPETITIONS = 1000
MAX_TOTAL_NS = 30_000_000_000  # declared compute bound: 30 s of measured calls per probe
UNITS = {'latency': 'integer nanoseconds of wall-clock time (time.perf_counter_ns)',
         'percentile': 'nearest-rank: the ceil(p/100 * n)-th smallest sample'}


def _rank(sorted_samples, p):
    n = len(sorted_samples)
    k = -(-p * n // 100)  # ceil(p * n / 100) with integers only
    return sorted_samples[max(1, k) - 1]


def environment():
    return {'python': sys.version.split()[0], 'implementation': platform.python_implementation(),
            'platform': platform.platform(), 'machine': platform.machine(), 'cpuCount': os.cpu_count()}


def measure(fn, inputs, repetitions, warmup=1):
    """Call fn(x) for every x in inputs, `repetitions` times, after `warmup` unmeasured passes.

    Returns nearest-rank p50/p95/p99, min, max and the sample count, plus the environment identity.
    Stops early, and says so, if the declared total-time bound is reached.
    """
    if type(repetitions) is not int or not 1 <= repetitions <= MAX_REPETITIONS:
        raise NumericalError('REPETITION_RANGE', 'repetitions')
    if type(warmup) is not int or not 0 <= warmup <= 10:
        raise NumericalError('WARMUP_RANGE', 'warmup')
    if not isinstance(inputs, list) or not inputs:
        raise NumericalError('LATENCY_INPUTS', 'inputs')
    for _ in range(warmup):
        for x in inputs:
            fn(x)
    samples, total, truncated = [], 0, False
    for _ in range(repetitions):
        for x in inputs:
            start = time.perf_counter_ns()
            fn(x)
            elapsed = time.perf_counter_ns() - start
            samples.append(elapsed)
            total += elapsed
            if total >= MAX_TOTAL_NS:
                truncated = True
                break
        if truncated:
            break
    ordered = sorted(samples)
    return {'probeVersion': VERSION, 'measurementKind': 'environment_dependent_wall_clock',
            'samples': len(ordered), 'repetitionsRequested': repetitions, 'inputsPerRepetition': len(inputs),
            'warmupPasses': warmup, 'truncatedAtComputeBound': truncated, 'computeBoundNs': MAX_TOTAL_NS,
            'p50Ns': _rank(ordered, 50), 'p95Ns': _rank(ordered, 95), 'p99Ns': _rank(ordered, 99),
            'minNs': ordered[0], 'maxNs': ordered[-1], 'units': UNITS, 'environment': environment(),
            'claim': 'single-environment measurement; not a service-level objective or a cross-machine comparison'}
