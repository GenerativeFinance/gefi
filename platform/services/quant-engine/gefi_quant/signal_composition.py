"""Fixed-weight, point-in-time scalar signals for GF-M75 construction."""

from datetime import datetime
from fractions import Fraction
from hashlib import sha256
import json
import re

from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio, round_even

VERSION = 'signal-composition-1.0.0'
MAX_ASSETS = 500
MAX_SOURCES = 8
MAX_OBSERVATIONS = 10_000
WEIGHT_SCALE = 1_000_000
SCORE_SCALE = 10 ** 12


def _timestamp(value, field):
    if not isinstance(value, str) or not re.fullmatch(
        r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value,
    ):
        raise NumericalError('UTC_TIMESTAMP', field)
    try:
        return datetime.fromisoformat(value[:-1] + '+00:00')
    except ValueError as error:
        raise NumericalError('UTC_TIMESTAMP', field) from error


def _sources(rows, score_unit):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_SOURCES:
        raise NumericalError('SOURCE_COUNT', 'sources')
    sources = {}
    for row in rows:
        fields(row, 'sourceId modelVersionId snapshotId scoreUnit weightPpm', 'sources')
        source_id = identity(row['sourceId'], 'sources.sourceId')
        if source_id in sources:
            raise NumericalError('DUPLICATE_SOURCE', 'sources.sourceId')
        identity(row['modelVersionId'], 'sources.modelVersionId')
        identity(row['snapshotId'], 'sources.snapshotId')
        if row['scoreUnit'] != score_unit:
            raise NumericalError('SCORE_UNIT_MISMATCH', 'sources.scoreUnit')
        integer(row['weightPpm'], 1, WEIGHT_SCALE, 'sources.weightPpm')
        sources[source_id] = row.copy()
    if sum(row['weightPpm'] for row in sources.values()) != WEIGHT_SCALE:
        raise NumericalError('WEIGHT_SUM', 'sources.weightPpm')
    return sources


def _select(rows, assets, sources, cutoff):
    if not isinstance(rows, list) or len(rows) > MAX_OBSERVATIONS:
        raise NumericalError('OBSERVATION_COUNT', 'observations')
    selected, seen = {}, set()
    for row in rows:
        fields(row, 'assetId sourceId asOf publishedAt horizonDays score', 'observations')
        asset = identity(row['assetId'], 'observations.assetId')
        source = identity(row['sourceId'], 'observations.sourceId')
        if asset not in assets or source not in sources:
            raise NumericalError('UNKNOWN_SIGNAL_BINDING', 'observations')
        observed = day(row['asOf'], 'observations.asOf')
        published = _timestamp(row['publishedAt'], 'observations.publishedAt')
        if observed > published.date():
            raise NumericalError('OBSERVATION_AFTER_PUBLICATION', 'observations.asOf')
        integer(row['horizonDays'], 1, 3660, 'observations.horizonDays')
        score = None if row['score'] is None else decimal(row['score'], 'observations.score')
        if published > cutoff:
            continue
        vintage = (observed, published)
        key = (asset, source)
        if (key, vintage) in seen:
            raise NumericalError('AMBIGUOUS_SIGNAL_VINTAGE', 'observations')
        seen.add((key, vintage))
        if key not in selected or vintage > selected[key][0]:
            selected[key] = (vintage, row.copy(), score)
    return selected


def _format_score(value):
    rounded = round_even(value.numerator * SCORE_SCALE, value.denominator)
    whole, fraction = divmod(abs(rounded), SCORE_SCALE)
    prefix = '-' if rounded < 0 else ''
    return f'{prefix}{whole}.{fraction:012d}'.rstrip('0').rstrip('.')


def _contribution(source, entry, cutoff, horizon, max_age):
    if entry is None:
        return {'source': source, 'status': 'no_published_observation', 'observation': None, 'contribution': None}, None
    (observed, _), row, score = entry
    if row['horizonDays'] != horizon:
        status = 'incompatible_horizon'
    elif (cutoff.date() - observed).days > max_age:
        status = 'stale_signal'
    elif score is None:
        status = 'missing_score'
    else:
        status = 'eligible'
    contribution = score * Fraction(source['weightPpm'], WEIGHT_SCALE) if status == 'eligible' else None
    return {
        'source': source, 'status': status, 'observation': row,
        'contribution': ratio(contribution) if contribution is not None else None,
    }, contribution


def compose_signals(config):
    """Produce existing constructor signal rows and the exact source-vintage lineage."""
    fields(config, 'decisionCutoff horizonDays maxSignalAgeDays scoreUnit assetIds sources observations requestedAssurance',
           'signalComposition')
    meta = metadata(config, 'GF-M75', VERSION)
    if config['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = _timestamp(config['decisionCutoff'], 'decisionCutoff')
    horizon = integer(config['horizonDays'], 1, 3660, 'horizonDays')
    max_age = integer(config['maxSignalAgeDays'], 0, 3660, 'maxSignalAgeDays')
    unit = identity(config['scoreUnit'], 'scoreUnit')
    if not isinstance(config['assetIds'], list) or not 1 <= len(config['assetIds']) <= MAX_ASSETS:
        raise NumericalError('ASSET_COUNT', 'assetIds')
    assets = {identity(value, 'assetIds') for value in config['assetIds']}
    if len(assets) != len(config['assetIds']):
        raise NumericalError('DUPLICATE_ASSET', 'assetIds')
    sources = _sources(config['sources'], unit)
    selected = _select(config['observations'], assets, sources, cutoff)
    diagnostics, signals = [], []
    for asset in sorted(assets):
        components = [
            _contribution(sources[source_id], selected.get((asset, source_id)), cutoff, horizon, max_age)
            for source_id in sorted(sources)
        ]
        lineage, weighted = zip(*components)
        valid = [score for score in weighted if score is not None]
        combined = sum(valid, Fraction()) if len(valid) == len(sources) else None
        if combined is not None:
            signals.append({
                'assetId': asset, 'score': _format_score(combined), 'horizonDays': horizon,
                'asOf': min(item['observation']['asOf'] for item in lineage),
            })
        diagnostics.append({
            'assetId': asset, 'status': 'composed' if combined is not None else 'unavailable_required_source',
            'exactScore': ratio(combined) if combined is not None else None,
            'opposingEligibleSources': any(score > 0 for score in valid) and any(score < 0 for score in valid),
            'components': list(lineage),
        })
    common = {
        'decisionCutoff': config['decisionCutoff'], 'decisionDate': cutoff.date().isoformat(),
        'signalPolicy': {'horizonDays': horizon, 'maxSignalAgeDays': max_age}, 'scoreUnit': unit,
        'signals': signals, 'assets': diagnostics,
    }
    lineage_sha = sha256(json.dumps(common, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    status = 'unavailable' if not signals else 'computed_partial' if len(signals) < len(assets) else 'computed_provisional'
    return {
        **meta, **common, 'selectedLineageSha256': lineage_sha,
        'computationStatus': status,
    }
