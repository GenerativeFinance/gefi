"""GF-M52 cross-sectional reversal research 1.2.0: 1.1.0, and a short needs an asset that can be borrowed on the date of the trade.

1.0.0 and 1.1.0 read `borrowable` on the formation date only. The trade comes later, and the daily return to target trades
again, so they opened and enlarged shorts in assets that could not be borrowed on that date. Here, on such a date, a short
that exists is kept as it is, and no new one is opened: what is held long is sold, and the rest stays in cash.

Both also ran the accounting of 1.0.0 underneath, with its impossible trades. A name that was never bought or sold could
therefore stop a request because it had no return. Portfolios are formed here without that accounting.

Equity is kept to 30 decimal places, so two candidates with equal training returns can differ by a last digit. The first
candidate within TIE of the best is selected. Formation, weights, costs and the half-life are those of 1.1.0.
"""
from fractions import Fraction

from . import cross_sectional_reversion as base
from .cash import NumericalError
from .cross_sectional_reversion_110 import _half_life
from .directional_common import dec
from .position_accounting import between, run
from .reference_common import blocked, fields, identity, integer, metadata

VERSION = 'cross-sectional-reversion-1.2.0'
TIE = Fraction(1, 10 ** 12)


def _formations(c, when, rows, lookback, hold):
    """The portfolios of 1.0.0: `shown` as it is reported, with the exact target, the trade date and the rank correlation."""
    lag = integer(c['signalToTradeLagDates'], 1, 20, 'signalToTradeLagDates')
    smallest = integer(c['minimumGroupSize'], 2, 500, 'minimumGroupSize')
    formed = []
    for t in range(lookback, len(rows) - 1 - lag, hold):
        trade, today = t + lag, rows[t]
        deviation = base._form(rows, t, lookback, smallest)
        target, flags = base._weights(rows, t, deviation)
        correlation = base._spearman({a: -d for a, d in deviation.items()}, _realised(rows[trade + 1:trade + hold + 1], deviation))
        groups, factors = {}, {}
        for a, w in target.items():
            groups[today[a]['group']] = groups.get(today[a]['group'], 0) + w
            for name, load in today[a]['loads'].items():
                factors[name] = factors.get(name, 0) + w * load
        formed.append({'trade': trade, 'target': target, 'correlation': correlation, 'shown': {
            'formationDate': when[t], 'tradeDate': when[trade], 'eligibleAssets': len(deviation),
            'weights': {a: dec(w) for a, w in sorted(target.items())},
            'groupRelativeDeviations': {a: dec(d) for a, d in sorted(deviation.items())},
            'ranks': {a: str(rank) for a, rank in sorted(base._ranks(deviation).items())},
            'grossExposure': dec(sum((abs(w) for w in target.values()), Fraction(0))), 'netExposure': dec(sum(target.values(), Fraction(0))),
            'groupNetExposure': {g: dec(v) for g, v in sorted(groups.items())}, 'factorExposure': {name: dec(v) for name, v in sorted(factors.items())},
            'factorLoadingsMissing': sorted(name for name in factors if any(name not in today[a]['loads'] for a in target)),
            'shortAvailability': {'shortCandidates': sum(d > 0 for d in deviation.values()), 'shortsHeld': sum(w < 0 for w in target.values())},
            'rankIc': None if correlation is None else round(correlation, 12), 'flags': flags}})
    return formed


def _realised(days, names):
    """Compounded return of each name over the days, up to a delisting. A name with a missing return has none."""
    result = {}
    for a in names:
        value = Fraction(1)
        for day in days:
            if a not in day or day[a]['r'] is None:
                break
            value *= 1 + day[a]['r']
            if day[a]['status'] == 'delisted':
                result[a] = value - 1
                break
        else:
            result[a] = value - 1
    return result


def _simulate(c, when, rows, lookback, hold):
    cost = Fraction(integer(c['costBpsPerUnitTurnover'], 0, 10_000, 'costBpsPerUnitTurnover'), 10_000)
    fee = Fraction(integer(c['borrowFeeBpsPerDate'], 0, 10_000, 'borrowFeeBpsPerDate'), 10_000)
    formed = _formations(c, when, rows, lookback, hold)
    targets = {f['trade']: f['target'] for f in formed}
    wanted, owned, steps, changed = {}, {}, [], Fraction(0)  # owned: the last weight that was traded, whose sign is that of the amount held
    for t in range(len(rows) - 1):
        if t in targets:
            changed += sum(abs(targets[t].get(a, 0) - wanted.get(a, 0)) for a in targets[t].keys() | wanted.keys())
            wanted = targets[t]
        today = rows[t]
        closed = {a for a in owned.keys() | wanted.keys() if a not in today or today[a]['status'] != 'active'}
        scarce = {a for a, w in wanted.items() if w < 0 and a not in closed and not today[a]['borrowable']}
        fixed = closed | {a for a in scarce if owned.get(a, 0) < 0}
        target = {a: w for a, w in wanted.items() if a not in scarce or a in fixed}
        owned = {**{a: w for a, w in owned.items() if a in fixed}, **{a: w for a, w in target.items() if a not in fixed}}
        after = {a: rows[t + 1].get(a) for a in sorted(owned)}
        for a, row in after.items():
            if row is None or row['r'] is None:
                raise NumericalError('HELD_RETURN_MISSING', f'{a}@{when[t + 1]}')
        ended = [a for a, row in after.items() if row['status'] == 'delisted']
        steps.append({'date': when[t + 1], 'target': target, 'returns': {a: row['r'] for a, row in after.items()}, 'end': ended,
                      'blocked': sorted(fixed), 'closed': sorted(closed), 'scarce': sorted(scarce)})
        owned = {a: w for a, w in owned.items() if a not in ended}
        wanted = {a: w for a, w in wanted.items() if a not in ended}
    return formed, steps, run(steps, cost, fee, size_after_cost=True), changed


def cross_sectional_reversion(c):
    fields(c, base.FIELDS, 'crossSectionalReversion')
    meta = metadata(c, base.MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['neutralisation'] != 'group_demeaned_dollar_neutral_per_group':
        raise NumericalError('NEUTRALISATION_POLICY', 'neutralisation')
    when, rows = base._panel(c)
    formed, steps, acc, changed = _simulate(c, when, rows, *(integer(c[key], 1, 260, key) for key in ('lookbackDates', 'holdingDates')))
    dated = [{'date': row['date'], 'grossReturn': dec(row['gross']), 'borrowFee': dec(row['fee']), 'tradeCost': dec(row['cost']),
              'turnover': dec(row['trade']), 'netReturn': dec(row['net']), 'netExposure': dec(row['exposure']), 'researchEquity': dec(row['equity']),
              'delisted': step['end'], 'notTraded': step['closed'], 'notBorrowable': step['scarce']} for step, row in zip(steps, acc['rows'])]
    seen = [f['correlation'] for f in formed if f['correlation'] is not None]
    return {**meta, 'computationStatus': 'computed', 'output': 'research_simulation_no_orders', 'signalTiming': 'formation_close_then_lagged_trade',
            'rankConvention': '1_is_most_negative_group_relative_deviation_average_ties', 'rebalances': [f['shown'] for f in formed], 'costRule': 'every_trade_including_daily_return_to_target', 'shortRule': 'borrowable_on_formation_date_and_on_every_date_that_opens_or_enlarges',
            'dated': dated,
            'strategy': {'meanRankIc': round(sum(seen) / len(seen), 12) if seen else None, 'rankIcObservations': len(seen), 'netReturn': dec(acc['netReturn']), 'maxDrawdown': dec(acc['maxDrawdown']),
                         'turnover': dec(acc['turnover']), 'targetChangeTurnover': dec(changed)},
            'halfLife': _half_life(c, when, rows), 'walkForward': _walk_forward(c, when, rows),
            'limitations': ['Research simulation on supplied returns; no orders, no future-return claim.',
                            'Factor exposure covers only caller-supplied loadings; omitted factors are unmeasured.',
                            'Half-life is a flagged diagnostic, not a stationarity proof.']}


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
        best = next(i for i, value in enumerate(scores) if value >= max(scores) - TIE)
        value, _ = between(score(wf['candidates'][best], test)['rows'], when[train + 1], when[test])
        folds.append({'id': fid, 'selected': wf['candidates'][best], 'trainNetReturn': dec(scores[best]), 'testNetReturn': dec(value),
                      'trainEnd': when[train], 'testEnd': when[test]})
    return {'status': 'computed', 'selection': 'train_net_return_then_candidate_order', 'selectionTolerance': dec(TIE), 'folds': folds}
