"""GF-M66 measures of the exact-clock version (protocol gfm_protocols/v3.GF-M66.json).

Every grid of v1 runs again with its times written as text, and the code of v1 checks the answers. The labels that the
declared end of the records allows are worked out here from the replay of v1, not read from the engine.
"""
import copy
from fractions import Fraction
import re

from gefi_quant.cash import NumericalError
from gefi_quant.hft_signal import hft_signal
from gfm_experiments import cases_of, metric
from gfm_measures import gf_m66 as first

TEXT = re.compile(r'0|[1-9][0-9]*')
INSIDE, BEYOND, NO_BOOK = 'observed_horizon_inside_declared_coverage', 'unavailable_declared_coverage_end', 'unavailable_book_at_label_horizon'
ONLY_NEW = ('modelVersion', 'configurationSha256', 'upstreamConfigurationSha256', 'upstreamModelVersion', 'artifactVersion', 'timeUnit', 'clockEncoding',
            'dataCoverageEndNs', 'dataCoverageStatus', 'workBound', 'input', 'limitations')
LIMIT = 2_000_000


def is_clock(key):
    return key.endswith('Ns') or key in ('seq', 'missingMessages')


def clocks(value, change, key=''):
    """The same value with `change` applied to everything that stands for a time or a place in the order of messages."""
    if isinstance(value, dict):
        return {k: clocks(v, change, k) for k, v in value.items()}
    if isinstance(value, list):
        return [clocks(v, change, key) for v in value]
    return change(value) if is_clock(key) and value is not None else value


def as_text(data, coverage=None):
    if coverage is None:
        hawkes = data.get('hawkes') or {}
        coverage = max([0, hawkes.get('windowEndNs', 0), *(m['timestampNs'] for m in data['messages']), *data['sampleTimesNs']]) + data['labelHorizonNs']
    return {**clocks(data, str), 'dataCoverageEndNs': str(coverage)}


def as_numbers(value):
    return clocks(value, int)


def without_input(out):
    return {k: v for k, v in out.items() if k != 'input'}


def clock_texts(value, key=''):
    if isinstance(value, dict):
        for k, v in value.items():
            yield from clock_texts(v, k)
    elif isinstance(value, list):
        for v in value:
            yield from clock_texts(v, key)
    elif is_clock(key) and value is not None:
        yield value


def coverage_violations(data, out):
    """`data` and `out` have times as numbers. The replay of v1 tells the book at each label, and the date decides if it counts."""
    wrong = 0
    end, horizon = data['dataCoverageEndNs'], data['labelHorizonNs']
    for block, expected in zip(out['signalByDelay'], first.expected_signal(data), strict=True):
        errors = []
        for t, row, known in zip(data['sampleTimesNs'], block['samples'], expected['rows'], strict=True):
            if known['status'] != 'emitted':
                wrong += 'labelStatus' in row or 'label' in row
                continue
            status = BEYOND if t + horizon > end else INSIDE if known['label'] else NO_BOOK
            wrong += row.get('labelStatus') != status
            wrong += (row.get('label') is not None) != (status == INSIDE)
            if status == INSIDE:
                errors.append(known['label'])
        wrong += block['labelledCount'] != len(errors)
        for name, values in (('meanSquaredError', [(change - forecast) ** 2 for change, forecast in errors]), ('zeroForecastMeanSquaredError', [change ** 2 for change, _ in errors])):
            got = block[name]
            wrong += got is not None if not values else not first.same_number(got, sum(values, Fraction(0)) / len(values))
    return wrong


def signals(out):
    return [[{k: v for k, v in row.items() if k not in ('label', 'labelStatus')} for row in block['samples']] for block in out['signalByDelay']]


def units_of(data):
    messages, samples, delays = data['messages'], len(data['sampleTimesNs']), len(data['observationDelaysNs'])
    b = len(messages) + sum(len(m['bids']) + len(m['asks']) for m in messages if m['type'] == 'snapshot')
    units = b * (1 + 2 * samples * delays) + 2 * samples * delays * b * b.bit_length()
    return units + (sum(m['type'] == 'trade' for m in messages) * (2 + samples) if data['hawkes'] else 0)


def same_as_before(data, out):
    try:
        old = hft_signal(copy.deepcopy(data))
    except NumericalError:
        return False
    new = {k: v for k, v in out.items() if k not in ONLY_NEW}
    for block in new['signalByDelay']:
        for row in block['samples']:
            row.pop('labelStatus', None)
    return new == {k: v for k, v in old.items() if k not in ONLY_NEW}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = {case['id']: case['input'] for case in spec['cases']}
    counts = dict.fromkeys(('coverage', 'clock', 'earlier', 'work', 'computed', 'compared', 'rows'), 0)

    def check(sent, out):
        """Every computed execution, with the input as it was sent."""
        if not first.computed(out):
            return
        data, numbers = as_numbers(sent), as_numbers(copy.deepcopy(without_input(out)))
        counts['computed'] += 1
        counts['rows'] += sum(len(block['samples']) for block in out['signalByDelay'])
        counts['coverage'] += coverage_violations(data, numbers)
        counts['clock'] += (any(not isinstance(v, str) or not TEXT.fullmatch(v) for v in clock_texts(without_input(out)))
                            or out['dataCoverageEndNs'] != sent['dataCoverageEndNs'] or out['input'] != sent)
        counts['work'] += out['workBound']['estimatedUnits'] != units_of(data)

    def execute(sent):
        out = run(sent)
        check(sent, out)
        return out

    def compared(data, out):
        if first.computed(out):
            counts['compared'] += 1
            counts['earlier'] += not same_as_before(data, out)

    def with_numbers(data):
        """One execution of a grid of v1: times as text on the way in, and as numbers on the way out."""
        out = execute(as_text(data))
        numbers = as_numbers(copy.deepcopy(without_input(out)))
        compared(data, numbers)
        return numbers

    for name, out in observed.items():
        check(inputs[name], out)
    known = [case['id'] for case in first_cases(spec, grid)]
    plain = {name: {k: v for k, v in as_numbers(inputs[name]).items() if k != 'dataCoverageEndNs'} for name in known}
    answers = {name: as_numbers(copy.deepcopy(without_input(observed[name]))) for name in known}
    for name in known:
        compared(plain[name], answers[name])
    old_protocol = {**protocol, 'population': {**protocol['population'], 'caseIds': known}}
    old_spec = {**spec, 'cases': [{**case, 'input': plain[case['id']]} for case in spec['cases'] if case['id'] in plain]}
    kept = first.measure(old_protocol, old_spec, with_numbers, answers)

    base = plain[grid['base']]
    dense_input = {**copy.deepcopy(base), **{k: list(grid['dense'][k]) for k in ('observationDelaysNs', 'sampleTimesNs')}}
    dense = as_numbers(copy.deepcopy(without_input(execute(as_text(dense_input)))))
    after = 0
    for end in grid['declaredCoverage']['dataCoverageEndNs']:
        out = as_numbers(copy.deepcopy(without_input(execute(as_text(dense_input, int(end))))))
        counts['coverage'] += sum(a != b for x, y in zip(signals(dense), signals(out), strict=True) for a, b in zip(x, y, strict=True))
        after += sum(row.get('label') is not None and row['sampleTimeNs'] + base['labelHorizonNs'] > int(end)
                     for block in hft_signal(copy.deepcopy(dense_input))['signalByDelay'] for row in block['samples'])
    for shift in map(int, grid['longTimeShifts']['shifts']):
        out = as_numbers(copy.deepcopy(without_input(execute(as_text(first.rewrite_messages(dense_input, shift=shift))))))
        counts['clock'] += first.invariance(dense, out, shift=shift) > 0
    limit = grid['workLimit']
    for size in limit['messages']:
        opening = next(m for m in base['messages'] if m['seq'] == 1)
        trades = [{'seq': 1 + i, 'timestampNs': opening['timestampNs'] + i, 'type': 'trade'} for i in range(1, size)]
        data = {**copy.deepcopy(base), 'messages': [opening, *trades], 'sampleTimesNs': list(range(1, limit['samples'] + 1)), 'observationDelaysNs': list(range(limit['delays']))}
        out = execute(as_text(data))
        counts['work'] += (out.get('errorCode') == 'REPLAY_WORK_LIMIT') != (units_of(data) > LIMIT) or not (first.computed(out) or units_of(data) > LIMIT)
    return [*kept,
            metric('declared-coverage-violation-count', counts['coverage'], 'fields', counts['rows']),
            metric('exact-clock-mismatch-count', counts['clock'], 'executions', counts['computed']),
            metric('earlier-version-difference-count', counts['earlier'], 'executions', counts['compared']),
            metric('work-bound-mismatch-count', counts['work'], 'executions', counts['computed']),
            metric('labels-after-the-records-in-earlier-version', after, 'labels')]


def first_cases(spec, grid):
    """The five cases of v1, which stand first in the study and are the ones it measures."""
    names = ('causal-features-and-labels', 'duplicate-dropped', 'gap-then-out-of-order', 'snapshot-recovery', 'crossed-book-suppressed')
    if grid['base'] not in names:
        raise ValueError('gfm_base_case_unknown')
    return [case for case in spec['cases'] if case['id'] in cases_of(spec, set(names))]
