"""Registered invented release calendars; never official economic observations."""
from datetime import datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import random

from gefi_quant.cash import round_even


def stamp(protocol, month_index, day):
    year, month = divmod(protocol['firstSyntheticYear'] * 12 + month_index, 12)
    return datetime(year, month + 1, day, tzinfo=timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def quarter_name(protocol, index):
    return f"{protocol['firstSyntheticYear'] + index // 4}Q{index % 4 + 1}"


def hundredths(value):
    sign = '-' if value < 0 else ''
    return f'{sign}{abs(value)//100}.{abs(value)%100:02d}'


def stream(seed, geography, role):
    key = f'{seed}:{geography}:{role}'.encode()
    return random.Random(int.from_bytes(sha256(key).digest(), 'big'))


def generate(protocol, seed):
    """Independent role streams preserve factor paths when adding target noise."""
    population = {}
    process = protocol['syntheticProcess']
    for geography in protocol['geographies']:
        direction = 1 if geography == 'SYN-A' else -1
        rng = stream(seed, geography, 'factor')
        factors = []; previous = 0
        for month in range(protocol['quartersGenerated'] * 3):
            phi = F(3, 4) if month < 60 else F(-1, 5)
            previous = (round_even(phi.numerator * previous, phi.denominator)
                        + rng.randint(-10000, 10000) + (direction * 10000 if month >= 60 else 0))
            factors.append(previous)
        releases = []
        def release(series, period, value, first_month, day, revision, bound):
            for vintage, month, observed in [(1, first_month, value),
                                            (2, first_month + 3, value + revision.randint(-bound, bound))]:
                releases.append(dict(seriesId=series, geography=geography, period=period,
                                     value=hundredths(observed), publishedAt=stamp(protocol, month, day), vintage=vintage))
        for specification in (process['indicator1'], process['indicator2']):
            sid = specification['id']; noise = stream(seed, geography, sid + ':measurement')
            revision = stream(seed, geography, sid + ':revision')
            for month, factor in enumerate(factors):
                if sid == 'survey' and month % 7 == 2:
                    continue
                value = (specification['interceptHundredths']
                         + round_even(specification['loadingHundredths'] * factor, 10000)
                         + noise.randint(-specification['noiseHundredthsInclusive'], specification['noiseHundredthsInclusive']))
                period = stamp(protocol, month, 1)[:7]
                release(sid, period, value, month + specification['publicationLagMonths'],
                        specification['publicationDay'], revision, 20)
        for target, specification in protocol['targets'].items():
            noise = stream(seed, geography, target + ':measurement')
            revision = stream(seed, geography, target + ':revision')
            for q in range(protocol['quartersGenerated']):
                value = (specification['interceptHundredths']
                         + round_even(specification['loadingHundredths'] * sum(factors[3*q:3*q+3]), 30000)
                         + noise.randint(-8, 8)
                         + (direction * specification['stressShiftHundredths'] if q >= 20 else 0))
                release(target, quarter_name(protocol, q), value, q * 3 + 3, 20, revision, 16)
        population[geography] = {'latentFactorInteger': factors, 'releases': releases}
    return population


def request_at(protocol, population, geography, target, q, horizon):
    specification = protocol['targets'][target]
    month = q * 3 + protocol['horizons'][horizon] - 1
    return {
        'target': {'id': target, 'kind': target, 'geography': geography,
                   **{k: specification[k] for k in ('transform', 'annualisationFactor', 'compounding', 'unit')}},
        'indicators': [{'id': sid, 'geography': geography, 'frequency': 'monthly', 'transform': 'level'}
                       for sid in ('activity', 'survey')],
        'releases': [dict(r) for r in population[geography]['releases'] if r['seriesId'] in ('activity', 'survey', target)],
        'origin': stamp(protocol, month, 15), 'previousOrigin': stamp(protocol, month - 1, 15),
        'targetPeriod': quarter_name(protocol, q),
        'trainingPeriods': [quarter_name(protocol, i) for i in range(q - protocol['trainingWindowQuarters'], q)],
        'intervalLevel': protocol['intervalLevel'], 'settings': dict(protocol['settings']), 'requestedAssurance': 'none'}
