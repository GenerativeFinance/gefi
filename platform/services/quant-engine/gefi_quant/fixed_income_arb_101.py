"""GF-M60 with the spread and the convergence label taken from the exact supplied yields.

Version 1.0.0 subtracts two binary yields. After a move that is equal for both bonds it can call an unchanged spread
"widened", and it can miss a target that is met exactly. All prices, amounts and refusals are those of 1.0.0.
"""
from fractions import Fraction

from .fixed_income_arb import fixed_income_arb as measure

VERSION = 'fixed-income-arb-1.0.1'


def _spread(row):
    return (Fraction(row['longYield']) - Fraction(row['shortYield'])) * 10_000


def fixed_income_arb(c):
    result = {**measure(c), 'modelVersion': VERSION}
    if result['computationStatus'] == 'blocked':
        return result
    entry, target = _spread(c['entry']), Fraction(c['entry']['targetSpreadBps'])
    result['entrySpreadBps'] = float(entry)
    for path, supplied in zip(result['paths'], c['paths']):
        spreads = [_spread(mark) for mark in supplied['marks']]
        for row, spread in zip(path['marks'], spreads):
            row['spreadBps'] = float(spread)
        last = spreads[-1]
        path['convergence'] = 'converged' if last <= target else 'non_convergence_widened' if last > entry else 'non_convergence_partial'
    return result
