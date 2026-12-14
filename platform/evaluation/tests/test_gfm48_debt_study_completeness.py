"""GF-M48 v1 debt study held to its whole registered input (#160).

The registered measurement (gfm_s03_venture.gf_m48) keeps the executions that carry no errorCode, pairs output periods
with input periods by position and never reads cashEvents. A producer that drops a period, refuses a valid grid point
or omits its settlement events therefore still passes every registered criterion, and the omitted events leave the
report identical. The protocol, its measurement module and the producer are registered or pinned, so they stay as they
are and completeness is recomputed here from the frozen study and the registered grid alone:

- the executed inputs are exactly the registered population, each frozen case and each grid point once;
- only the refusals the frozen study registers are refusals, every other execution is computed;
- a computed execution returns every input period with its dates and every facility exactly once;
- every facility period carries one draw event at the period start and one service event at the settlement date, each
  for the signed amount of its facility row in the schedule currency, and no other event;
- the report's denominators are the sizes of that population.

Arithmetic on public synthetic fixtures only. These expectations are for protocol v1: a later revision (for example a
case that legitimately stops on arrears and returns a blocked prefix) needs its own reviewed outcomes.
"""
import copy
import json
import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import gfm_experiments as gfm  # noqa: E402

EXPERIMENT = 'GF-M48'
REFERENCE = 'reference-two-facility-waterfall'
# Registered v1 population, reviewed against population.perturbationGrid.appliesTo: 7 frozen cases (2 of them registered
# refusals) and 10 grid points, one of which has two periods, all over two facilities; two cash events per facility period.
TOTALS = {'executions': 17, 'refusals': 2, 'computed': 15, 'periods': 16, 'facilityPeriods': 32, 'cashEvents': 64}
PAID = ('feesPaidMinor', 'interestPaidMinor', 'mandatoryPrincipalPaidMinor', 'sweepPrincipalPaidMinor')
# What each registered denominator has to count.
DENOMINATORS = {'principal-roll-forward-residual-max': 'facilityPeriods', 'cash-roll-forward-residual-max': 'periods',
                'accrual-residual-max': 'facilityPeriods', 'commitment-limit-violation-count': 'facilityPeriods',
                'repayment-order-violation-count': 'facilityPeriods', 'reexecution-mismatch-count': 'executions'}


def key(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'))


def registered_population(protocol, spec):
    """Every registered input: the frozen cases, then the grid as population.perturbationGrid.appliesTo words it."""
    grid = protocol['population']['perturbationGrid']
    (reference,) = [case['input'] for case in spec['cases'] if case['id'] == REFERENCE]
    inputs = [case['input'] for case in spec['cases']]

    def point(change):
        data = copy.deepcopy(reference)
        change(data)
        inputs.append(data)

    def revolver(items, name='id'):
        (found,) = [item for item in items if item[name] == 'revolver']
        return found

    def every_day_count(data, convention):
        for facility in data['facilities']:
            facility['dayCount'] = convention

    def year_boundary(data):
        boundary = grid['yearBoundaryPeriod']
        data['periods'][0].update(startDate=boundary['startDate'], endExclusive=boundary['endExclusive'])
        every_day_count(data, boundary['dayCount'])

    def negative_reference(data, floor):
        quote = {'effectiveDate': '2020-01-01', 'referenceRatePpm': grid['negativeReference']['revolverReferenceRatePpm']}
        revolver(data['facilities']).update(ratePath=[quote], referenceFloorPpm=floor)
    for convention in grid['dayCount']:
        point(lambda data: every_day_count(data, convention))
    point(year_boundary)
    for floor in grid['negativeReference']['revolverReferenceFloorPpm']:
        point(lambda data: negative_reference(data, floor))
    for draw in grid['revolverDrawMinor']:
        point(lambda data: revolver(data['periods'][0]['actions'], 'facilityId').update(drawMinor=draw))
    for sweep in grid['sweepPpm']:
        point(lambda data: data.update(sweepPpm=sweep))
    point(lambda data: data['periods'].append(copy.deepcopy(grid['secondPeriod'])))
    return inputs


def registered_refusals(spec):
    """Frozen cases whose hand-derived checks register a refusal: input -> the exact refused output."""
    refusals = {}
    for case in spec['cases']:
        checks = {check['path']: check['expected'] for check in case['checks']}
        if 'errorCode' in checks:
            refusals[key(case['input'])] = checks
    return refusals


def owed(protocol, spec):
    """What a complete study covers, counted from the registered inputs alone (no producer output is read)."""
    inputs, refusals = registered_population(protocol, spec), registered_refusals(spec)
    computed = [data for data in inputs if key(data) not in refusals]
    facility_periods = sum(len(data['periods']) * len(data['facilities']) for data in computed)
    return {'executions': len(inputs), 'refusals': len(inputs) - len(computed), 'computed': len(computed),
            'periods': sum(len(data['periods']) for data in computed), 'facilityPeriods': facility_periods,
            'cashEvents': 2 * facility_periods}


def shortfalls(protocol, spec, calls, report):
    """Every way the recorded executions and their report fall short of the registered population; [] when complete."""
    problems, refusals = set(), registered_refusals(spec)
    if Counter(key(data) for data, _, _ in calls) != Counter(key(data) for data in registered_population(protocol, spec)):
        problems.add('population')
    for data, recorded, _ in calls:
        out = json.loads(recorded)
        # A registered refusal is already held to its exact code and field by the reference-check-agreement criterion.
        if key(data) in refusals:
            continue
        # A blocked prefix is a legitimate producer outcome, but protocol v1 registers no case that returns one.
        if 'errorCode' in out or out.get('computationStatus') != 'computed':
            problems.add('unexpected refusal')
            continue
        if len(out['periods']) != len(data['periods']):
            problems.add('period count')
        for index, (asked, period) in enumerate(zip(data['periods'], out['periods'])):
            if (period['startDate'], period['endExclusive']) != (asked['startDate'], asked['endExclusive']):
                problems.add('period dates')
            rows = {row['facilityId']: row for row in period['facilities']}
            if len(rows) != len(period['facilities']) or set(rows) != {f['id'] for f in data['facilities']}:
                problems.add('facilities')
                continue
            # Draws settle at the period start and debt service at its end. The facility rows these amounts come from
            # are already held to the inputs by the registered commitment-limit and repayment-order criteria.
            expected = [(f'draw_{identity}_{index}', asked['startDate'], row['drawMinor'], data['currency'])
                        for identity, row in rows.items()]
            expected += [(f'service_{identity}_{index}', asked['endExclusive'], str(-sum(int(row[k]) for k in PAID)), data['currency'])
                         for identity, row in rows.items()]
            events = [(event['id'], event['date'], event['amountMinor'], event['currency']) for event in period['cashEvents']]
            if sorted(events) != sorted(expected):
                problems.add('cash events')
    due = owed(protocol, spec)
    measured = {m['id']: m['denominator'] for m in report['metrics']}
    if report['population']['modelExecutions'] != due['executions'] or any(measured[m] != due[size] for m, size in DENOMINATORS.items()):
        problems.add('report denominators')
    return sorted(problems)


def study(corrupt=None, substitute=None):
    """Run the registered experiment end to end, keeping the recorded executions that run_experiment discards.

    ``corrupt`` edits what the producer returns for the two-period February grid point and ``substitute`` replaces that
    grid point's input. Both act in memory, on execution and on replay alike, so the registered run sees a consistently
    wrong study rather than a re-execution mismatch."""
    runners, start, call = [], gfm.Runner.__init__, gfm.Runner.__call__

    def started(self, spec):
        start(self, spec)
        runners.append(self)
        model = self.function

        def producer(data):
            out = model(data)
            if corrupt is not None and len(data['periods']) == 2:
                out = copy.deepcopy(out)
                corrupt(out)
            return out
        self.function = producer

    def called(self, data):
        return call(self, substitute if substitute is not None and len(data['periods']) == 2 else data)
    with patch.object(gfm.Runner, '__init__', started), patch.object(gfm.Runner, '__call__', called):
        report = gfm.run_experiment(EXPERIMENT)
    (run,) = runners
    return report, run.calls


def last(out):
    return out['periods'][-1]


def without_settlements(out):
    last(out)['cashEvents'] = [event for event in last(out)['cashEvents'] if not event['id'].startswith('service_')]


def refused(out):
    out.clear()
    out.update(errorCode='DIAGNOSTIC_REFUSAL', field='periods')


# Each injected fault and exactly what it must trip. Only the duplicated facility fails a registered criterion; the
# others leave the report passed, and those that touch cashEvents alone leave it identical.
FAULTS = [
    ('missing period', lambda out: out['periods'].pop(), ['period count', 'report denominators']),
    ('missing settlements', without_settlements, ['cash events']),
    ('unexpected refusal', refused, ['report denominators', 'unexpected refusal']),
    ('wrong period dates', lambda out: last(out).update(startDate=out['periods'][0]['startDate']), ['period dates']),
    ('duplicate facility', lambda out: last(out)['facilities'].__setitem__(-1, last(out)['facilities'][0]), ['facilities']),
    ('duplicate event', lambda out: last(out)['cashEvents'].append(last(out)['cashEvents'][-1]), ['cash events']),
    ('wrong date', lambda out: last(out)['cashEvents'][-1].update(date=last(out)['startDate']), ['cash events']),
    ('wrong amount', lambda out: last(out)['cashEvents'][-1].update(amountMinor='0'), ['cash events']),
    ('wrong currency', lambda out: last(out)['cashEvents'][-1].update(currency='EUR'), ['cash events']),
]


class DebtStudyCompleteness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol, _ = gfm.load_protocol(EXPERIMENT)
        cls.spec = gfm.load_study(cls.protocol)

    def test_registered_population_is_the_reviewed_one(self):
        self.assertEqual(self.protocol['version'], 'v1', 'a new GF-M48 revision needs its own reviewed completeness expectations')
        self.assertEqual(owed(self.protocol, self.spec), TOTALS)
        inputs = registered_population(self.protocol, self.spec)
        self.assertEqual(len({key(data) for data in inputs}), len(inputs))
        self.assertEqual(sorted(checks['errorCode'] for checks in registered_refusals(self.spec).values()),
                         ['AMBIGUOUS_PRIORITY', 'MATURITY_PERIOD_BOUNDARY_REQUIRED'])

    def test_registered_study_covers_every_case_period_and_settlement_event(self):
        report, calls = study()
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(shortfalls(self.protocol, self.spec, calls, report), [])
        # The settlement the research found could vanish unnoticed: both service events of the February period.
        (february,) = [json.loads(out) for data, out, _ in calls if len(data['periods']) == 2]
        service = [event for event in last(february)['cashEvents'] if event['id'].startswith('service_')]
        self.assertEqual([(event['date'], event['currency']) for event in service], [('2026-03-01', 'USD')] * 2)
        self.assertEqual(sum(int(event['amountMinor']) for event in service), -12263)

    def test_every_injected_omission_or_substitution_is_reported(self):
        for name, corrupt, expected in FAULTS:
            with self.subTest(fault=name):
                report, calls = study(corrupt=corrupt)
                self.assertEqual(shortfalls(self.protocol, self.spec, calls, report), expected)
        with self.subTest(fault='substituted case'):
            # The February grid point silently replaced by a second run of the reference case: still 17 executions.
            (reference,) = [case['input'] for case in self.spec['cases'] if case['id'] == REFERENCE]
            report, calls = study(substitute=reference)
            self.assertEqual(report['population']['modelExecutions'], TOTALS['executions'])
            self.assertEqual(shortfalls(self.protocol, self.spec, calls, report), ['population', 'report denominators'])


if __name__ == '__main__':
    unittest.main()
