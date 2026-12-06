"""GF-M01 research replay on the preregistered synthetic release calendar."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import platform
import random
import subprocess

from gefi_quant.macro_nowcast import evaluate_nowcasts, nowcast

ROOT = Path(__file__).resolve().parent
PROTOCOL = ROOT / 'protocols/gfm01-vintage-replay-v1.json'


def timestamp(year, month_offset, day):
    year_delta, month = divmod(month_offset, 12)
    return f'{year + year_delta:04}-{month + 1:02}-{day:02}T00:00:00Z'


def quarter(year, index):
    years, within_year = divmod(index, 4)
    return f'{year + years}Q{within_year + 1}'


def hundredths(value):
    sign = '-' if value < 0 else ''
    whole, remainder = divmod(abs(value), 100)
    return f'{sign}{whole}.{remainder:02}'


def calendar(protocol, geography, target, last_quarter):
    i = protocol['geographies'].index(geography)
    j = list(protocol['targets']).index(target)
    p = protocol['syntheticParameters']
    year = protocol['firstSyntheticYear']
    rng = random.Random(protocol['seed'] + p['geographySeedStride'] * i + p['seriesSeedStride'] * j)
    releases, labels = [], {}
    target_id, indicator_id = f'{target}-{geography}', f'indicator-{target}-{geography}'

    def row(series, period, value, published, vintage):
        return {'geography': geography, 'seriesId': series, 'period': period, 'value': value,
                'publishedAt': published, 'vintage': vintage}

    for q in range(last_quarter + 1):
        level = p['indicatorBase'] + ((p['quarterCycleMultiplier'] * q + p['geographyCycleShift'] * i
                                     + p['seriesCycleShift'] * j) % p['cycleLength'])
        indicator_error = p['monthlyJitterInclusive']
        observations = [level + rng.randint(-indicator_error, indicator_error) for _ in range(3)]
        for index, value in enumerate(observations):
            month = q * 3 + index
            releases.append(row(indicator_id, timestamp(year, month, 1)[:7], str(value), timestamp(year, month + 1, 10), 1))
        period = quarter(year, q)
        target_error = p['firstReleaseJitterHundredthsInclusive']
        actual = p['targetInterceptHundredths'][j] + p['targetSlopeHundredths'][j] * sum(observations) // 3
        actual += rng.randint(-target_error, target_error)
        if q >= p['stressFromQuarterIndex']:
            actual += p['stressHundredthsByGeography'][i]
        first = row(target_id, period, hundredths(actual), timestamp(year, q * 3 + 3, 20), 1)
        labels[period] = first
        revision_error = p['revisionJitterHundredthsInclusive']
        releases += [first, row(target_id, period, hundredths(actual + rng.randint(-revision_error, revision_error)),
                                timestamp(year, q * 3 + 6, 20), 2)]
    return releases, labels, target_id, indicator_id


def run(protocol, stage):
    indices = protocol[f'{stage}QuarterIndices']
    year = protocol['firstSyntheticYear']
    report, artifacts = {}, []
    for target, policy in protocol['targets'].items():
        scored, unavailable = [], []
        future_mismatches = prematurely_released = 0
        for geography in protocol['geographies']:
            releases, first, target_id, indicator_id = calendar(protocol, geography, target, max(indices))
            artifacts.extend(releases)
            for index in indices:
                period = quarter(year, index)
                previous = None
                for horizon, month in protocol['horizons'].items():
                    origin = timestamp(year, index * 3 + month, 15)
                    training = range(index - protocol['trainingWindowQuarters'], index)
                    config = {'target': {**policy, 'kind': target, 'geography': geography, 'id': target_id},
                              'indicators': [{'id': indicator_id, 'geography': geography, 'frequency': 'monthly', 'transform': 'level'}],
                              'releases': releases, 'origin': origin, 'previousOrigin': previous, 'targetPeriod': period,
                              'trainingPeriods': [quarter(year, q) for q in training], 'intervalLevel': '0.8', 'requestedAssurance': 'none'}
                    forecast = nowcast(config)
                    changed_future = [{**row, 'value': '999'} if row['publishedAt'] > origin else row for row in releases]
                    canary = nowcast({**config, 'releases': changed_future})
                    stable = ('estimate', 'interval', 'coefficients', 'benchmark', 'informationSet', 'news')
                    if any(canary[key] != forecast[key] for key in stable):
                        future_mismatches += 1
                    prematurely_released += forecast['targetAlreadyReleasedAtOrigin']
                    previous = origin
                    if forecast['estimate'] is None or forecast['interval'] is None or forecast['benchmark']['value'] is None:
                        unavailable.append({'geography': geography, 'period': period, 'horizon': horizon, 'origin': origin,
                                            'reason': forecast['unavailableReason'] or 'interval_or_baseline_unavailable'})
                        continue
                    scored.append({'geography': geography, 'horizon': horizon, 'forecast': forecast['estimate'],
                                   'lower': forecast['interval']['lower'], 'upper': forecast['interval']['upper'],
                                   'baseline': forecast['benchmark']['value'], 'previousForecast': (forecast['news'] or {}).get('previousEstimate'),
                                   'actual': first[period]['value'], 'actualPublishedAt': first[period]['publishedAt'], 'forecastOrigin': origin})
        registration = {'id': protocol['id'], 'registeredAt': protocol['registeredAt'], 'splitId': stage,
                        'informationCutoff': protocol['informationCutoff'], 'baselineId': 'last_release',
                        'thresholds': {'maxRelativeMae': protocol['criteria']['maxRelativeMaePerTarget']}}
        metrics = evaluate_nowcasts({'registration': registration, 'rows': scored}) if scored else None
        expected = len(protocol['geographies']) * len(indices) * len(protocol['horizons'])
        integrity = len(scored) + len(unavailable) == expected and not future_mismatches and not prematurely_released
        below_coverage = metrics and float(metrics['overall']['intervalCoverage']) < float(protocol['criteria']['minimumIntervalCoveragePerTarget'])
        status = ('failed' if not integrity or below_coverage or (metrics and metrics['criteria']['met'] is False)
                  else 'inconclusive' if unavailable or not metrics or metrics['criteria']['met'] is None else 'passed')
        report[target] = {'status': status, 'unit': policy['unit'], 'expectedOrigins': expected, 'scoredOrigins': len(scored),
                          'unavailable': unavailable, 'futureReleaseCanaryMismatches': future_mismatches,
                          'releasedTargetsAtOrigin': prematurely_released, 'metrics': metrics, 'observations': scored}
    states = {row['status'] for row in report.values()}
    return {'stage': stage, 'scope': protocol['scope'], 'status': 'failed' if 'failed' in states else 'inconclusive' if 'inconclusive' in states else 'passed',
            'releasePopulationSha256': sha256(json.dumps(artifacts, sort_keys=True).encode()).hexdigest(), 'targets': report}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', choices=['development', 'final'], required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error('attempt already exists')
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    dirty = bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip())
    if dirty:
        parser.error('a clean tree is required for a registered study attempt')
    data = PROTOCOL.read_bytes()
    report = run(json.loads(data), args.stage)
    report.update({'sourceRevision': source, 'protocolSha256': sha256(data).hexdigest(),
                   'environment': {'python': platform.python_version(), 'platform': platform.platform()},
                   'engineSha256': sha256((ROOT.parent / 'services/quant-engine/gefi_quant/macro_nowcast.py').read_bytes()).hexdigest(),
                   'proof': 'unsupported_complete_workload'})
    with args.out.open('x') as stream:
        json.dump(report, stream, indent=2, allow_nan=False)
        stream.write('\n')
    print(f"{args.stage}: {report['status']}")


if __name__ == '__main__':
    main()
