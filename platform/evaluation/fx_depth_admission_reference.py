"""Paper-only parent and nested FX depth admission for one funded notional."""
from fractions import Fraction

from gefi_quant.cash import NumericalError, integer
from gefi_quant.forecast_common import rows
from gefi_quant.fx_depth_ladder import _books, forward, fx_depth_ladder, segments
from gefi_quant.fx_triangular import fx_triangular
from gefi_quant.reference_common import decimal, fields, ratio

VERSION = 'fx-depth-admission-reference-1.0.0'


def _exact(value):
    return Fraction(int(value['exact']['numerator']), int(value['exact']['denominator']))


def _partial(path, books, start, fill_fractions):
    inventory = {}
    amount = start
    for source, target, fill in zip(path[:-1], path[1:], fill_fractions, strict=True):
        used = amount * fill
        residual = amount - used
        if residual:
            inventory[source] = residual
        _, ladder = segments(books[frozenset((source, target))], source)
        amount, _ = forward(ladder, used)
        if amount is None:
            raise ArithmeticError('partial fill exceeded a previously admitted depth path')
    base = path[0]
    unmarked = sorted(ccy for ccy in inventory if ccy != base)
    realized = amount + inventory.get(base, 0)
    return {'status': 'incomplete_unmarked' if unmarked else 'valued_in_start_currency',
            'amountUnit': 'unrounded_currency_units',
            'cashInStartCurrency': ratio(realized),
            'residualInventory': {key: ratio(value) for key, value in sorted(inventory.items())},
            'unmarkedCurrencies': unmarked,
            'portfolioPnlStartCurrency': None if unmarked else ratio(realized - start)}


def qualify_fx_replay(config):
    """Apply parent freshness and synchronization before accepting any nested result."""
    fields(config, 'depthInput fundedStartAmount minimumNetBps maxBookSkewMs partialFillFractions', 'fxReplay')
    request = config['depthInput']
    fields(request, 'startCurrency notionals asOfTimestampMs latencyMs maxQuoteAgeMs books requestedAssurance', 'depthInput')
    if request['requestedAssurance'] != 'none':
        raise NumericalError('FX_PAPER_REPLAY_SCOPE', 'depthInput.requestedAssurance')
    requested, = rows(request['notionals'], 'depthInput.notionals', 1, 1)
    size, funding = decimal(requested, 'depthInput.notionals.0'), decimal(config['fundedStartAmount'], 'fundedStartAmount')
    if size <= 0 or funding < 0:
        raise NumericalError('FX_FUNDING_DOMAIN', 'fundedStartAmount/notionals')
    min_bps = decimal(config['minimumNetBps'], 'minimumNetBps')
    if min_bps < 0:
        raise NumericalError('FX_NET_EDGE_FLOOR', 'minimumNetBps')
    max_skew = integer(config['maxBookSkewMs'], 0, 60_000, 'maxBookSkewMs')
    fills = [decimal(value, 'partialFillFractions') for value in
             rows(config['partialFillFractions'], 'partialFillFractions', 3, 3)]
    if any(not 0 <= fill <= 1 for fill in fills):
        raise NumericalError('FILL_FRACTIONS', 'partialFillFractions')
    report = {'version': VERSION, 'scope': 'synthetic_funded_fx_replay', 'startCurrency': request['startCurrency'],
              'requestedStartAmount': ratio(size), 'fundedStartAmount': ratio(funding)}
    if funding < size:
        return {**report, 'status': 'blocked', 'reason': 'FX_START_AMOUNT_UNFUNDED', 'cycles': []}
    validated = _books(request['books'])
    top_quotes = [{**{k: book[k] for k in ('id', 'base', 'quote', 'feeBps', 'timestampMs', 'sourceId')},
                   'bid': book['bids'][0]['price'], 'ask': book['asks'][0]['price'],
                   'bidSize': book['bids'][0]['size'], 'askSize': book['asks'][0]['size']}
                  for book in request['books']]
    keys = ('startCurrency', 'asOfTimestampMs', 'latencyMs', 'maxQuoteAgeMs', 'requestedAssurance')
    parent = fx_triangular({**{key: request[key] for key in keys}, 'startAmount': requested,
                            'minNetBps': config['minimumNetBps'], 'quotes': top_quotes,
                            'latencyScenariosMs': [], 'partialFillScenarios': []})
    decisions = {}
    for cycle in parent['cycles']:
        path = tuple(cycle['path'])
        times = [validated[frozenset((a, b))]['timestamp'] for a, b in zip(path, path[1:])]
        skew = max(times) - min(times)
        reason = None
        if cycle['status'] != 'opportunity':
            reason = 'PARENT_STALE_QUOTE' if cycle['staleQuoteIds'] else 'PARENT_NOT_ELIGIBLE'
        elif skew > max_skew:
            reason = 'BOOK_CLOCK_SKEW'
        decisions[path] = {'path': list(path), 'bookSkewMs': skew, 'staleQuoteIds': cycle['staleQuoteIds'],
                           'depthEvaluated': False, 'status': 'blocked', 'reason': reason}
    if any(result['reason'] is None for result in decisions.values()):
        for cycle in fx_depth_ladder(request)['cycles']:
            path = tuple(cycle['path'])
            decision = decisions[path]
            if decision['reason'] is not None:
                continue
            decision['depthEvaluated'] = True
            row, = cycle['notionals']
            if cycle['staleBookIds']:
                decision['reason'] = 'DEPTH_STALE_QUOTE'
            elif row['status'] != 'filled':
                decision['reason'] = 'SIZE_EXCEEDS_DISPLAYED_DEPTH'
            elif _exact(row['netBps']) <= min_bps:
                decision['reason'] = 'SIZE_SPECIFIC_EDGE_BELOW_FLOOR'
            else:
                decision.update(status='eligible_paper_quote', fullFillStartAmount=ratio(_exact(row['finalAmount'])),
                                netBps=ratio(_exact(row['netBps'])), partial=_partial(path, validated, size, fills))
    return {**report, 'status': 'evaluated_paper_only', 'cycles': list(decisions.values())}
