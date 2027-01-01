"""GF-M63 measures of version 1.3.0 (protocol gfm_protocols/v3.GF-M63.json).

Everything that version 2 of the experiment measured, now also at low volatilities, and a comparison with 1.2.0. The exact
sensitivities are those of the Black76 in the measures of v1.
"""
import copy
from itertools import product

from gefi_quant.calendar_spread_120 import calendar_spread as earlier_version
from gefi_quant.cash import NumericalError
from gfm_experiments import cases_of, metric
from gfm_measures import gf_m63 as first, v2_gf_m63 as second

GREEKS = ('deltaPerUnitRelativeForward', 'vegaPerVolPoint')


def earlier(data):
    try:
        return earlier_version(copy.deepcopy(data))
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def comparable(out):
    out = {name: value for name, value in out.items() if name != 'modelVersion'}
    if out.get('contractType') == 'option':
        out['sensitivities'] = {name: value for name, value in out['sensitivities'].items() if name not in (*GREEKS, 'method')}
    return out


def exact_greeks(data):
    legs = [(float(first.size(data[name])), *first.black76(data[name], first.years(data, data[name]))[1:]) for name in ('near', 'far')]
    return sum(size * delta for size, delta, _ in legs), sum(size * vega for size, _, vega in legs) / 100


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    counts = {'executions': 0, 'different': 0, 'options': 0}
    gaps = [0.0]

    def compare(data, out):
        counts['executions'] += 1
        before = earlier(data)
        counts['different'] += comparable(before) != comparable(out)
        if first.computed(out) and data['contractType'] == 'option':
            counts['options'] += 1
            gaps.extend(abs(before['sensitivities'][name] - exact) / max(1.0, abs(exact)) for name, exact in zip(GREEKS, exact_greeks(data)))

    def execute(data):
        out = run(data)
        compare(data, out)
        return out

    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    for name, out in observed.items():
        compare(inputs[name], out)
    low, points = grid['lowVolatilities'], []
    for volatility, strike, kind in product(low['volatility'], low['strike'], low['optionType']):
        data = copy.deepcopy(inputs[grid['optionBase']])
        for leg in ('near', 'far'):
            data[leg].update(volatility=volatility, strike=strike, optionType=kind)
        points.append(data)
    return [*second.measure(protocol, spec, execute, observed, points),
            metric('earlier-version-difference-count', counts['different'], 'executions', counts['executions']),
            metric('earlier-version-sensitivity-gap-max', max(gaps), 'ratio', counts['options'])]
