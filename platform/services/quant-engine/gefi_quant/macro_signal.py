"""GF-M55 vintage-correct macro surprise signals, fixed-lag replay and baselines.

Bounded numerical slice. Releases carry publication dates and vintages; the
signal at a date uses only vintages published on or before that date. Surprises
are first releases against a consensus snapshot taken strictly before the
release. Theme scores and asset positions are linear in declared signs and
exposures, so per-theme attribution reconciles exactly with gross P&L.
No theme narrative is generated and no positioning federation is claimed.
"""
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import bounded, spearman, mean_se, cumulative, max_drawdown
from .cash import day

VERSION = 'macro-signal-1.0.0'


def _releases(raw, known):
    if not isinstance(raw, list) or not 1 <= len(raw) <= 5000:
        raise NumericalError('RELEASE_COUNT', 'releases')
    out, seen = [], set()
    for r in raw:
        fields(r, 'series period value publishedOn', 'releases')
        sid = identity(r['series'], 'releases.series')
        if sid not in known:
            raise NumericalError('UNKNOWN_SERIES', 'releases.series')
        key = (sid, identity(r['period'], 'releases.period'), r['publishedOn'])
        if key in seen:
            raise NumericalError('DUPLICATE_VINTAGE', 'releases')
        seen.add(key)
        out.append({'series': sid, 'period': r['period'], 'value': bounded(r['value'], 'releases.value', -1e6, 1e6),
                    'publishedOn': day(r['publishedOn'], 'releases.publishedOn')})
    return out


def as_of(releases, series, when, max_staleness_days):
    """Latest period of `series` first released on/before `when`, with its first and latest available vintages.

    Vintages published after `when` are invisible. Returns None when nothing is
    available or the first release is older than the staleness limit.
    """
    visible = [r for r in releases if r['series'] == series and r['publishedOn'] <= when]
    if not visible:
        return None
    first = {}
    for r in sorted(visible, key=lambda r: r['publishedOn']):
        first.setdefault(r['period'], r)
    period = max(first, key=lambda p: (first[p]['publishedOn'], p))
    release = first[period]
    if (when - release['publishedOn']).days > max_staleness_days:
        return None
    latest = max((r for r in visible if r['period'] == period), key=lambda r: r['publishedOn'])
    return {'period': period, 'firstRelease': release, 'latestVintage': latest}


def macro_signal(c):
    fields(c, 'series releases consensus assets events policy baselines requestedAssurance', 'macroSignal')
    meta = metadata(c, 'GF-M55', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['series'], list) or not 1 <= len(c['series']) <= 50:
        raise NumericalError('SERIES_COUNT', 'series')
    series = {}
    for s in c['series']:
        fields(s, 'id theme sign scale', 'series')
        if s['sign'] not in (1, -1) or type(s['sign']) is not int:
            raise NumericalError('SERIES_SIGN', 'series.sign')
        sid = identity(s['id'], 'series.id')
        if sid in series:
            raise NumericalError('DUPLICATE_ID', 'series.id')
        series[sid] = {'theme': identity(s['theme'], 'series.theme'), 'sign': s['sign'],
                       'scale': bounded(s['scale'], 'series.scale', 0, 1e6, open_lower=True)}
    themes = sorted({s['theme'] for s in series.values()})
    releases = _releases(c['releases'], series)
    consensus = {}
    if not isinstance(c['consensus'], list):
        raise NumericalError('INPUT_FIELDS', 'consensus')
    for k in c['consensus']:
        fields(k, 'series period value snapshotOn', 'consensus')
        key = (identity(k['series'], 'consensus.series'), identity(k['period'], 'consensus.period'))
        if key in consensus:
            raise NumericalError('DUPLICATE_CONSENSUS', 'consensus')
        consensus[key] = {'value': bounded(k['value'], 'consensus.value', -1e6, 1e6), 'snapshotOn': day(k['snapshotOn'], 'consensus.snapshotOn')}
    for (sid, period), k in consensus.items():
        firsts = [r['publishedOn'] for r in releases if r['series'] == sid and r['period'] == period]
        if firsts and k['snapshotOn'] >= min(firsts):
            raise NumericalError('CONSENSUS_NOT_BEFORE_RELEASE', 'consensus.snapshotOn')
    if not isinstance(c['assets'], list) or not 1 <= len(c['assets']) <= 50:
        raise NumericalError('ASSET_COUNT', 'assets')
    assets, exposures = [], {}
    for a in c['assets']:
        fields(a, 'id exposures', 'assets')
        aid = identity(a['id'], 'assets.id')
        if aid in exposures or not isinstance(a['exposures'], dict) or not set(a['exposures']) <= set(themes):
            raise NumericalError('ASSET_EXPOSURES', 'assets')
        assets.append(aid)
        exposures[aid] = {t: bounded(a['exposures'].get(t, '0'), 'assets.exposures', -100, 100) for t in themes}
    fields(c['policy'], 'tradeLagDays maxStalenessDays positionScale maxGrossPosition costPerUnitTurnover', 'policy')
    lag = integer(c['policy']['tradeLagDays'], 0, 90, 'policy.tradeLagDays')
    stale = integer(c['policy']['maxStalenessDays'], 0, 400, 'policy.maxStalenessDays')
    scale = bounded(c['policy']['positionScale'], 'policy.positionScale', 0, 100, open_lower=True)
    gross_cap = bounded(c['policy']['maxGrossPosition'], 'policy.maxGrossPosition', 0, 100, open_lower=True)
    cost = bounded(c['policy']['costPerUnitTurnover'], 'policy.costPerUnitTurnover', 0, 0.1)
    fields(c['baselines'], 'unchangedExposure simpleSurpriseSeries', 'baselines')
    if not isinstance(c['baselines']['unchangedExposure'], dict) or set(c['baselines']['unchangedExposure']) != set(assets):
        raise NumericalError('BASELINE_EXPOSURE', 'baselines.unchangedExposure')
    held = {a: bounded(v, 'baselines.unchangedExposure', -100, 100) for a, v in c['baselines']['unchangedExposure'].items()}
    simple = c['baselines']['simpleSurpriseSeries']
    if simple not in series:
        raise NumericalError('UNKNOWN_SERIES', 'baselines.simpleSurpriseSeries')
    if not isinstance(c['events'], list) or not 1 <= len(c['events']) <= 2000:
        raise NumericalError('EVENT_COUNT', 'events')

    rows, previous, prev_simple, prev_held = [], {a: 0.0 for a in assets}, {a: 0.0 for a in assets}, {a: 0.0 for a in assets}
    last_signal = None
    for e in c['events']:
        fields(e, 'id signalOn tradeOn forwardReturns', 'events')
        signal_on, trade_on = day(e['signalOn'], 'events.signalOn'), day(e['tradeOn'], 'events.tradeOn')
        if last_signal is not None and signal_on <= last_signal:
            raise NumericalError('EVENTS_NOT_CHRONOLOGICAL', 'events.signalOn')
        last_signal = signal_on
        if (trade_on - signal_on).days != lag:
            raise NumericalError('TRADE_LAG_MISMATCH', 'events.tradeOn')
        if not isinstance(e['forwardReturns'], dict) or set(e['forwardReturns']) != set(assets):
            raise NumericalError('RETURN_ASSETS', 'events.forwardReturns')
        returns = {a: bounded(v, 'events.forwardReturns', -1, 10) for a, v in e['forwardReturns'].items()}
        used, surprises = [], {}
        for sid, s in series.items():
            seen = as_of(releases, sid, signal_on, stale)
            if seen is None or (sid, seen['period']) not in consensus:
                continue
            first = seen['firstRelease']
            z = (first['value'] - consensus[(sid, seen['period'])]['value']) / s['scale']
            surprises[sid] = z
            used.append({'series': sid, 'period': seen['period'], 'firstReleaseValue': first['value'],
                         'firstPublishedOn': first['publishedOn'].isoformat(),
                         'latestVintageOn': seen['latestVintage']['publishedOn'].isoformat(),
                         'consensus': consensus[(sid, seen['period'])]['value'], 'standardisedSurprise': z})
        assert all(u['firstPublishedOn'] <= signal_on.isoformat() and u['latestVintageOn'] <= signal_on.isoformat() for u in used)
        scores = {}
        for t in themes:
            members = [series[sid]['sign'] * z for sid, z in surprises.items() if series[sid]['theme'] == t]
            scores[t] = sum(members) / len(members) if members else 0.0
        raw = {a: scale * sum(exposures[a][t] * scores[t] for t in themes) for a in assets}
        gross = sum(abs(v) for v in raw.values())
        factor = gross_cap / gross if gross > gross_cap else 1.0
        position = {a: factor * v for a, v in raw.items()}
        attribution = {t: sum(factor * scale * exposures[a][t] * scores[t] * returns[a] for a in assets) for t in themes}
        gross_pnl = sum(position[a] * returns[a] for a in assets)
        assert abs(sum(attribution.values()) - gross_pnl) <= 1e-9 * max(1.0, abs(gross_pnl))
        turnover = sum(abs(position[a] - previous[a]) for a in assets)
        sz = surprises.get(simple)
        simple_pos = {a: (0.0 if sz is None else (1 if sz > 0 else -1 if sz < 0 else 0) * series[simple]['sign'] *
                          exposures[a][series[simple]['theme']]) for a in assets}
        simple_turn = sum(abs(simple_pos[a] - prev_simple[a]) for a in assets)
        held_turn = sum(abs(held[a] - prev_held[a]) for a in assets)
        signals = [position[a] for a in assets]
        rows.append({'id': identity(e['id'], 'events.id'), 'signalOn': e['signalOn'], 'tradeOn': e['tradeOn'],
                     'inputsUsed': used, 'coverage': len(used) / len(series), 'themeScores': scores,
                     'grossScaleFactor': factor, 'positions': position, 'grossExposure': sum(abs(v) for v in signals),
                     'netExposure': sum(signals), 'turnover': turnover,
                     'informationCoefficient': spearman(signals, [returns[a] for a in assets]) if len(assets) >= 3 else None,
                     'grossReturn': gross_pnl, 'cost': cost * turnover, 'netReturn': gross_pnl - cost * turnover,
                     'themeAttribution': attribution,
                     'baselines': {'unchangedExposure': sum(held[a] * returns[a] for a in assets) - cost * held_turn,
                                   'simpleSurprise': sum(simple_pos[a] * returns[a] for a in assets) - cost * simple_turn}})
        previous, prev_simple, prev_held = position, simple_pos, held

    def path(values):
        return {'total': sum(values), 'perEvent': mean_se(values), 'maxDrawdown': max_drawdown(cumulative(values))}

    ics = [r['informationCoefficient'] for r in rows if r['informationCoefficient'] is not None]
    return {**meta, 'computationStatus': 'computed_provisional',
            'units': {'surprise': 'consensus_deviation_per_declared_scale', 'position': 'fraction_of_capital',
                      'returns': 'fraction_per_event_window', 'turnover': 'sum_abs_position_change', 'tradeLag': 'calendar_days'},
            'vintagePolicy': 'first_release_vs_pre_release_consensus; vintages_after_signal_invisible',
            'missingValuePolicy': 'series_without_visible_release_or_consensus_excluded_and_coverage_reported',
            'permittedUse': 'research_replay_only_not_investment_advice', 'tradeLagDays': lag,
            'events': rows,
            'summary': {'events': len(rows), 'meanInformationCoefficient': sum(ics) / len(ics) if ics else None,
                        'informationCoefficientCount': len(ics), 'turnover': sum(r['turnover'] for r in rows),
                        'signal': path([r['netReturn'] for r in rows]),
                        'unchangedExposure': path([r['baselines']['unchangedExposure'] for r in rows]),
                        'simpleSurprise': path([r['baselines']['simpleSurprise'] for r in rows]),
                        'themeAttribution': {t: sum(r['themeAttribution'][t] for r in rows) for t in themes}},
            'limitations': ['Caller-supplied releases, consensus and returns; no data vendor provenance is verified',
                            'Linear theme mapping; no generated narrative replaces the empirical link',
                            'Full GF-M55 experiment not_run; complete-workload proof unsupported']}
