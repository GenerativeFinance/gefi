"""Replay GF-M01 on the preregistered named-target synthetic calendar."""
import argparse
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import random
import subprocess

from gefi_quant.macro_nowcast import VERSION, evaluate_nowcasts, nowcast

from macro_vintage_replay import hundredths, quarter, timestamp

ROOT = Path(__file__).resolve().parent
PROTOCOL = ROOT / 'protocols/gfm01-named-vintage-replay-v1.json'
PROTOCOL_REVISION = '496ef20b6cebc678ff5279bdbbe8687964ba057c'
# The file was registered under this name and later renamed with the same bytes.
REGISTERED_PATH = 'platform/evaluation/protocols/gfm01-vintage-replay-v2.json'


def calendar(protocol, geography, target, last_quarter):
    geo = protocol['geographies'][geography]
    series = protocol['targets'][target]
    stress = protocol['stress']
    p = protocol['syntheticParameters']
    year = protocol['firstSyntheticYear']
    rng = random.Random(protocol['seed'] + geo['seedOffset'] + series['seedOffset'])
    releases, first_releases = [], {}
    target_id, indicator_id = f'{target}-{geography}', f'indicator-{target}-{geography}'

    def row(series_id, period, value, published, vintage):
        return {'geography': geography, 'seriesId': series_id, 'period': period, 'value': value,
                'publishedAt': published, 'vintage': vintage}

    for q in range(last_quarter + 1):
        cycle = p['quarterCycleMultiplier'] * q + geo['cycleOffset'] + series['cycleOffset']
        level = p['indicatorBase'] + cycle % p['cycleLength']
        jitter = p['monthlyJitterInclusive']
        observations = [level + rng.randint(-jitter, jitter) for _ in range(3)]
        for m, value in enumerate(observations, q * 3):
            releases.append(row(indicator_id, timestamp(year, m, 1)[:7], str(value),
                                timestamp(year, m + 1, 10), 1))
        period = quarter(year, q)
        target_jitter = p['firstReleaseJitterHundredthsInclusive']
        actual = series['interceptHundredths'] + series['slopeHundredths'] * sum(observations) // 3
        actual += rng.randint(-target_jitter, target_jitter)
        if target in stress['targetIds'] and q >= stress['fromQuarterIndex']:
            actual += geo['stressHundredths']
        first = row(target_id, period, hundredths(actual), timestamp(year, q * 3 + 3, 20), 1)
        first_releases[period] = first
        revision = p['revisionJitterHundredthsInclusive']
        releases.extend((first, row(target_id, period, hundredths(actual + rng.randint(-revision, revision)),
                                    timestamp(year, q * 3 + 6, 20), 2)))
    return releases, first_releases, target_id, indicator_id


def last_target_release(releases, target_id, period, origin):
    """Independently select the latest available earlier quarter and its newest release."""
    earlier = [r for r in releases if r['seriesId'] == target_id and r['period'] < period
               and r['publishedAt'] <= origin]
    latest = max(earlier, key=lambda r: (r['period'], r['publishedAt'], r['vintage']), default=None)
    return latest


def comparable_forecast(result):
    # These provenance fields necessarily change when later rows are removed or edited.
    return {**{k: v for k, v in result.items() if k != 'configurationSha256'},
            'informationSet': {k: v for k, v in result['informationSet'].items()
                               if k != 'laterPublicationsIgnored'}}


def score_target(protocol, stage, observations, unavailable, violations, expected):
    registration = {'id': protocol['id'], 'registeredAt': protocol['registeredAt'], 'splitId': stage,
                    'informationCutoff': protocol['informationCutoff'], 'baselineId': 'last_release',
                    'thresholds': {'maxRelativeMae': protocol['criteria']['maxRelativeMaePerTarget']}}
    metrics = evaluate_nowcasts({'registration': registration, 'rows': observations}) if observations else None
    covered = sum(Fraction(r['lower']) <= Fraction(r['actual']) <= Fraction(r['upper']) for r in observations)
    below_coverage = bool(observations) and Fraction(covered, len(observations)) < Fraction(
        protocol['criteria']['minimumIntervalCoveragePerTarget'])
    mae_criterion = metrics['criteria']['met'] if metrics else None
    if below_coverage or mae_criterion is False or any(violations.values()) or len(observations) + len(unavailable) != expected:
        status = 'failed'
    elif unavailable or mae_criterion is None:
        status = 'inconclusive'
    else:
        status = 'passed'
    return {'status': status, 'expectedOrigins': expected, 'scoredOrigins': len(observations),
            'unavailable': unavailable, 'integrity': violations, 'intervalsCovering': covered,
            'metrics': metrics, 'observations': observations}


def run(protocol, stage):
    if stage not in ('development', 'final') or protocol['producer'] != VERSION:
        raise ValueError('unsupported replay stage or producer')
    if not set(protocol['stress']['targetIds']) <= protocol['targets'].keys():
        raise ValueError('stress references an undeclared target')
    indices = protocol[f'{stage}QuarterIndices']
    year = protocol['firstSyntheticYear']
    horizons = sorted(protocol['horizons'].items(), key=lambda item: item[1])
    expected = len(protocol['geographies']) * len(indices) * len(horizons)
    targets, population = {}, []
    for target, series in sorted(protocol['targets'].items()):
        observations, unavailable = [], []
        violations = dict.fromkeys(('futureRemovalMismatches', 'futureValueMismatches',
                                   'earlyTargetPublications', 'baselineMismatches'), 0)
        for geography in sorted(protocol['geographies']):
            releases, labels, target_id, indicator_id = calendar(protocol, geography, target, max(indices))
            population.extend(releases)
            for q in indices:
                period = quarter(year, q)
                label = labels[period]
                previous = None
                for horizon, month in horizons:
                    origin = timestamp(year, q * 3 + month, 15)
                    training = range(q - protocol['trainingWindowQuarters'], q)
                    request = {
                        'target': {**series['policy'], 'kind': target, 'geography': geography, 'id': target_id},
                        'indicators': [{'id': indicator_id, 'geography': geography, 'frequency': 'monthly',
                                        'transform': 'level'}],
                        'releases': releases, 'origin': origin, 'previousOrigin': previous, 'targetPeriod': period,
                        'trainingPeriods': [quarter(year, prior_q) for prior_q in training],
                        'intervalLevel': '0.8', 'requestedAssurance': 'none',
                    }
                    forecast = nowcast(request)
                    expected_forecast = comparable_forecast(forecast)
                    visible = [r for r in releases if r['publishedAt'] <= origin]
                    changed = [{**r, 'value': '999'} if r['publishedAt'] > origin else r for r in releases]
                    violations['futureRemovalMismatches'] += (
                        comparable_forecast(nowcast({**request, 'releases': visible})) != expected_forecast)
                    violations['futureValueMismatches'] += (
                        comparable_forecast(nowcast({**request, 'releases': changed})) != expected_forecast)
                    baseline = last_target_release(visible, target_id, period, origin)
                    reported_baseline = forecast['benchmark']['value']
                    violations['baselineMismatches'] += (
                        (Fraction(baseline['value']) if baseline else None)
                        != (Fraction(reported_baseline) if reported_baseline is not None else None))
                    previous = origin
                    location = {'geography': geography, 'horizon': horizon, 'forecastOrigin': origin}
                    if forecast['targetAlreadyReleasedAtOrigin'] or label['publishedAt'] <= origin:
                        violations['earlyTargetPublications'] += 1
                        unavailable.append({**location, 'reason': 'TARGET_ALREADY_PUBLISHED'})
                        continue
                    interval = forecast['interval']
                    if forecast['estimate'] is None or interval is None or baseline is None:
                        unavailable.append({**location, 'reason': forecast['unavailableReason']
                                            or 'INTERVAL_OR_BASELINE_UNAVAILABLE'})
                        continue
                    observations.append({
                        **location, 'forecast': forecast['estimate'], 'lower': interval['lower'],
                        'upper': interval['upper'], 'baseline': baseline['value'],
                        'previousForecast': (forecast['news'] or {}).get('previousEstimate'),
                        'actual': label['value'], 'actualPublishedAt': label['publishedAt'],
                    })
        scored = score_target(protocol, stage, observations, unavailable, violations, expected)
        targets[target] = {'unit': series['policy']['unit'], **scored}
    states = {result['status'] for result in targets.values()}
    status = next(state for state in ('failed', 'inconclusive', 'passed') if state in states)
    return {'stage': stage, 'scope': protocol['scope'], 'status': status, 'targets': targets,
            'releasePopulationSha256': sha256(json.dumps(population, sort_keys=True).encode()).hexdigest()}


def git_output(*args, binary=False):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=not binary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', choices=['development', 'final'], required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error('attempt already exists')
    if git_output('status', '--porcelain'):
        parser.error('a clean tree is required for a registered study attempt')
    data = PROTOCOL.read_bytes()
    if data != git_output('show', f'{PROTOCOL_REVISION}:{REGISTERED_PATH}', binary=True):
        parser.error('protocol differs from the registered bytes')
    report = run(json.loads(data), args.stage)
    source_files = (Path(__file__), ROOT / 'macro_vintage_replay.py',
                    *(ROOT.parent / 'services/quant-engine/gefi_quant' / f'{name}.py' for name in
                      ('__init__', 'macro_nowcast', 'cash', 'forecast_common', 'reference_common')))
    report.update({'sourceRevision': git_output('rev-parse', 'HEAD').strip(),
                   'protocolRevision': PROTOCOL_REVISION, 'protocolSha256': sha256(data).hexdigest(),
                   'environment': {'python': platform.python_version(), 'platform': platform.platform()},
                   'sourceSha256': {str(path.relative_to(ROOT.parent)): sha256(path.read_bytes()).hexdigest()
                                    for path in source_files},
                   'proof': 'unsupported_complete_workload'})
    with args.out.open('x') as stream:
        json.dump(report, stream, indent=2, allow_nan=False)
        stream.write('\n')
    print(f"{args.stage}: {report['status']}")


if __name__ == '__main__':
    main()
