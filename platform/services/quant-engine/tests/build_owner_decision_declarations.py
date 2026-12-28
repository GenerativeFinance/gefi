"""Declarations for four versions that carry out owner decisions of 24 December 2026.

trend-following-1.1.0 (#163), cross-sectional-reversion-1.1.0 (#164), macro-signal-1.1.0 (#167) and
fx-triangular-cycle-1.1.0 (#174). Each is a separate module beside an unchanged parent, so its declaration is the
parent's with the producer pin, version, changed rules and new fields replaced. No registered result is claimed.

Run from anywhere: python3 platform/services/quant-engine/tests/build_owner_decision_declarations.py
"""
from copy import deepcopy
import json

from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, historical, load, producer, replaced, revised
from gefi_quant import cross_sectional_reversion_110, fx_triangular_110, macro_signal_110, trend_following_110

DEC = {'type': 'string', 'pattern': r'^-?[0-9]+\.[0-9]{12}$'}
ACCOUNTABILITY = {
    'owner': 'Unassigned, pending #1255',
    'prohibitedUses': ['Investment advice, order placement, live trading or a claim of future returns.'],
    'dataRequirement': 'none',
}


def computed(schema):
    """The branch of an output schema that describes a computed result."""
    return max(schema['oneOf'], key=lambda branch: len(branch['properties']))


def add(schema, name, value):
    schema['properties'][name] = value
    schema['required'] = [*schema['required'], name]


def successor(parent, module, entry, tests, scope, changes, example_change=lambda c: None):
    version = module.VERSION
    d = replaced(load(f'{parent}.json'), parent, version)
    d['producer'] = producer(module.__name__.rsplit('.', 1)[-1], version, entry)
    d['evidence'] = {'historical': historical(parent), 'revised': revised(tests, scope), 'productAvailability': 'planned'}
    d.update(deepcopy(ACCOUNTABILITY))
    d['runtimeValidation'] = [t.replace('The unchanged producer', 'The producer') for t in d['runtimeValidation']]
    changes(d)
    d['limitations'] = [scope, *d['limitations'], NOT_ACTIVATED]
    request = deepcopy(load(f'{parent}-example.json')['input'])
    example_change(request)
    return d, {'scope': f'Observed {version} output on the authored synthetic {parent} example input. Not an independent oracle.',
               'input': request, 'output': getattr(module, entry)(deepcopy(request))}


def drop(d, start):
    kept = [t for t in d['limitations'] if not t.startswith(start)]
    if len(kept) != len(d['limitations']) - 1:
        raise ValueError(f'one limitation starts with {start!r}')
    d['limitations'] = kept


def trend():
    def changes(d):
        out = computed(d['outputSchema'])
        add(out, 'costRule', {'const': 'every_trade_including_drift_and_both_sides_of_a_roll'})
        out['properties']['limitations'] = {'type': 'array', 'items': {'type': 'string', 'minLength': 1}, 'minItems': 1, 'maxItems': 10}
        for summary in (out['properties']['strategy'], out['properties']['baseline'], out['properties']['sensitivity']['properties']['rows']['items']):
            add(summary, 'targetChangeTurnover', deepcopy(DEC))
        d['units']['costs'] = ('costBpsPerUnitTurnover is an integer basis-point charge on the amount traded as a share of equity before the trade: '
                               'changes of target, trades that undo drift, and both the sale and the purchase at a contract roll.')
        d['rounding']['exact'] = 'Amounts held and equity are carried as fractions rounded half to even to 30 decimal places at each bar.'
        drop(d, 'trend_cost_sensitivity')
        d['limitations'].append('trend_cost_sensitivity still uses the 1.0.0 cost rule and is not covered here.')
    return successor('trend-following-1.0.0', trend_following_110, 'trend_following', ['test_position_accounting.py'],
                     'Signals, timing and inputs are those of trend-following-1.0.0. Cost now applies to every trade, so net returns with a cost '
                     'are not comparable with 1.0.0. turnover counts every trade and targetChangeTurnover is the 1.0.0 measure.', changes)


def reversion():
    def changes(d):
        out = computed(d['outputSchema'])
        add(out, 'costRule', {'const': 'every_trade_including_daily_return_to_target'})
        add(out['properties']['strategy'], 'targetChangeTurnover', deepcopy(DEC))
        row = out['properties']['dated']['items']
        add(row, 'notTraded', deepcopy(row['properties']['delisted']))
        for branch in out['properties']['halfLife']['oneOf']:
            if 'method' in branch['properties']:
                add(branch, 'excludedAfterTotalLoss', deepcopy(row['properties']['delisted']))
        d['units']['costs'] = ('costBpsPerUnitTurnover is charged on every date on the amount traded to return to target weights, as a share of equity '
                               'before the trade; weights apply to what is left after paying. borrowFeeBpsPerDate is charged per date on the short amount held. '
                               'grossReturn and borrowFee are shares of the equity the weights apply to.')
        d['rounding']['exact'] = ('Weights, deviations and ranks are exact fractions. Amounts held and equity are carried as fractions rounded half to '
                                  'even to 30 decimal places at each date.')
        drop(d, 'reversion_cost_sensitivity')
        d['limitations'].append('A name that is not active on a date is not traded on it. What is held stays and the rest of the book still trades, so the '
                                'portfolio can be away from its target weights and not neutral until the name is active again. notTraded lists these names.')
        d['limitations'].append('An asset is left out of the half-life fit from the date of a total loss (a return of -1), and excludedAfterTotalLoss names it.')
        d['limitations'].append('reversion_cost_sensitivity still uses the 1.0.0 cost rule and is not covered here.')
    return successor('cross-sectional-reversion-1.0.0', cross_sectional_reversion_110, 'cross_sectional_reversion', ['test_position_accounting.py'],
                     'Formation, weights and timing are those of cross-sectional-reversion-1.0.0. Cost now also applies to the daily trades that undo '
                     'drift, so net returns with a cost are not comparable with 1.0.0. targetChangeTurnover is the 1.0.0 measure.', changes)


def macro():
    def changes(d):
        period = {'type': 'string', 'pattern': '^[1-9][0-9]{3}-(0[1-9]|1[0-2]|Q[1-4])$'}
        for name in ('releases', 'consensus'):
            d['inputSchema']['properties'][name]['items']['properties']['period'] = deepcopy(period)
        d['horizon']['vintages'] += ' A release published before the first day of its period (YYYY-MM or YYYY-Qn) is refused.'
        d['rounding'] = {'exact': 'Surprises, scores, positions, attribution and event returns are exact fractions, reported as binary64.',
                         'ranks': 'informationCoefficient ranks exact positions and returns with average ranks for ties.',
                         'summaries': 'Totals, means, standard errors and drawdown are binary64 over the reported event values.',
                         'display': d['rounding']['display']}
        drop(d, 'The retained GF-M55')
        d['limitations'].append('The retained GF-M55 replay attempt 1 is a failed result of macro-signal-1.0.0 and stays failed. This version matches every '
                                'reference in that replay in a development test, after the failure was seen, so it is not an independent result.')
    return successor('macro-signal-1.0.0', macro_signal_110, 'macro_signal', ['test_macro_signal_110.py'],
                     'macro-signal-1.1.0 uses exact arithmetic, so equal positions always share a rank, and refuses a release dated before its period. '
                     'Other figures can differ from 1.0.0 in the last binary64 digits.', changes)


def triangular():
    def changes(d):
        quote = d['inputSchema']['properties']['quotes']['items']
        add(quote, 'roundedToDecimals', {'oneOf': [{'type': 'null'}, {'type': 'integer', 'minimum': 0, 'maximum': 12}]})
        out = computed(d['outputSchema'])
        cycle = out['properties']['cycles']['items']
        status = cycle['properties']['status']
        status['enum'] = [*status['enum'], 'rejected_within_rounding']
        add(cycle, 'leastFavourableNetBps', deepcopy(cycle['properties']['netBps']))
        add(out, 'roundingRejectionCount', deepcopy(out['properties']['staleRejectionCount']))
        out['properties']['input'] = {k: deepcopy(v) for k, v in d['inputSchema'].items() if k != '$schema'}
        out['properties']['limitations'] = {'type': 'array', 'items': {'type': 'string', 'minLength': 1}, 'minItems': 1, 'maxItems': 10}
        d['units']['threshold'] = ('Strict netBps > minNetBps after fees, both as displayed and at the least favourable unrounded prices, with positive displayed size '
                                   'and fresh quotes. Negative thresholds are permitted research inputs, not a profitability promise.')
        d['units']['precision'] = 'roundedToDecimals is the number of decimals bid and ask were rounded to; null means the displayed price is the price that trades.'

    def precise(c):
        for quote in c['quotes']:
            quote['roundedToDecimals'] = 4
    return successor('fx-triangular-cycle-1.0.0', fx_triangular_110, 'fx_triangular', ['test_fx_triangular_110.py'],
                     'fx-triangular-cycle-1.1.0 refuses an edge that rounding of the quotes could explain. The caller declares the precision; '
                     'a price finer than declared is refused. Everything else is 1.0.0.', changes, precise)


def build():
    return [trend(), reversion(), macro(), triangular()]


if __name__ == '__main__':
    for declaration, example in build():
        version = declaration['producer']['version']
        for name, value in ((f'{version}.json', declaration), (f'{version}-example.json', example)):
            (DECLARATIONS / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')
