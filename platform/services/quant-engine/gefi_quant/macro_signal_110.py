"""GF-M55 macro surprise signal 1.1.0: exact positions and ranks, and no release dated before its own period.

1.0.0 ranks binary64 positions, so two equal positions can be ordered by rounding error. Here surprises, scores,
positions, attribution and returns are exact fractions, equal positions share a rank, and numbers become binary64 only
when reported. A release published before the first day of its reference period is refused.
"""
from datetime import date
from fractions import Fraction
import re

from .cash import NumericalError, day
from .macro_signal import macro_signal as _historical
from .reference_common import blocked, metadata
from .strategy_common import cumulative, max_drawdown, mean_se, spearman

VERSION = 'macro-signal-1.1.0'


def period_start(period, field='releases.period'):
    """First day of a period written YYYY-MM or YYYY-Qn."""
    match = re.fullmatch(r'([1-9][0-9]{3})-(?:(0[1-9]|1[0-2])|Q([1-4]))', period)
    if match is None:
        raise NumericalError('PERIOD_FORMAT', field)
    year, month, quarter = match.groups()
    return date(int(year), int(month) if month else 3 * int(quarter) - 2, 1)


def _path(values):
    return {'total': sum(values), 'perEvent': mean_se(values), 'maxDrawdown': max_drawdown(cumulative(values))}


def macro_signal(c):
    base = _historical(c)  # also validates every field
    meta = metadata(c, 'GF-M55', VERSION)
    if base['computationStatus'] == 'blocked':
        return blocked(meta)
    for row in c['releases']:
        if day(row['publishedOn'], 'releases.publishedOn') < period_start(row['period']):
            raise NumericalError('RELEASE_BEFORE_PERIOD', f"releases.{row['series']}.{row['period']}")
    for row in c['consensus']:
        period_start(row['period'], 'consensus.period')
    released = {(r['series'], r['period'], r['publishedOn']): Fraction(r['value']) for r in c['releases']}
    expected = {(r['series'], r['period']): Fraction(r['value']) for r in c['consensus']}
    series = {s['id']: s for s in c['series']}
    themes, assets = sorted({s['theme'] for s in c['series']}), [a['id'] for a in c['assets']]
    exposure = {a['id']: {t: Fraction(a['exposures'].get(t, '0')) for t in themes} for a in c['assets']}
    scale, cap, cost = (Fraction(c['policy'][k]) for k in ('positionScale', 'maxGrossPosition', 'costPerUnitTurnover'))
    held = {a: Fraction(v) for a, v in c['baselines']['unchangedExposure'].items()}
    simple = c['baselines']['simpleSurpriseSeries']

    def turnover(now, before):
        return sum(abs(now[a] - before[a]) for a in assets)

    flat = dict.fromkeys(assets, Fraction(0))
    rows, last = [], {'signal': flat, 'simple': flat, 'held': flat}
    for event, old in zip(c['events'], base['events']):
        returns = {a: Fraction(event['forwardReturns'][a]) for a in assets}
        surprise = {u['series']: (released[u['series'], u['period'], u['firstPublishedOn']] - expected[u['series'], u['period']])
                    / Fraction(series[u['series']]['scale']) for u in old['inputsUsed']}
        score = {}
        for t in themes:
            members = [series[s]['sign'] * z for s, z in surprise.items() if series[s]['theme'] == t]
            score[t] = sum(members) / len(members) if members else Fraction(0)
        raw = {a: scale * sum(exposure[a][t] * score[t] for t in themes) for a in assets}
        gross = sum(map(abs, raw.values()))
        factor = cap / gross if gross > cap else Fraction(1)
        position = {a: factor * v for a, v in raw.items()}
        by_theme = {t: factor * scale * score[t] * sum(exposure[a][t] * returns[a] for a in assets) for t in themes}
        profit = sum(position[a] * returns[a] for a in assets)
        if sum(by_theme.values()) != profit:
            raise ArithmeticError('attribution')
        traded = turnover(position, last['signal'])
        z = surprise.get(simple, Fraction(0))
        direction = ((z > 0) - (z < 0)) * series[simple]['sign']
        simple_position = {a: direction * exposure[a][series[simple]['theme']] for a in assets}
        baseline = {name: float(sum(p[a] * returns[a] for a in assets) - cost * turnover(p, last[key]))
                    for name, key, p in (('unchangedExposure', 'held', held), ('simpleSurprise', 'simple', simple_position))}
        rows.append({**old, 'inputsUsed': [{**u, 'standardisedSurprise': float(surprise[u['series']])} for u in old['inputsUsed']],
                     'themeScores': {t: float(v) for t, v in score.items()}, 'grossScaleFactor': float(factor),
                     'positions': {a: float(v) for a, v in position.items()}, 'grossExposure': float(sum(map(abs, position.values()))),
                     'netExposure': float(sum(position.values())), 'turnover': float(traded),
                     'informationCoefficient': spearman([position[a] for a in assets], [returns[a] for a in assets]) if len(assets) >= 3 else None,
                     'grossReturn': float(profit), 'cost': float(cost * traded), 'netReturn': float(profit - cost * traded),
                     'themeAttribution': {t: float(v) for t, v in by_theme.items()}, 'baselines': baseline})
        last = {'signal': position, 'simple': simple_position, 'held': held}
    ics = [r['informationCoefficient'] for r in rows if r['informationCoefficient'] is not None]
    return {**base, **meta, 'events': rows, 'summary': {
        'events': len(rows), 'meanInformationCoefficient': sum(ics) / len(ics) if ics else None, 'informationCoefficientCount': len(ics),
        'turnover': sum(r['turnover'] for r in rows), 'signal': _path([r['netReturn'] for r in rows]),
        'unchangedExposure': _path([r['baselines']['unchangedExposure'] for r in rows]),
        'simpleSurprise': _path([r['baselines']['simpleSurprise'] for r in rows]),
        'themeAttribution': {t: sum(r['themeAttribution'][t] for r in rows) for t in themes}}}
