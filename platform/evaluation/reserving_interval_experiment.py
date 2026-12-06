"""Replay the registered synthetic annual-triangle truncation protocol (#204)."""
import argparse
import json
import platform
import subprocess
import time
import random
import statistics
from hashlib import sha256
from pathlib import Path

from gefi_quant.reserving import reserving
from gefi_quant.reserving_intervals import reserve_interval

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = ROOT / 'evaluation/protocols/gfm92-truncation-intervals-v1.json'


def population(spec, final_year):
    rng = random.Random(spec['seed'])
    first = spec['firstAccidentYear']
    last = min(final_year, spec['lastAccidentYear'])
    jitter = int(spec['idiosyncraticIncrementUniformSigned'])
    recovery_age = spec['documentedRecoveryAtDevelopmentMonth']
    recovery = int(spec['documentedNetDecrementMinor'])
    rows = {}
    for year in range(first, last + 1):
        cumulative = int(spec['initialPaidMinor']) + rng.randrange(int(spec['initialPaidUniformJitter']))
        cumulative += (year - first) * int(spec['annualDriftMinor'])
        values = [cumulative]
        for index, age in enumerate(spec['developmentMonths'][1:]):
            if age == recovery_age and year % spec['documentedRecoveryEveryAccidentYears'] == 0:
                increment = -recovery
            else:
                increment = int(spec['baseIncrementsMinor'][index]) + rng.randint(-jitter, jitter)
                if year + age // 12 - 1 >= spec['lateCalendarFirstYear']:
                    increment += int(spec['lateCalendarIncrementAdjustmentsMinor'][index])
                # Ordinary net paid rows only decrease through a declared recovery.
                increment = max(0, increment)
            values.append(values[-1] + increment)
        rows[year] = values
    return rows


def basis_at(rows, age_grid, valuation, method, prior, tail, money):
    years = [year for year in rows if year <= valuation]
    triangle, recoveries, paid = [], [], []
    for year in years:
        count = sum(year + age // 12 - 1 <= valuation for age in age_grid)
        known = rows[year][:count]
        triangle.append([str(value) for value in known] + [None] * (len(age_grid) - count))
        paid.append(str(known[-1]))
        for age, previous, current in zip(age_grid[1:], known, known[1:]):
            if current < previous:
                recoveries.append({'accidentYear': year, 'developmentMonth': age, 'amountMinor': str(previous - current),
                                   'authorId': 'synthetic-dgp', 'sourceId': f'synthetic-recovery-{year}-{age}',
                                   'rationale': 'Recorded synthetic net recovery at this development close.'})
    return {**money, 'valuationDate': f'{valuation}-12-31', 'basis': 'paid', 'representation': 'cumulative',
            'accidentYears': years, 'developmentMonths': age_grid, 'triangle': triangle,
            'paidToDateMinor': paid, 'reportedToDateMinor': paid, 'aPrioriUltimateMinor': [prior] * len(years),
            'recoveries': recoveries, 'tail': {'factor': tail, 'sourceId': 'registered-tail', 'authorId': 'protocol',
                                              'rationale': 'Registered terminal development or sensitivity.'},
            'overrides': [], 'method': method, 'requestedAssurance': 'none'}


def wilson(hits, count):
    if not count:
        return None
    p = hits / count
    z = 1.959963984540054
    scale = 1 + z * z / count
    center = (p + z * z / (2 * count)) / scale
    radius = z * (p * (1 - p) / count + z * z / (4 * count * count)) ** .5 / scale
    return [max(0.0, center - radius), min(1.0, center + radius)]


def measure(rows, mean_initial_paid):
    available = [row for row in rows if row['covered'] is not None]
    count = len(available)
    hits = sum(row['covered'] for row in available)
    recovery = [row for row in available if row['documentedRecovery']]
    widths = [row['widthMinor'] for row in available]
    return {'targets': len(rows), 'available': count, 'unavailable': len(rows) - count,
            'unavailableReasons': {reason: sum(row['unavailableReason'] == reason for row in rows)
                                   for reason in sorted({row['unavailableReason'] for row in rows if row['unavailableReason']})},
            'covered': hits, 'coverage': hits / count if count else None, 'coverageWilson95': wilson(hits, count),
            'pointOnlyCoverage': sum(row['signedErrorMinor'] == 0 for row in available) / count if count else None,
            'medianWidthMinor': statistics.median(widths) if widths else None,
            'meanWidthMinor': statistics.mean(widths) if widths else None,
            'medianWidthOverMeanInitialPaid': statistics.median(widths) / mean_initial_paid if widths else None,
            'signedRunoffBiasMinor': statistics.mean(row['signedErrorMinor'] for row in available) if count else None,
            'runoffMaeMinor': statistics.mean(abs(row['signedErrorMinor']) for row in available) if count else None,
            'meanTailSensitivityMinor': statistics.mean(row['tailSensitivityMinor'] for row in available) if count else None,
            'recoveryTargets': len(recovery), 'recoveryCovered': sum(row['covered'] for row in recovery),
            'recoveryCoverage': sum(row['covered'] for row in recovery) / len(recovery) if recovery else None}


def run(protocol, stage):
    split = protocol['split']
    rows = population(protocol['population'], split[f'{stage}AccidentYears'][1])
    ages = protocol['population']['developmentMonths']
    prior = protocol['population']['priorUltimateMinor']
    money = protocol['money'].copy()
    del money['unit']
    years = range(split[f'{stage}AccidentYears'][0], split[f'{stage}AccidentYears'][1] + 1)
    calibration_years = range(split['calibrationAccidentYears'][0], split['calibrationAccidentYears'][1] + 1)
    mean_initial = statistics.mean(rows[y][0] for y in years)
    observations, summaries, sparse = [], {}, []

    def point(year, maturity, method, tail):
        valuation = year + maturity // 12 - 1
        config = basis_at(rows, ages, valuation, method, prior, tail, money)
        cohort = next(row for row in reserving(config)['cohorts'] if row['accidentYear'] == year)
        return int(cohort['outstandingMinor']) if cohort['outstandingMinor'] is not None else None

    for method in protocol['methods']:
        summaries[method] = {}
        for maturity in split['maturities']:
            first_tail, stress_tail = protocol['interval']['tailAssumptions']
            calibration = []
            for year in calibration_years:
                forecast = point(year, maturity, method, first_tail)
                if forecast is not None:
                    actual = rows[year][-1] - rows[year][maturity // 12 - 1]
                    calibration.append({'accidentYear': year, 'maturityMonths': maturity, 'method': method,
                                        'resolvedDate': f'{year + 3}-12-31', 'signedErrorMinor': str(actual - forecast)})
            batch = []
            for year in [calibration_years.start, *years]:
                valuation = f'{year + maturity // 12 - 1}-12-31'
                eligible = [record for record in calibration if record['resolvedDate'] <= valuation and record['accidentYear'] < year]
                forecast = point(year, maturity, method, first_tail)
                actual = rows[year][-1] - rows[year][maturity // 12 - 1]
                interval = reserve_interval({**money, 'maturityMonths': maturity, 'method': method, 'targetAccidentYear': year,
                                             'calibration': eligible, 'outstandingMinor': str(forecast),
                                             'valuationDate': valuation, 'requestedAssurance': 'none'}) if forecast is not None else None
                present = interval is not None and interval['lowerMinor'] is not None
                low, high = (int(interval['lowerMinor']), int(interval['upperMinor'])) if present else (None, None)
                tail_forecast = point(year, maturity, method, stress_tail) if present else None
                entry = {'method': method, 'maturityMonths': maturity, 'accidentYear': year, 'valuationDate': valuation,
                         'calibrationCount': len(eligible), 'outstandingPointMinor': forecast, 'observedOutstandingMinor': actual,
                         'signedErrorMinor': actual - forecast if forecast is not None else None,
                         'lowerMinor': low, 'upperMinor': high, 'widthMinor': high - low if present else None,
                         'covered': low <= actual <= high if present else None,
                         'unavailableReason': None if present else interval['reason'] if interval else 'base_point_unavailable',
                         'documentedRecovery': rows[year][-1] < rows[year][-2],
                         'tailSensitivityMinor': tail_forecast - forecast if tail_forecast is not None else None}
                (sparse if year == calibration_years.start else batch).append(entry)
            summaries[method][str(maturity)] = measure(batch, mean_initial)
            observations.extend(batch)
    grouped = {(x['method'], x['maturityMonths'], x['accidentYear']): x for x in observations}
    differences = {str(age): [grouped['bornhuetter_ferguson', age, year]['outstandingPointMinor'] - grouped['chain_ladder', age, year]['outstandingPointMinor']
                              for year in years if all(grouped[m, age, year]['outstandingPointMinor'] is not None for m in protocol['methods'])]
                   for age in split['maturities']}
    gates = [s for by_age in summaries.values() for s in by_age.values()]
    integrity = len(observations) == len(years) * len(gates) and all(row['covered'] is None for row in sparse)
    failed = not integrity or any(g['coverage'] < float(protocol['criteria']['minimumObservedCoveragePerMethodAndMaturity'])
                                  or g['medianWidthOverMeanInitialPaid'] > float(protocol['criteria']['maximumMedianWidthOverMeanInitialPaid'])
                                  for g in gates if g['available'])
    status = 'failed' if failed else 'inconclusive' if any(g['unavailable'] for g in gates) else 'passed'
    return {'stage': stage, 'status': status, 'integrity': integrity, 'syntheticPopulationSha256': sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest(),
            'summary': summaries, 'observations': observations, 'sparseStress': sparse, 'pairedBfMinusChainLadderMinor': differences}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', choices=['development', 'final'], required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.stage == 'final' and subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip():
        parser.error('final evaluation requires a clean tree')
    if args.out.exists():
        parser.error('attempt output already exists')
    data = PROTOCOL.read_bytes()
    started = time.monotonic()
    report = run(json.loads(data), args.stage)
    report['protocolSha256'] = sha256(data).hexdigest()
    report['sourceRevision'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    report['environment'] = {'python': platform.python_version(), 'platform': platform.platform(),
                             'implementation': platform.python_implementation()}
    report['durationSeconds'] = time.monotonic() - started
    report['artifactRole'] = 'registered-synthetic-method-evaluation'
    report['assurance'] = 'unsupported_complete_workload'
    with args.out.open('x') as stream:
        json.dump(report, stream, indent=2, allow_nan=False)
        stream.write('\n')
    print(f"{args.stage}: {report['status']}")


if __name__ == '__main__':
    main()
