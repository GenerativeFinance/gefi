"""GF-M88 bounded correlated synthetic GBM index paths, portable PCG32 core."""

from __future__ import annotations

from datetime import timedelta
import math
import re
import statistics

from .cash import NumericalError, day, integer
from .debt import _fields
from .cap_table import _id


class PCG32:
    """PCG XSH-RR 64/32 with standard two-step seed/stream initialization."""

    mask = (1 << 64) - 1

    def __init__(self, seed: int, stream: int):
        self.state = 0
        self.increment = ((stream << 1) | 1) & self.mask
        self.spare = None
        self.next_u32()
        self.state = (self.state + seed) & self.mask
        self.next_u32()

    def next_u32(self):
        old = self.state
        self.state = (old * 6364136223846793005 + self.increment) & self.mask
        shifted = (((old >> 18) ^ old) >> 27) & 0xFFFFFFFF
        rotation = old >> 59
        return ((shifted >> rotation) | (shifted << ((-rotation) & 31))) & 0xFFFFFFFF

    def normal(self):
        if self.spare is not None:
            value, self.spare = self.spare, None
            return value
        u, v = (self.next_u32() + 0.5) / 2**32, (self.next_u32() + 0.5) / 2**32
        radius, angle = math.sqrt(-2 * math.log(u)), 2 * math.pi * v
        self.spare = radius * math.sin(angle)
        return radius * math.cos(angle)


def _u64(value, name, maximum=(1 << 64) - 1):
    if (
        not isinstance(value, str)
        or not re.fullmatch(r"0|[1-9][0-9]{0,19}", value)
        or int(value) > maximum
    ):
        raise NumericalError("INVALID_RNG_INTEGER", name)
    return int(value)


def _cholesky(correlation, n):
    if (
        not isinstance(correlation, list)
        or len(correlation) != n
        or any(not isinstance(r, list) or len(r) != n for r in correlation)
    ):
        raise NumericalError("CORRELATION_SHAPE", "correlation")
    for i, row in enumerate(correlation):
        for j, value in enumerate(row):
            if (
                type(value) not in (int, float)
                or not math.isfinite(value)
                or abs(value) > 1
                or (i == j and value != 1)
            ):
                raise NumericalError("INVALID_CORRELATION", "correlation")
    if any(
        abs(correlation[i][j] - correlation[j][i]) > 1e-12
        for i in range(n)
        for j in range(n)
    ):
        raise NumericalError("INVALID_CORRELATION", "correlation")
    lower = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1):
            residual = correlation[i][j] - sum(
                lower[i][k] * lower[j][k] for k in range(j)
            )
            if i == j:
                if residual < -1e-12:
                    raise NumericalError("CORRELATION_NOT_PSD", "correlation")
                lower[i][j] = math.sqrt(max(0, residual))
            elif lower[j][j]:
                lower[i][j] = residual / lower[j][j]
            elif abs(residual) > 1e-12:
                raise NumericalError("CORRELATION_NOT_PSD", "correlation")
    return lower


def _quantile(values, p):
    ordered = sorted(values)
    x = (len(ordered) - 1) * p
    i = int(x)
    return ordered[i] + (ordered[min(i + 1, len(ordered) - 1)] - ordered[i]) * (x - i)


def monte_carlo(config):
    _fields(
        config,
        {
            "process",
            "currency",
            "stateUnit",
            "timeBasis",
            "startDate",
            "stepDays",
            "steps",
            "paths",
            "rng",
            "seed",
            "stream",
            "driftConvention",
            "states",
            "correlation",
            "samplePaths",
        },
        "monteCarlo",
    )
    if (
        config["process"] != "correlated_geometric_index"
        or config["currency"] is not None
        or config["stateUnit"] != "dimensionless_index_level"
        or config["timeBasis"] != "ACT/365F"
        or config["rng"] != "pcg32-xsh-rr-64-32-box-muller-v1"
        or config["driftConvention"] not in ("arithmetic_sde_drift", "log_return_mean")
    ):
        raise NumericalError("UNSUPPORTED_SIMULATION_POLICY", "policy")
    start = day(config["startDate"], "startDate")
    step = integer(config["stepDays"], 1, 366, "stepDays")
    steps = integer(config["steps"], 1, 120, "steps")
    paths = integer(config["paths"], 1, 20000, "paths")
    samples = integer(config["samplePaths"], 0, min(paths, 5), "samplePaths")
    states = config["states"]
    if not isinstance(states, list) or not 1 <= len(states) <= 8:
        raise NumericalError("STATE_LIMIT", "states")
    if paths * steps * len(states) > 250000:
        raise NumericalError("SIMULATION_RESOURCE_LIMIT", "paths_steps_states")
    try:
        end = start + timedelta(days=step * steps)
    except OverflowError as error:
        raise NumericalError("DATE_RANGE", "steps") from error
    seen = set()
    parameters = []
    for state in states:
        _fields(
            state,
            {"id", "initialLevel", "annualDriftPpm", "annualVolatilityPpm"},
            "state",
        )
        identity = _id(state["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_STATE", identity)
        seen.add(identity)
        initial = state["initialLevel"]
        if (
            type(initial) not in (int, float)
            or not math.isfinite(initial)
            or not 0 < initial <= 1e12
        ):
            raise NumericalError("INITIAL_INDEX_DOMAIN", identity)
        mu = integer(state["annualDriftPpm"], -1000000, 1000000, "annualDriftPpm") / 1e6
        sigma = (
            integer(state["annualVolatilityPpm"], 0, 2000000, "annualVolatilityPpm")
            / 1e6
        )
        log_mu = (
            mu - sigma * sigma / 2
            if config["driftConvention"] == "arithmetic_sde_drift"
            else mu
        )
        if (
            2 * math.log(initial)
            + (2 * log_mu + 2 * sigma * sigma) * steps * step / 365
            > 600
        ):
            raise NumericalError("ANALYTIC_MOMENT_RANGE", "states")
        parameters.append((initial, mu, sigma, log_mu))
    lower = _cholesky(config["correlation"], len(states))
    rng = PCG32(
        _u64(config["seed"], "seed"), _u64(config["stream"], "stream", (1 << 63) - 1)
    )
    terminals = [[] for _ in states]
    sums = [[0.0] * len(states) for _ in range(steps)]
    saved = []
    dt = step / 365
    for path in range(paths):
        levels = [p[0] for p in parameters]
        points = [list(levels)]
        for t in range(steps):
            normals = [rng.normal() for _ in states]
            for j, (_, mu, sigma, log_mu) in enumerate(parameters):
                z = sum(lower[j][k] * normals[k] for k in range(j + 1))
                try:
                    levels[j] *= math.exp(log_mu * dt + sigma * math.sqrt(dt) * z)
                except OverflowError as error:
                    raise NumericalError(
                        "NONFINITE_SIMULATED_PATH", "states"
                    ) from error
                if not math.isfinite(levels[j]) or levels[j] <= 0:
                    raise NumericalError("NONFINITE_SIMULATED_PATH", "states")
                sums[t][j] += levels[j]
            if path < samples:
                points.append(list(levels))
        for j, value in enumerate(levels):
            terminals[j].append(value)
        if path < samples:
            saved.append({"pathIndex": path, "levels": points})
    results = []
    for j, state in enumerate(states):
        values = terminals[j]
        initial, mu, sigma, log_mu = parameters[j]
        horizon = steps * dt
        analytic_mean = initial * math.exp((log_mu + sigma * sigma / 2) * horizon)
        second = initial**2 * math.exp((2 * log_mu + 2 * sigma * sigma) * horizon)
        mean = statistics.fmean(values)
        variance = statistics.variance(values) if paths > 1 else None
        batches = 16 if paths >= 256 else 0
        size = paths // batches if batches else 0
        quantiles = []
        for percentile in (0.05, 0.25, 0.5, 0.75, 0.95):
            batch = [
                _quantile(values[b * size : (b + 1) * size], percentile)
                for b in range(batches)
            ]
            quantiles.append(
                {
                    "probability": percentile,
                    "level": _quantile(values, percentile),
                    "standardError": (
                        statistics.stdev(batch) / math.sqrt(batches)
                        if batches
                        else None
                    ),
                }
            )
        results.append(
            {
                "id": state["id"],
                "terminalMean": mean,
                "terminalSecondMoment": statistics.fmean(v * v for v in values),
                "terminalSampleVariance": variance,
                "meanStandardError": (
                    math.sqrt(variance / paths) if variance is not None else None
                ),
                "analyticMean": analytic_mean,
                "analyticSecondMoment": second,
                "quantiles": quantiles,
                "quantileStandardErrorMethod": (
                    "16_equal_nonoverlapping_batch_quantiles"
                    if batches
                    else "unavailable_requires_256_paths"
                ),
                "batchPathsUsed": batches * size,
                "meanErrorFromDeclaredProcess": mean - analytic_mean,
            }
        )
    return {
        "model": "GF-M88",
        "modelVersion": "monte-carlo-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "method": "synthetic_correlated_geometric_index",
        "rng": config["rng"],
        "seed": config["seed"],
        "stream": config["stream"],
        "stateUnit": config["stateUnit"],
        "timeBasis": config["timeBasis"],
        "driftConvention": config["driftConvention"],
        "startDate": start.isoformat(),
        "endDate": end.isoformat(),
        "paths": paths,
        "steps": steps,
        "failedSampleCount": 0,
        "terminal": results,
        "meanPath": [[value / paths for value in row] for row in sums],
        "samplePaths": saved,
        "convergenceStatus": "precision_reported_no_universal_acceptance_threshold",
        "runtimeStatus": "measured_by_runner_not_pure_function",
        "replayScope": "pinned_python_platform_math_environment",
        "calibrationStatus": "not_calibrated",
        "trainedGenerativeModel": False,
    }
