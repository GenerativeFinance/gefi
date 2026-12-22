"""Research readback for deterministic liquidity shocks and synthetic cash cohorts."""
from gefi_quant.cash import NumericalError, amount
from gefi_quant.liquidity_stress import liquidity_stress
from gefi_quant.reference_common import decimal, nonnegative, ratio


def reverse_reserve_stress(reference, declines, delay_days, reserve_minor):
    """Find the least declared revenue decline breaching an end-of-day free-cash floor."""
    reserve = nonnegative(reserve_minor, 'reserveMinor')
    if not isinstance(declines, list) or not 1 <= len(declines) <= 100:
        raise NumericalError('STRESS_GRID_LIMIT', 'declines')
    factors = [decimal(value, f'declines.{i}') for i, value in enumerate(declines)]
    if factors[0] != 0 or factors[-1] > 1 or any(a >= b for a, b in zip(factors, factors[1:])):
        raise NumericalError('STRESS_GRID_ORDER', 'declines')
    if reference['requestedAssurance'] != 'none' or reference['collateral']:
        raise NumericalError('REVERSE_STRESS_SCOPE', 'reference')
    if reference['scenario']['inflowMultiplier'] != '1' or reference['scenario']['inflowDelayDays'] != 0:
        raise NumericalError('ALREADY_STRESSED_REFERENCE', 'reference.scenario')

    observations = []
    for value, decline in zip(declines, factors, strict=True):
        # The validated decimal has at most 12 fractional places. Its complement is exact.
        whole, fraction = divmod(int((1 - decline) * 10**12), 10**12)
        scenario = {**reference['scenario'], 'inflowMultiplier': f'{whole}.{fraction:012d}',
                    'inflowDelayDays': delay_days}
        result = liquidity_stress({**reference, 'scenario': scenario})
        stopped = result['firstUnmetObligation']
        # A truncated day has no closing balance for all scheduled obligations.
        settled_days = result['periods'][:-1] if stopped else result['periods']
        breach = next((day for day in settled_days if int(day['free']['closingMinor']) < reserve), None)
        state = 'breach' if breach else 'unresolved' if stopped else 'no_breach'
        observations.append({'decline': value, 'state': state, 'breach': breach, 'liquidity': result})

    threshold, status = None, 'not_reached_on_grid'
    for i, observed in enumerate(observations):
        if observed['state'] == 'unresolved':
            status = 'threshold_unavailable_after_unsettled_obligation'
            break
        if observed['state'] == 'breach':
            threshold = observed['decline']
            status = 'first_breaching_grid_step' if i else 'at_grid_origin'
            break
    return {'scope': 'deterministic_declared_grid_no_probability', 'reserveMinor': reserve_minor,
            'currency': reference['currency'], 'minorDigits': reference['minorDigits'],
            'horizonEndExclusive': reference['horizonEndExclusive'], 'collectionDelayDays': delay_days,
            'status': status, 'firstBreachingDecline': threshold, 'observations': observations}


def summarize_path_closings(requested_count, completed, excluded, weights=None):
    """Summarize cash for one pinned horizon, or retain exclusions and withhold the tail."""
    if type(requested_count) is not int or not 1 <= requested_count <= 5000:
        raise NumericalError('PATH_LIMIT', 'requestedCount')
    ids = set(range(1, requested_count + 1))
    if (any(type(key) is not int for key in (*completed, *excluded))
            or (set(completed) & set(excluded)) or (set(completed) | set(excluded)) != ids):
        raise NumericalError('PATH_PARTITION', 'paths')
    if any(not isinstance(reason, str) or not reason.strip() for reason in excluded.values()):
        raise NumericalError('EXCLUSION_REASON_REQUIRED', 'excluded')
    values = {key: amount(value, f'paths.{key}.closingMinor') for key, value in completed.items()}
    result = {'requestedCount': requested_count, 'completedCount': len(values),
              'excluded': dict(sorted(excluded.items())),
              'sampleTail': {'status': 'unavailable', 'reason': 'INCOMPLETE_PATH_POPULATION'},
              'weightedExpectation': {'status': 'unavailable', 'reason': 'INCOMPLETE_PATH_POPULATION'}}
    if excluded:
        return result

    rank = (requested_count + 19) // 20
    result['sampleTail'] = {'status': 'computed', 'kind': 'unweighted_sample_quantile',
                            'quantile': '0.05', 'rank': rank,
                            'closingMinor': str(sorted(values.values())[rank - 1])}
    if weights is None:
        reason = 'WEIGHTS_NOT_DECLARED'
    elif set(weights) != ids or any(type(key) is not int for key in weights):
        reason = 'WEIGHT_POPULATION_MISMATCH'
    else:
        numeric = {key: decimal(value, f'weights.{key}') for key, value in weights.items()}
        if all(0 <= weight <= 1 for weight in numeric.values()) and sum(numeric.values()) == 1:
            expectation = sum(numeric[key] * value for key, value in values.items())
            result['weightedExpectation'] = {'status': 'computed', 'kind': 'supplied_weighted_sample_mean',
                                             'closingMinor': ratio(expectation)}
            return result
        reason = 'WEIGHTS_NOT_PROBABILITY_MASS'
    result['weightedExpectation']['reason'] = reason
    return result
