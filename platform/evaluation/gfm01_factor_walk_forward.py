"""Registered synthetic factor-bridge validation; raw evidence pending shared admission.

Retain failures. No real economic performance, product approval or proof claim.
"""
import argparse
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform
import resource
import signal
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
REPO = PLATFORM.parent
PROTOCOL = HERE / 'protocols/gfm01-factor-walk-forward-v1.json'
sys.path.insert(0, str(PLATFORM / 'services/quant-engine'))
from gefi_quant.cash import NumericalError
from gefi_quant.forecast_common import errors, text
from gefi_quant.macro_factor_bridge import VERSION, factor_nowcast
from gefi_quant.macro_nowcast import evaluate_nowcasts
from synthetic_macro_factor_calendar import generate, quarter_name, request_at, stamp


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def summarize(rows, registration):
    if not rows:
        return None
    result = evaluate_nowcasts({'registration': registration, 'rows': rows})
    # Preserve the shared evaluator's own caller-supplied/not-admitted labels.
    result['observations'] = len(rows)
    result['meanIntervalWidth'] = text(sum((F(r['upper']) - F(r['lower']) for r in rows), F(0)) / len(rows))
    result['coverageMinusNominal'] = text(F(result['overall']['intervalCoverage']) - F(4, 5))
    changes = [(F(r['forecast']) - F(r['baseline']), F(r['actual']) - F(r['baseline'])) for r in rows]
    nonzero = [(f, a) for f, a in changes if a != 0]
    result['directionalChange'] = {
        'denominator': len(nonzero), 'excludedZeroActualChanges': len(changes) - len(nonzero),
        'accuracy': text(F(sum((f > 0) == (a > 0) and f != 0 for f, a in nonzero), len(nonzero))) if nonzero else None,
        'reference': 'change_from_same_origin_last_visible_target'}
    return result


def run(protocol, stage, registered_at):
    if protocol['producer']['version'] != VERSION:
        raise ValueError('producer version mismatch')
    indices = protocol[stage + 'QuarterIndices']
    population = generate(protocol, protocol['seeds'][stage])
    registration = dict(id=protocol['id'], registeredAt=registered_at, splitId=stage,
                        informationCutoff=stamp(protocol, indices[0] * 3, 1), baselineId='last_release',
                        thresholds={'maxRelativeMae': protocol['criteria']['maxRelativeMaePerTarget']})
    observations = []; scored = {target: [] for target in protocol['targets']}
    integrity = Counter(population=0, canary=0, alreadyReleased=0, inputMutation=0, trainingWindow=0)
    ids = set(); missing = Counter(); legacy_missing = Counter(); legacy_pairs = {t: [] for t in scored}
    calls = 0
    for geography in protocol['geographies']:
        for q in indices:
            for horizon in protocol['horizons']:
                for target in protocol['targets']:
                    request = request_at(protocol, population, geography, target, q, horizon)
                    key = f'{geography}:{target}:{q}:{horizon}'
                    integrity['population'] += key in ids; ids.add(key)
                    before = digest(request)
                    calls += 1
                    try:
                        result = factor_nowcast(request)
                    except NumericalError as error:
                        result = {'computationStatus': 'unavailable', 'unavailableReason': error.code}
                    integrity['inputMutation'] += digest(request) != before
                    canary = deepcopy(request); changed = 0
                    for release in canary['releases']:
                        if release['publishedAt'] > request['origin']:
                            release['value'] = '999'; changed += 1
                    calls += 1
                    try:
                        altered = factor_nowcast(canary)
                    except NumericalError as error:
                        altered = {'computationStatus': 'unavailable', 'unavailableReason': error.code}
                    def substantive(value):
                        return {k: v for k, v in value.items() if k != 'configurationSha256'}
                    canary_ok = changed > 0 and substantive(result) == substantive(altered)
                    integrity['canary'] += not canary_ok
                    integrity['trainingWindow'] += (request['trainingPeriods'] != [quarter_name(protocol, i) for i in range(q - protocol['trainingWindowQuarters'], q)])
                    actual = next(r for r in request['releases'] if r['seriesId'] == target
                                  and r['period'] == request['targetPeriod'] and r['vintage'] == 1)
                    integrity['alreadyReleased'] += actual['publishedAt'] <= request['origin']
                    observed = dict(id=key, target=target, geography=geography, quarterIndex=q, horizon=horizon,
                                    inputSha256=before, configuration={k: v for k, v in request.items() if k != 'releases'},
                                    firstRelease=actual, futureCanaryChanged=changed, futureCanaryPassed=canary_ok,
                                    output=result)
                    observations.append(observed)
                    if result['computationStatus'] != 'completed' or result.get('benchmark', {}).get('value') is None:
                        missing[result.get('unavailableReason', 'missing_benchmark')] += 1
                        legacy_missing['factor_unavailable_legacy_not_invoked'] += 1
                        continue
                    integrity['alreadyReleased'] += result['informationSet']['targetAlreadyReleasedAtOrigin']
                    row = dict(geography=geography, horizon=horizon, forecast=result['estimate'],
                               lower=result['interval']['lower'], upper=result['interval']['upper'],
                               baseline=result['benchmark']['value'], actual=actual['value'],
                               previousForecast=result['news']['previousEstimate'] if result['news'] else None,
                               actualPublishedAt=actual['publishedAt'], forecastOrigin=request['origin'])
                    scored[target].append((row, q))
                    legacy = result['legacyBridge']
                    if legacy.get('estimate') is not None:
                        legacy_pairs[target].append((F(legacy['estimate']), F(result['estimate']), F(actual['value'])))
                    else:
                        legacy_missing[legacy.get('reason', legacy['status'])] += 1
    expected = len(indices) * len(protocol['geographies']) * len(protocol['horizons']) * len(scored)
    integrity['population'] += abs(len(observations) - expected)
    metrics = {}
    for target, entries in scored.items():
        pairs = legacy_pairs[target]
        rows = [r for r, _ in entries]
        metrics[target] = {
            'unit': protocol['targets'][target]['unit'],
            'expectedOrigins': expected // len(scored), 'scoredOrigins': len(entries),
            'unavailableOrigins': expected // len(scored) - len(entries), 'all': summarize(rows, registration),
            'byRegime': {name: summarize([r for r, q in entries if (q >= 20) == stress], registration)
                         for name, stress in [('pre_break', False), ('stress', True)]},
            'legacyCommonOrigins': {'observations': len(pairs), 'legacy': errors((a, y) for a, _, y in pairs),
                                    'factor': errors((f, y) for _, f, y in pairs)}}
    failed = any(integrity.values()) or any(m['all'] is not None and m['all']['criteria']['met'] is False for m in metrics.values())
    inconclusive = bool(missing) or any(m['all'] is None or m['all']['criteria']['met'] is None
                                       or m['all']['overall']['meanAbsoluteRevision'] is None
                                       or m['all']['directionalChange']['accuracy'] is None for m in metrics.values())
    return {'experimentId': 'GF-M01', 'experimentVersion': protocol['experimentVersion'], 'stage': stage,
            'status': 'failed' if failed else 'inconclusive' if inconclusive else 'passed',
            'population': {'expectedOrigins': expected, 'retainedOrigins': len(observations),
                           'scoredOrigins': sum(map(len, scored.values())), 'unavailableOrigins': sum(missing.values()),
                           'producerCallsIncludingCanaries': calls},
            'integrityFailures': dict(integrity), 'unavailableReasons': dict(missing),
            'legacyUnavailableReasons': dict(legacy_missing), 'metricsByTarget': metrics,
            'inputPopulationSha256': digest(population), 'inputPopulation': population, 'observations': observations,
            'proof': 'not_run', 'proofScope': protocol['proofStatus'], 'privacy': 'not_run',
            'sharedAdmission': protocol['sharedAdmission'], 'limitations': protocol['limitations']}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=REPO, text=True).strip()


def registration_info():
    if git('rev-parse', '--is-shallow-repository') == 'true':
        raise ValueError('full registration history required')
    path = str(PROTOCOL.relative_to(REPO))
    registration = git('log', '--diff-filter=A', '--format=%H', '--', path).splitlines()[-1]
    introduced = git('log', '--diff-filter=A', '--format=%H', '--', str(Path(__file__).resolve().relative_to(REPO))).splitlines()
    if not introduced or introduced[-1] == registration:
        raise ValueError('registration must precede study implementation')
    if subprocess.run(['git', 'merge-base', '--is-ancestor', registration, introduced[-1]], cwd=REPO).returncode:
        raise ValueError('registration not ancestral to study implementation')
    registered = subprocess.check_output(['git', 'show', registration + ':' + path], cwd=REPO)
    if registered != PROTOCOL.read_bytes():
        raise ValueError('protocol drift requires new version')
    timestamp = datetime.fromisoformat(git('show', '-s', '--format=%cI', registration)).astimezone(timezone.utc)
    return {'commit': registration, 'committedAt': timestamp.strftime('%Y-%m-%dT%H:%M:%SZ'),
            'protocolSha256': sha256(registered).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', choices=('development', 'final'), required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--development-report', type=Path)
    args = parser.parse_args()
    if git('status', '--porcelain'):
        parser.error('clean committed checkout required')
    if args.out.exists():
        parser.error('attempt output exists; never overwrite')
    protocol = json.loads(PROTOCOL.read_bytes()); registration = registration_info()
    sources = [Path(__file__), HERE / 'synthetic_macro_factor_calendar.py',
               *[PLATFORM / 'services/quant-engine/gefi_quant' / name for name in
                 ('macro_factor_bridge.py', 'macro_nowcast.py', 'forecast_common.py', 'reference_common.py', 'cash.py', '__init__.py')]]
    hashes = {str(p.relative_to(REPO)): sha256(p.read_bytes()).hexdigest() for p in sources}
    for p in sources[2:]:
        pinned = subprocess.check_output(['git', 'show', registration['commit'] + ':' + str(p.relative_to(REPO))], cwd=REPO)
        if pinned != p.read_bytes():
            parser.error('producer/dependency drift since registration')
    if args.stage == 'final':
        if args.development_report is None:
            parser.error('final requires retained development report')
        development = json.loads(args.development_report.read_bytes())
        if (development['stage'] != 'development' or development['registration'] != registration
                or development['sourceSha256'] != hashes):
            parser.error('development protocol/source identity differs')
        retained = subprocess.check_output(['git', 'show', 'HEAD:' + str(args.development_report.resolve().relative_to(REPO))], cwd=REPO)
        if retained != args.development_report.read_bytes():
            parser.error('development must be committed before final')
    source = git('rev-parse', 'HEAD'); started = datetime.now(timezone.utc).isoformat(); begin = time.monotonic()
    def timeout(*_):
        raise TimeoutError('registered wall budget exceeded')
    signal.signal(signal.SIGALRM, timeout); signal.alarm(protocol['computeBounds']['wallSeconds'])
    try:
        report = run(protocol, args.stage, registration['committedAt'])
    except (TimeoutError, MemoryError) as error:
        report = {'experimentId': 'GF-M01', 'stage': args.stage, 'status': 'blocked', 'reason': type(error).__name__,
                  'sharedAdmission': protocol['sharedAdmission']}
    finally:
        signal.alarm(0)
    if git('status', '--porcelain') or git('rev-parse', 'HEAD') != source or any(sha256(p.read_bytes()).hexdigest() != hashes[str(p.relative_to(REPO))] for p in sources):
        raise ValueError('source changed during execution')
    import numpy as np
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report.update(sourceRevision=source, sourceSha256=hashes, registration=registration,
                  startedAt=started, completedAt=datetime.now(timezone.utc).isoformat(),
                  environment={'python': platform.python_version(), 'numpy': np.__version__, 'platform': platform.platform(),
                               'pythonBinarySha256': sha256(Path(sys.executable).resolve().read_bytes()).hexdigest(),
                               'numpyBuild': np.__config__.show(mode='dicts'),
                               'requirementsLockSha256': sha256((PLATFORM / 'ci/requirements.lock').read_bytes()).hexdigest()},
                  resources={'wallSeconds': time.monotonic()-begin, 'wallEnforcement': 'SIGALRM',
                             'peakProcessRSS': peak, 'peakProcessRSSUnits': 'bytes' if sys.platform == 'darwin' else 'KiB',
                             'memoryBudgetBytes': protocol['computeBounds']['memoryBudgetBytes'],
                             'memoryEnforcement': 'not_established_observed_RSS_only'},
                  developmentReportSha256=sha256(args.development_report.read_bytes()).hexdigest() if args.development_report else None)
    with args.out.open('x') as target:
        json.dump(report, target, indent=2, allow_nan=False); target.write('\n')
    print(json.dumps({k: report[k] for k in ('stage', 'status', 'resources')}))


if __name__ == '__main__':
    main()
