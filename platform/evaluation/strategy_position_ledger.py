"""Units and cash behind the GF-M51 and GF-M52 research equity curves. Refs #163, #164.

Both producers hold a target weight and charge costs on the change in that target. Holding a weight takes trades of its
own: a short's notional grows as it loses, a long and short book drifts apart, and a futures roll closes one contract
and opens another. This ledger holds units, trades them back to target at every bar, and keeps both figures: the
notional the producer's rule charges and the notional that changed hands. It imports nothing from `gefi_quant`.
"""
from fractions import Fraction as F


def ledger(steps, cost_rate, *, borrow_rate=F(0), size_after_cost, charge):
    """Run dated steps and return one row per interval.

    Each step gives the `prices` at which that bar trades, the `closing` prices at the next bar, the `target` weights,
    names whose holding ends at the close (`ends`), and `rolls` mapping a held name to its replacement and closing price.
    `size_after_cost` says whether positions are a share of equity before or after the cost. `charge` is
    `target_changes`, the producers' rule, or `all_trades`. Notional is measured on equity before the cost.
    """
    if charge not in ('target_changes', 'all_trades'):
        raise ValueError('charge')
    cash, units, previous, rows = F(1), {}, {}, []
    for step in steps:
        prices, target, closed = step['prices'], step['target'], None
        for old, (new, close) in step.get('rolls', {}).items():
            if old in units:
                value = units.pop(old) * close
                units[new], previous[new] = value / prices[new], previous.pop(old)
                closed = abs(value)
        equity = cash + sum(n * prices[name] for name, n in units.items())
        names = sorted(target.keys() | units.keys())
        changed = sum((abs(target.get(name, 0) - previous.get(name, 0)) for name in names), F(0)) * equity
        if closed is None:
            traded = sum((abs(target.get(name, 0) * equity - units.get(name, 0) * prices[name]) for name in names), F(0))
        else:  # the old contract is sold out in full and the new one bought from nothing
            traded = closed + sum((abs(weight) * equity for weight in target.values()), F(0))
        cost = cost_rate * (changed if charge == 'target_changes' else traded)
        base = equity - cost if size_after_cost else equity
        units = {name: weight * base / prices[name] for name, weight in target.items() if weight}
        fee = borrow_rate * sum((-n * prices[name] for name, n in units.items() if n < 0), F(0))
        cash = equity - cost - fee - sum((n * prices[name] for name, n in units.items()), F(0))
        previous = {name: weight for name, weight in target.items() if weight}
        closing = step['closing']
        end = cash + sum(n * closing[name] for name, n in units.items())
        if end <= 0:
            raise ValueError('equity_exhausted')
        rows.append({'openEquity': equity, 'targetTurnover': changed / equity, 'tradedTurnover': traded / equity,
                     'cost': cost, 'borrowFee': fee, 'closeEquity': end})
        for name in step.get('ends', ()):
            if name in units:
                cash += units.pop(name) * closing[name]
                previous.pop(name)
    return rows


def trend_steps(bars, exposures):
    """GF-M51 bars and the exposure held after each one. A roll sells at the outgoing contract's same-day close."""
    steps = []
    for t in range(len(bars) - 1):
        now, after = bars[t], bars[t + 1]
        rolling = t > 0 and now['rollFromClose'] is not None
        close = after['close'] if after['rollFromClose'] is None else after['rollFromClose']
        weight = F(exposures[t])
        steps.append({'prices': {now['contractId']: F(now['close'])}, 'closing': {now['contractId']: F(close)},
                      'target': {now['contractId']: weight} if weight else {},
                      'rolls': {bars[t - 1]['contractId']: (now['contractId'], F(now['rollFromClose']))} if rolling else {}})
    return steps


def reversion_steps(panel, rebalances):
    """GF-M52 panel and its reported weights. Between trade dates the last target stays in force, less any delisted name."""
    traded = {row['tradeDate']: {name: F(weight) for name, weight in row['weights'].items()} for row in rebalances}
    price, held, steps = {}, {}, []
    for now, after in zip(panel, panel[1:]):
        leaving, held = held, dict(traded.get(now['date'], held))
        found = {asset['id']: asset for asset in after['assets']}
        prices = {name: price.get(name, F(100)) for name in held.keys() | leaving.keys()}
        closing = {name: prices[name] * (1 + F(found[name]['returnSincePrior'])) for name in held}
        ends = [name for name in held if found[name]['status'] == 'delisted']
        steps.append({'prices': prices, 'closing': closing, 'target': dict(held), 'ends': ends})
        price.update(closing)
        held = {name: weight for name, weight in held.items() if name not in ends}
    return steps


def compare(steps, cost_rate, **terms):
    """The producer's rule beside the same positions with every trade charged."""
    rule = ledger(steps, cost_rate, charge='target_changes', **terms)
    full = ledger(steps, cost_rate, charge='all_trades', **terms)
    return {'rows': rule, 'netReturn': rule[-1]['closeEquity'] - 1, 'netReturnEveryTradeCharged': full[-1]['closeEquity'] - 1,
            'chargedTurnover': sum(row['targetTurnover'] for row in rule), 'tradedTurnover': sum(row['tradedTurnover'] for row in rule)}
