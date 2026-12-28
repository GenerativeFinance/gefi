"""GF-M55 macro surprise signal 1.2.0: the latest period decides, and every number is exact until it is reported.

Earlier versions take the period whose first release came last. A delayed old number then replaces a newer one. Here the
latest period counts, as their declarations say, and a late release of an older period is old news. Input, output and
all other rules are those of 1.1.0. Sums over events and roots are taken with 50 digits. Each reported number is the
nearest binary64 number.
"""
from decimal import Context, Decimal
from fractions import Fraction

from .cash import NumericalError, day, integer
from .macro_signal_110 import period_start
from .reference_common import blocked, decimal, fields, identity, metadata

VERSION = 'macro-signal-1.2.0'
ZERO = Fraction(0)
DIGITS = Context(prec=50)


def _within(value, field, lower, upper, open_lower=False):
    result = decimal(value, field)
    if not lower <= result <= upper or open_lower and result == lower:
        raise NumericalError('VALUE_RANGE', field)
    return result


def _listed(value, most, code, field):
    if not isinstance(value, list) or not 1 <= len(value) <= most:
        raise NumericalError(code, field)
    return value


def _series(rows):
    result = {}
    for row in _listed(rows, 50, 'SERIES_COUNT', 'series'):
        fields(row, 'id theme sign scale', 'series')
        if type(row['sign']) is not int or row['sign'] not in (1, -1):
            raise NumericalError('SERIES_SIGN', 'series.sign')
        name = identity(row['id'], 'series.id')
        if name in result:
            raise NumericalError('DUPLICATE_ID', 'series.id')
        result[name] = (identity(row['theme'], 'series.theme'), row['sign'], _within(row['scale'], 'series.scale', 0, 10 ** 6, True))
    return result


def _periods(c, series):
    """For each series: {period: (first day, sorted [(published, value)])}."""
    result = {name: {} for name in series}
    for row in _listed(c['releases'], 5000, 'RELEASE_COUNT', 'releases'):
        fields(row, 'series period value publishedOn', 'releases')
        name, period = identity(row['series'], 'releases.series'), identity(row['period'], 'releases.period')
        if name not in series:
            raise NumericalError('UNKNOWN_SERIES', 'releases.series')
        published, start = day(row['publishedOn'], 'releases.publishedOn'), period_start(period)
        if published < start:
            raise NumericalError('RELEASE_BEFORE_PERIOD', f'releases.{name}.{period}')
        vintages = result[name].setdefault(period, (start, []))[1]
        if any(published == other for other, _ in vintages):
            raise NumericalError('DUPLICATE_VINTAGE', 'releases')
        vintages.append((published, _within(row['value'], 'releases.value', -10 ** 6, 10 ** 6)))
    for name, periods in result.items():
        if len({'Q' in period for period in periods}) > 1:
            raise NumericalError('MIXED_PERIODS', f'releases.{name}')
        for _, vintages in periods.values():
            vintages.sort()
    return result


def _consensus(rows, periods):
    if not isinstance(rows, list):
        raise NumericalError('INPUT_FIELDS', 'consensus')
    result = {}
    for row in rows:
        fields(row, 'series period value snapshotOn', 'consensus')
        key = identity(row['series'], 'consensus.series'), identity(row['period'], 'consensus.period')
        if key in result:
            raise NumericalError('DUPLICATE_CONSENSUS', 'consensus')
        period_start(key[1], 'consensus.period')
        result[key] = _within(row['value'], 'consensus.value', -10 ** 6, 10 ** 6)
        snapshot, released = day(row['snapshotOn'], 'consensus.snapshotOn'), periods.get(key[0], {}).get(key[1])
        if released and snapshot >= released[1][0][0]:
            raise NumericalError('CONSENSUS_NOT_BEFORE_RELEASE', 'consensus.snapshotOn')
    return result


def _assets(rows, themes):
    result = {}
    for row in _listed(rows, 50, 'ASSET_COUNT', 'assets'):
        fields(row, 'id exposures', 'assets')
        name = identity(row['id'], 'assets.id')
        if name in result or not isinstance(row['exposures'], dict) or not set(row['exposures']) <= set(themes):
            raise NumericalError('ASSET_EXPOSURES', 'assets')
        result[name] = {theme: _within(value, 'assets.exposures', -100, 100) for theme, value in row['exposures'].items()}
    return result


def _events(rows, assets, lag):
    result, last = [], None
    for row in _listed(rows, 2000, 'EVENT_COUNT', 'events'):
        fields(row, 'id signalOn tradeOn forwardReturns', 'events')
        signal, trade = day(row['signalOn'], 'events.signalOn'), day(row['tradeOn'], 'events.tradeOn')
        if last is not None and signal <= last:
            raise NumericalError('EVENTS_NOT_CHRONOLOGICAL', 'events.signalOn')
        last = signal
        if (trade - signal).days != lag:
            raise NumericalError('TRADE_LAG_MISMATCH', 'events.tradeOn')
        if not isinstance(row['forwardReturns'], dict) or set(row['forwardReturns']) != set(assets):
            raise NumericalError('RETURN_ASSETS', 'events.forwardReturns')
        identity(row['id'], 'events.id')
        result.append((row, signal, {a: _within(row['forwardReturns'][a], 'events.forwardReturns', -1, 10) for a in assets}))
    return result


def _visible(periods, when, stale):
    """The latest period with a visible first release, unless that release is too old."""
    seen = [(start, period, vintages) for period, (start, vintages) in periods.items() if vintages[0][0] <= when]
    if not seen:
        return None
    _, period, vintages = max(seen, key=lambda row: row[0])
    if (when - vintages[0][0]).days > stale:
        return None
    return period, vintages[0], max(published for published, _ in vintages if published <= when)


def _wide(value):
    return DIGITS.divide(Decimal(value.numerator), Decimal(value.denominator))


def _ranks(values):
    """Twice the average rank, so that ties stay whole numbers."""
    place, start = {}, 0
    for value in sorted(set(values)):
        count = values.count(value)
        place[value] = 2 * start + count + 1
        start += count
    return [place[value] for value in values]


def _rank_correlation(left, right):
    """Spearman's coefficient with 50 digits. None with fewer than three assets or when one side is constant."""
    n = len(left)
    if n < 3:
        return None
    a, b = _ranks(left), _ranks(right)
    # Twice the ranks add up to n (n + 1), so n + 1 is their mean.
    a, b = [x - n - 1 for x in a], [x - n - 1 for x in b]
    spread = sum(x * x for x in a) * sum(x * x for x in b)
    return DIGITS.divide(Decimal(sum(x * y for x, y in zip(a, b))), DIGITS.sqrt(Decimal(spread))) if spread else None


def _total(values):
    total = Decimal(0)
    for value in values:
        total = DIGITS.add(total, value)
    return total


def _path(values):
    count, total = len(values), _total(values)
    mean = DIGITS.divide(total, count)
    squares = _total([DIGITS.power(DIGITS.subtract(value, mean), 2) for value in values])
    level = peak = worst = Decimal(0)
    for value in values:
        level = DIGITS.add(level, value)
        peak = max(peak, level)
        worst = max(worst, DIGITS.subtract(peak, level))
    error = None if count < 2 else float(DIGITS.sqrt(DIGITS.divide(squares, count * (count - 1))))
    return {'total': float(total), 'perEvent': {'count': count, 'mean': float(mean), 'standardError': error}, 'maxDrawdown': float(worst)}


def macro_signal(c):
    fields(c, 'series releases consensus assets events policy baselines requestedAssurance', 'macroSignal')
    meta = metadata(c, 'GF-M55', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    series = _series(c['series'])
    themes = sorted({theme for theme, _, _ in series.values()})
    periods = _periods(c, series)
    consensus = _consensus(c['consensus'], periods)
    assets = _assets(c['assets'], themes)
    policy, base = c['policy'], c['baselines']
    fields(policy, 'tradeLagDays maxStalenessDays positionScale maxGrossPosition costPerUnitTurnover', 'policy')
    lag = integer(policy['tradeLagDays'], 0, 90, 'policy.tradeLagDays')
    stale = integer(policy['maxStalenessDays'], 0, 400, 'policy.maxStalenessDays')
    scale = _within(policy['positionScale'], 'policy.positionScale', 0, 100, True)
    cap = _within(policy['maxGrossPosition'], 'policy.maxGrossPosition', 0, 100, True)
    cost = _within(policy['costPerUnitTurnover'], 'policy.costPerUnitTurnover', 0, Fraction(1, 10))
    fields(base, 'unchangedExposure simpleSurpriseSeries', 'baselines')
    if not isinstance(base['unchangedExposure'], dict) or set(base['unchangedExposure']) != set(assets):
        raise NumericalError('BASELINE_EXPOSURE', 'baselines.unchangedExposure')
    held = {a: _within(base['unchangedExposure'][a], 'baselines.unchangedExposure', -100, 100) for a in assets}
    simple = base['simpleSurpriseSeries']
    if not isinstance(simple, str) or simple not in series:
        raise NumericalError('UNKNOWN_SERIES', 'baselines.simpleSurpriseSeries')

    flat = dict.fromkeys(assets, ZERO)
    before = {'signal': flat, 'simple': flat, 'held': flat}
    rows, wide = [], {name: [] for name in ('signal', 'held', 'simple', 'turnover', 'rank', *(('theme', t) for t in themes))}

    def book(name, position, returns):
        """Return before cost, amount traded and return after cost of one position."""
        earned = sum((position[a] * returns[a] for a in assets), ZERO)
        traded = sum((abs(position[a] - before[name][a]) for a in assets), ZERO)
        before[name] = position
        return earned, traded, earned - cost * traded

    for row, when, returns in _events(c['events'], assets, lag):
        used, surprise, members = [], {}, {theme: [] for theme in themes}
        for name, (theme, sign, unit) in series.items():
            found = _visible(periods[name], when, stale)
            if found is None or (name, found[0]) not in consensus:
                continue
            period, (published, value), latest = found
            expected = consensus[name, period]
            surprise[name] = (value - expected) / unit
            members[theme].append(sign * surprise[name])
            used.append({'series': name, 'period': period, 'firstReleaseValue': float(value), 'firstPublishedOn': str(published),
                         'latestVintageOn': str(latest), 'consensus': float(expected), 'standardisedSurprise': float(surprise[name])})
        score = {theme: sum(found, ZERO) / len(found) if found else ZERO for theme, found in members.items()}
        raw = {a: scale * sum((share * score[theme] for theme, share in assets[a].items()), ZERO) for a in assets}
        gross = sum(map(abs, raw.values()), ZERO)
        factor = cap / gross if gross > cap else Fraction(1)
        position = {a: factor * value for a, value in raw.items()}
        part = {theme: factor * scale * score[theme] * sum((assets[a].get(theme, ZERO) * returns[a] for a in assets), ZERO) for theme in themes}
        earned, traded, kept = book('signal', position, returns)
        if sum(part.values()) != earned:
            raise ArithmeticError('attribution')
        theme, sign, _ = series[simple]
        news = surprise.get(simple, ZERO)
        direction = sign * ((news > 0) - (news < 0))
        simple_kept = book('simple', {a: direction * assets[a].get(theme, ZERO) for a in assets}, returns)[2]
        held_kept = book('held', held, returns)[2]
        rank = _rank_correlation([position[a] for a in assets], [returns[a] for a in assets])
        rows.append({
            'id': row['id'], 'signalOn': row['signalOn'], 'tradeOn': row['tradeOn'], 'inputsUsed': used, 'coverage': len(used) / len(series),
            'themeScores': {t: float(value) for t, value in score.items()}, 'grossScaleFactor': float(factor),
            'positions': {a: float(value) for a, value in position.items()}, 'grossExposure': float(sum(map(abs, position.values()))),
            'netExposure': float(sum(position.values())), 'turnover': float(traded), 'informationCoefficient': None if rank is None else float(rank),
            'grossReturn': float(earned), 'cost': float(cost * traded), 'netReturn': float(kept), 'themeAttribution': {t: float(value) for t, value in part.items()},
            'baselines': {'unchangedExposure': float(held_kept), 'simpleSurprise': float(simple_kept)}})
        for name, value in (('signal', kept), ('held', held_kept), ('simple', simple_kept), ('turnover', traded), *((('theme', t), part[t]) for t in themes)):
            wide[name].append(_wide(value))
        if rank is not None:
            wide['rank'].append(rank)

    ranks = wide['rank']
    return {**meta, 'computationStatus': 'computed_provisional',
            'units': {'surprise': 'consensus_deviation_per_declared_scale', 'position': 'fraction_of_capital', 'returns': 'fraction_per_event_window',
                      'turnover': 'sum_abs_position_change', 'tradeLag': 'calendar_days'},
            'vintagePolicy': 'first_release_vs_pre_release_consensus; vintages_after_signal_invisible',
            'missingValuePolicy': 'series_without_visible_release_or_consensus_excluded_and_coverage_reported',
            'permittedUse': 'research_replay_only_not_investment_advice', 'tradeLagDays': lag, 'events': rows,
            'summary': {'events': len(rows), 'meanInformationCoefficient': float(DIGITS.divide(_total(ranks), len(ranks))) if ranks else None,
                        'informationCoefficientCount': len(ranks), 'turnover': float(_total(wide['turnover'])), 'signal': _path(wide['signal']),
                        'unchangedExposure': _path(wide['held']), 'simpleSurprise': _path(wide['simple']),
                        'themeAttribution': {t: float(_total(wide['theme', t])) for t in themes}},
            'limitations': ['Caller-supplied releases, consensus and returns; no data vendor provenance is verified',
                            'Linear theme mapping; no generated narrative replaces the empirical link',
                            'Full GF-M55 experiment not_run; complete-workload proof unsupported']}
