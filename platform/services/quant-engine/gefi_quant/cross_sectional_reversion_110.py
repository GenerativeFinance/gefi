"""GF-M52 cross-sectional reversal research 1.1.0: 1.0.0 formation and weights, with a cost on every trade that holds them.

The portfolio is brought back to its target weights on every date, as 1.0.0 assumes. 1.0.0 charges only the change in
target at a rebalance; this version also charges the daily trades that undo drift. A name that is not `active` on a date
is not traded on it: what is held stays, nothing new is opened, and it goes to its target on the next active date.
After a total loss an asset is left out of the half-life fit, where 1.0.0 fails on the logarithm of zero.
Formation, timing and inputs are those of 1.0.0.
"""
from fractions import Fraction

from . import cross_sectional_reversion as base
from .cash import NumericalError
from .directional_common import dec
from .position_accounting import between, run
from .reference_common import blocked, fields, identity, integer, metadata

VERSION = 'cross-sectional-reversion-1.1.0'


def _simulate(c, when, rows, lookback, hold):
    cost = Fraction(integer(c['costBpsPerUnitTurnover'], 0, 10_000, 'costBpsPerUnitTurnover'), 10_000)
    borrow = Fraction(integer(c['borrowFeeBpsPerDate'], 0, 10_000, 'borrowFeeBpsPerDate'), 10_000)
    formed = base._simulate({**c, 'costBpsPerUnitTurnover': 0, 'borrowFeeBpsPerDate': 0}, when, rows, lookback, hold)
    targets = {r['tradeIndex']: r['target'] for r in formed['rebalances']}
    held, owned, steps, changed = {}, set(), [], Fraction(0)
    for t in range(len(rows) - 1):
        if t in targets:
            changed += sum(abs(targets[t].get(a, 0) - held.get(a, 0)) for a in targets[t].keys() | held.keys())
            held = targets[t]
        blocked = sorted(a for a in owned | held.keys() if a not in rows[t] or rows[t][a]['status'] != 'active')
        # A blocked name keeps what is already owned, even after it has left the target.
        owned = {a for a in owned if a in blocked} | {a for a in held if a not in blocked}
        after = {}
        for a in sorted(owned):
            after[a] = rows[t + 1].get(a)
            if after[a] is None or after[a]['r'] is None:
                raise NumericalError('HELD_RETURN_MISSING', f'{a}@{when[t + 1]}')
        ended = [a for a in after if after[a]['status'] == 'delisted']
        steps.append({'date': when[t + 1], 'target': held, 'returns': {a: row['r'] for a, row in after.items()}, 'end': ended, 'blocked': blocked})
        owned -= set(ended)
        held = {a: w for a, w in held.items() if a not in ended}
    return formed, steps, run(steps, cost, borrow, size_after_cost=True), changed


def _half_life(c, when, rows):
    """The 1.0.0 diagnostic without any asset from the date of its total loss, because a price of zero has no logarithm."""
    lost, kept = set(), []
    for row in rows:
        lost |= {a for a, rec in row.items() if rec['r'] == -1}
        kept.append({a: {**rec, 'r': None} if a in lost else rec for a, rec in row.items()})
    result = base._half_life(c, when, kept)
    return result if c['halfLife'] is None else {**result, 'excludedAfterTotalLoss': sorted(lost)}


def cross_sectional_reversion(c):
    fields(c, base.FIELDS, 'crossSectionalReversion')
    meta = metadata(c, base.MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    # Formation, ranks and exposures do not depend on cost, so they are read from 1.0.0.
    formed = base.cross_sectional_reversion({**c, 'costBpsPerUnitTurnover': 0, 'borrowFeeBpsPerDate': 0, 'halfLife': None, 'walkForward': None})
    when, rows = base._panel(c)
    _, steps, acc, changed = _simulate(c, when, rows, c['lookbackDates'], c['holdingDates'])
    dated = [{'date': row['date'], 'grossReturn': dec(row['gross']), 'borrowFee': dec(row['fee']), 'tradeCost': dec(row['cost']),
              'turnover': dec(row['trade']), 'netReturn': dec(row['net']),
              'netExposure': dec(row['exposure']), 'researchEquity': dec(row['equity']), 'delisted': step['end'], 'notTraded': step['blocked']} for step, row in zip(steps, acc['rows'])]
    return {**formed, **meta, 'costRule': 'every_trade_including_daily_return_to_target', 'dated': dated,
            'strategy': {**formed['strategy'], 'netReturn': dec(acc['netReturn']), 'maxDrawdown': dec(acc['maxDrawdown']),
                         'turnover': dec(acc['turnover']), 'targetChangeTurnover': dec(changed)},
            'halfLife': _half_life(c, when, rows), 'walkForward': _walk_forward(c, when, rows)}


def _walk_forward(c, when, rows):
    wf = c['walkForward']
    if wf is None:
        return {'status': 'not_requested'}
    fields(wf, 'candidates folds', 'walkForward')
    for key, code in (('candidates', 'CANDIDATE_LIMIT'), ('folds', 'FOLD_LIMIT')):
        if not isinstance(wf[key], list) or not 1 <= len(wf[key]) <= 12:
            raise NumericalError(code, key)
    for p in wf['candidates']:
        fields(p, 'lookbackDates holdingDates', 'candidate')
        for key in p:
            integer(p[key], 1, 260, key)
    folds = []
    for fold in wf['folds']:
        fields(fold, 'id trainEndIndex testEndIndex', 'fold')
        fid = identity(fold['id'], 'fold.id')
        train = integer(fold['trainEndIndex'], 2, len(rows) - 2, 'trainEndIndex')
        test = integer(fold['testEndIndex'], train + 1, len(rows) - 1, 'testEndIndex')

        def score(p, last):
            # The panel is cut at `last`, so nothing later is visible.
            return _simulate(c, when[:last + 1], rows[:last + 1], p['lookbackDates'], p['holdingDates'])[2]
        scores = [score(p, train)['netReturn'] for p in wf['candidates']]
        best = max(range(len(scores)), key=lambda i: (scores[i], -i))
        value, _ = between(score(wf['candidates'][best], test)['rows'], when[train + 1], when[test])
        folds.append({'id': fid, 'selected': wf['candidates'][best], 'trainNetReturn': dec(scores[best]), 'testNetReturn': dec(value),
                      'trainEnd': when[train], 'testEnd': when[test]})
    return {'status': 'computed', 'selection': 'train_net_return_then_candidate_order', 'folds': folds}
