"""Preregistered one-period credit loss and dependence sensitivity."""
import argparse
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import platform
import random
import subprocess

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / 'protocols/credit-concentration-v1.json'
REGISTRATION = '04c51f9d99bffe8b5f49735e99809992aee2891b'
TAIL_MASS = Fraction(1, 100)


def exact_distribution(exposures, pd, common):
    """Enumerate all independent masks, then mix with the two common-shock atoms."""
    total_exposure = sum(exposures)
    result = Counter({0: common * (1 - pd), total_exposure: common * pd})
    for mask in product((0, 1), repeat=len(exposures)):
        defaults = sum(mask)
        probability = (1 - common) * pd**defaults * (1 - pd)**(len(exposures) - defaults)
        defaulted = sum(exposure * flag for exposure, flag in zip(exposures, mask, strict=True))
        result[defaulted] += probability
    return {exposure: probability for exposure, probability in result.items() if probability}


def sampled_distribution(exposures, pd, common, paths, seed):
    generator = random.Random(seed)
    counts = Counter()
    total = sum(exposures)
    for _ in range(paths):
        if generator.randrange(common.denominator) < common.numerator:
            defaulted = total if generator.randrange(pd.denominator) < pd.numerator else 0
        else:
            defaulted = sum(value for value in exposures if generator.randrange(pd.denominator) < pd.numerator)
        counts[defaulted] += 1
    return counts


def metrics(distribution, exposure, severity):
    """Expected loss, lower 99th-percentile quantile and upper-1%-mass mean."""
    if sum(distribution.values()) != 1:
        raise ValueError('probability mass must sum to one')
    mean = sum(loss * probability for loss, probability in distribution.items())
    remaining, tail_sum = TAIL_MASS, Fraction(0)
    for loss, probability in sorted(distribution.items(), reverse=True):
        if remaining <= 0:
            quantile = loss
            break
        take = min(remaining, probability)
        tail_sum += take * loss
        remaining -= take
        if probability > take:
            quantile = loss
            break
    scale = severity / exposure
    return {'expectedLoss': mean * scale, 'var99': quantile * scale,
            'expectedShortfall99': tail_sum / TAIL_MASS * scale}


def run(protocol):
    pd, severity = Fraction(protocol['borrowerPd']), Fraction(protocol['lossSeverity'])
    thresholds = {key: Fraction(value) for key, value in protocol['maxAbsoluteErrorExposureFractions'].items()}
    paths = protocol['sample']['pathsPerCase']
    cases = {}
    for portfolio, balances in sorted(protocol['population'].items()):
        for dependence, weight in sorted(protocol['commonShockProbability'].items()):
            name = f'{portfolio}-{dependence}'
            seed = protocol['sample']['seed'] + int.from_bytes(sha256(name.encode()).digest()[:8], 'big')
            common = Fraction(weight)
            exact = exact_distribution(balances, pd, common)
            sampled = sampled_distribution(balances, pd, common, paths, seed)
            exact_metrics = metrics(exact, sum(balances), severity)
            sample_metrics = metrics({loss: Fraction(n, paths) for loss, n in sampled.items()},
                                     sum(balances), severity)
            differences = {key: abs(sample_metrics[key] - expected) for key, expected in exact_metrics.items()}
            passed = exact_metrics['expectedLoss'] == Fraction(12, 1000) and all(
                error <= thresholds[key] for key, error in differences.items())
            cases[name] = {
                'status': 'passed' if passed else 'failed', 'seed': seed,
                'portfolioExposureMinor': sum(balances), 'largestExposureMinor': max(balances),
                'paths': sum(sampled.values()),
                'exact': {key: str(value) for key, value in exact_metrics.items()},
                'observed': {key: str(value) for key, value in sample_metrics.items()},
                'absoluteError': {key: str(value) for key, value in differences.items()},
                'limits': {key: str(value) for key, value in thresholds.items()},
                'sampleDefaultedExposureHistogramMinor': dict(sorted(sampled.items())),
            }
    return {'id': protocol['id'], 'scope': protocol['scope'],
            'status': 'passed' if all(c['status'] == 'passed' for c in cases.values()) else 'failed',
            'cases': cases}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error('attempt already exists')
    git = lambda *args: subprocess.check_output(['git', *args], cwd=HERE)
    if git('status', '--porcelain'):
        parser.error('registered attempt requires a clean checkout')
    raw = PROTOCOL.read_bytes()
    if raw != git('show', f'{REGISTRATION}:platform/evaluation/protocols/{PROTOCOL.name}'):
        parser.error('protocol differs from the preregistered bytes')
    result = run(json.loads(raw))
    result.update({'registrationRevision': REGISTRATION, 'sourceRevision': git('rev-parse', 'HEAD').decode().strip(),
                   'protocolSha256': sha256(raw).hexdigest(), 'runnerSha256': sha256(Path(__file__).read_bytes()).hexdigest(),
                   'environment': {'python': platform.python_version(), 'platform': platform.platform()}})
    with args.out.open('x') as target:
        json.dump(result, target, indent=2, allow_nan=False)
        target.write('\n')
    print(result['status'])


if __name__ == '__main__':
    main()
