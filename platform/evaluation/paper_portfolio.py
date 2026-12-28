"""Value one paper ledger on several dates, then feed performance, risk and a rebalance check from it. Synthetic (#1545).

Each date uses only what was known then. Between two dates a group is credited with the holdings it started with; dealing
prices, fees and cash sit together in `cash_and_trading`. A result the dates cannot support is withheld with its reason.
"""
from fractions import Fraction

from gefi_quant.cash import NumericalError, day, round_even
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import fields, identity, ratio
from paper_attribution_reference import read_paper_performance
from paper_funded_replay import replay_funded_paper
from paper_ledger import read_ledger
from paper_risk_report import risk_report

VERSION, INDEX, CASH = 'paper-portfolio-1.0.0', 1_000_000_000, 'cash_and_trading'
LEDGER = 'reportingCurrency currencies assets openingDate eventsCompleteThrough openingHoldings openingCash events maxMarkAgeDays maxRateAgeDays'


class _Withheld(Exception):
    pass


def _exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def _whole(value):
    return round_even(value.numerator, value.denominator)


def _known(events, date):
    """The events published by a date, with later settlements still outstanding."""
    known = []
    for i, event in enumerate(events):
        if not isinstance(event, dict) or 'availableOn' not in event:
            raise NumericalError('UNSUPPORTED_EVENT', f'events.{i}')
        if day(event['availableOn'], f'events.{i}.availableOn') > date:
            continue
        receipt = event.get('settlement')
        late = isinstance(receipt, dict) and day(receipt.get('settledOn'), f'events.{i}.settlement.settledOn') > date
        known.append({**event, 'settlement': None} if late else event)
    return known


def _snapshot(ledger, valuation, date, events, statement=None, **change):
    through = min(day(ledger['eventsCompleteThrough'], 'eventsCompleteThrough'), date).isoformat()
    return read_ledger({**ledger, 'asOf': valuation['date'], 'eventsCompleteThrough': through, 'events': events,
                        'marks': valuation['marks'], 'rates': valuation['rates'], 'statement': statement, **change})


def _by_group(lines, groups):
    totals = dict.fromkeys(groups.values(), Fraction(0))
    for asset, value in lines.items():
        totals[groups[asset]] += value
    return {name: _whole(value) for name, value in totals.items()}


def _period(ledger, groups, before, after):
    """Opening and closing value by group for the holdings held at the start, and the outside flow on the closing date."""
    start, end, events = before['date'], after['date'], after['events']
    dated = [(day(event['effectiveOn'], 'effectiveOn'), event) for event in events]
    if any(start < date < end and event['kind'] in ('flow', 'trade') for date, event in dated):
        raise _Withheld('EVENT_ON_UNVALUED_DATE')
    if any(date <= start < day(event['availableOn'], 'availableOn') for date, event in dated):
        raise _Withheld('EVENT_LEARNED_LATE')
    rate = {name: _exact(value) for name, value in after['result']['reportingFactors'].items()}
    flow = Fraction(0)
    for date, event in dated:
        if date == end and event['kind'] == 'flow':
            if event['currency'] not in rate:
                raise _Withheld('FLOW_RATE_MISSING')
            flow += int(event['amountMinor']) * rate[event['currency']]
    flow = _whole(flow)
    # The same ledger without the closing date's dealing. Cash is left out: only its holdings and dividends are read.
    kept = [{**event, 'settlement': None} if 'settlement' in event else event for date, event in dated
            if event['kind'] in ('split', 'dividend') or (event['kind'] == 'trade' and date <= start)]
    kept_lines = {row['assetId']: row for row in _snapshot(ledger, after['valuation'], end, kept, openingCash=[])['holdings']}
    opened, closed = {}, {}
    for row in before['result']['holdings']:
        if not _exact(row['shares']):
            continue
        asset = row['assetId']
        later = kept_lines[asset]
        dividend = int(later['dividendsMinor']) - int(row['dividendsMinor'])
        if later['reportingValueMinor'] is None or (dividend and row['currency'] not in rate):
            raise _Withheld('OPENING_HOLDING_NOT_PRICED')
        opened[asset] = _exact(row['reportingValueMinor'])
        closed[asset] = _exact(later['reportingValueMinor']) + (dividend * rate[row['currency']] if dividend else 0)
    opened, closed = _by_group(opened, groups), _by_group(closed, groups)
    opening, closing = int(before['result']['navRoundedMinor']), int(after['result']['navRoundedMinor']) - flow
    if opening <= 0 or closing <= 0:
        raise _Withheld('NO_POSITIVE_VALUE')
    # Rounding of the groups falls here too, so each period adds up to the ledger's value.
    opened[CASH], closed[CASH] = opening - sum(opened.values()), closing - sum(closed.values())
    return {'start': start.isoformat(), 'end': end.isoformat(), 'snapshotId': after['valuation']['snapshotId'], 'flow': flow,
            'opening': opening, 'closing': closing, 'groups': {name: (opened[name], closed[name]) for name in opened if opened[name] or closed[name]}}


def _performance(config, home, states, periods, reason):
    if reason or not periods:
        return {'status': 'unavailable', 'reason': reason or 'ONE_DATE_ONLY'}
    wealth = Fraction(1)
    for period in periods:
        wealth *= Fraction(period['closing'], period['opening'])
    result = {'status': 'computed', 'timeWeightedReturn': ratio(wealth - 1), 'periods': len(periods)}
    if any(a <= 0 or b < 0 for period in periods for a, b in period['groups'].values()):
        return result | {'detail': None, 'detailReason': 'GROUP_NOT_ATTRIBUTABLE'}
    flows = [0] + [period['flow'] for period in periods]
    detail = read_paper_performance({**home, 'benchmark': config['benchmark'], 'portfolio': [
        {'start': period['start'], 'end': period['end'], 'snapshotId': period['snapshotId'], 'openingBoundaryFlowMinor': str(flow),
         'groups': [{'id': name, 'openingMinor': str(a), 'closingMinor': str(b)} for name, (a, b) in sorted(period['groups'].items())]}
        for period, flow in zip(periods, flows)]})
    if _exact(detail['portfolioTimeWeightedReturn']) != wealth - 1:
        raise ArithmeticError('performance did not reconcile to the ledger')
    return result | {'detail': detail, 'detailReason': None}


def _risk(config, home, last, history):
    result, valuation = last['result'], last['valuation']
    lines = [row for row in result['holdings'] if _exact(row['shares'])]
    if not lines:
        return {'status': 'unavailable', 'reason': 'NO_HOLDINGS'}
    if result['navMinor'] is None and all(row['reportingValueMinor'] is not None for row in lines):
        return {'status': 'unavailable', 'reason': 'CASH_NOT_VALUED'}
    marked = {row['assetId']: row['observedOn'] for row in valuation['marks']}
    rated = {row['currency']: row['observedOn'] for row in valuation['rates']}
    holdings = []
    for row in lines:
        value = None if row['reportingValueMinor'] is None else _whole(_exact(row['reportingValueMinor']))
        # A converted value is only as recent as the older of its price and its rate.
        seen = None if value is None else min(marked[row['assetId']], rated.get(row['currency'], marked[row['assetId']]))
        holdings.append({'id': row['assetId'], 'issuer': config['issuers'][row['assetId']], 'valueMinor': None if value is None else str(value), 'markDate': seen})
    cash = 0 if result['navMinor'] is None else int(result['navRoundedMinor']) - sum(int(row['valueMinor']) for row in holdings)
    if cash < 0:
        return {'status': 'unavailable', 'reason': 'NET_CASH_NEGATIVE'}
    return {'status': 'computed', 'reason': None, 'report': risk_report({
        'id': config['id'], **home, 'asOf': valuation['date'], 'cashMinor': str(cash), 'holdings': holdings, 'history': history,
        'confidencePpm': config['confidencePpm'], 'stress': config['stress'], 'mandate': config['mandate']})}


def _labels(value, assets, path):
    if not isinstance(value, dict) or set(value) != assets:
        raise NumericalError('EVERY_ASSET_REQUIRED', path)
    return {key: identity(name, f'{path}.{key}') for key, name in value.items()}


def read_portfolio(config):
    fields(config, 'id ledger valuations groups issuers benchmark confidencePpm stress mandate statement', 'paperPortfolio')
    ledger = config['ledger']
    fields(ledger, LEDGER, 'ledger')
    events, valued, states = rows(ledger['events'], 'ledger.events', 2000), rows(config['valuations'], 'valuations', 366, 2), []
    for i, valuation in enumerate(valued):
        fields(valuation, 'date snapshotId marks rates', f'valuations.{i}')
        date = day(valuation['date'], f'valuations.{i}.date')
        identity(valuation['snapshotId'], f'valuations.{i}.snapshotId')
        if states and date <= states[-1]['date']:
            raise NumericalError('DATE_ORDER', f'valuations.{i}.date')
        known = _known(events, date)
        states.append({'date': date, 'valuation': valuation, 'events': known,
                       'result': _snapshot(ledger, valuation, date, known, config['statement'] if i == len(valued) - 1 else None)})
    assets = {row['assetId'] for row in ledger['assets']}
    groups, issuers = _labels(config['groups'], assets, 'groups'), _labels(config['issuers'], assets, 'issuers')
    if CASH in groups.values():
        raise NumericalError('RESERVED_GROUP', 'groups')
    last = states[-1]
    if 'holdings' not in last['result']:
        return {'version': VERSION, 'id': config['id'], 'status': 'unavailable', 'reason': last['result']['reasons'][0]['reason'], 'ledger': last['result']}
    home = {'currency': ledger['reportingCurrency'],
            'minorDigits': next(row['minorDigits'] for row in ledger['currencies'] if row['currency'] == ledger['reportingCurrency'])}
    periods, reason, index, before = [], None, Fraction(INDEX), None
    history = []
    for state in states:
        usable = state['result']['navMinor'] is not None
        if usable and before is not None and reason is None:
            try:
                periods.append(_period(ledger, groups, before, state))
                index *= Fraction(periods[-1]['closing'], periods[-1]['opening'])
            except _Withheld as stop:
                reason = str(stop)
        # Once a period cannot be measured, later values cannot be compared with earlier ones.
        shown = usable and reason is None
        history.append({'date': state['valuation']['date'], 'valueMinor': str(_whole(index)) if shown else None})
        if usable:
            before = state
    if any(states[i]['result']['navMinor'] is None for i in (0, -1)):
        reason = 'FIRST_OR_LAST_DATE_NOT_VALUED'
    return {'version': VERSION, 'id': config['id'], 'status': 'read', 'scope': 'paper_portfolio_no_orders', **home, 'ledger': last['result'],
            'valuations': [{'date': state['valuation']['date'], 'snapshotId': state['valuation']['snapshotId'], 'navMinor': state['result']['navRoundedMinor'],
                            'reasons': state['result']['reasons']} for state in states],
            'performance': _performance(config, home, states, periods, reason),
            'risk': _risk({**config, 'issuers': issuers}, home, last, history)}


def check_rebalance(ledger_result, proposal, review):
    """The paper rebalance, accepted only if this ledger could be valued, the custodian does not disagree, and the proposal starts from its holdings and spendable cash."""
    result = replay_funded_paper(proposal, review)
    if result['status'] != 'funded_paper_readback':
        return result

    def blocked(reason, differences):
        return {key: result[key] for key in ('scope', 'proposalId', 'proposalSha256', 'currency', 'minorDigits', 'liveOrderCount', 'routing')} | {
            'status': 'blocked', 'reason': reason, 'differences': differences, 'ledgerAsOf': ledger_result['asOf']}

    # Without every price and rate, the exposure being changed and its limits are unknown.
    if ledger_result['status'] != 'valued_paper':
        return blocked('LEDGER_NOT_VALUED', ledger_result['reasons'])
    # A book the custodian disputes may not hold what the proposal would trade (owner decision, 24 December 2026).
    if ledger_result['reconciliation']['status'] == 'differences':
        return blocked('CUSTODIAN_STATEMENT_DIFFERS', ledger_result['reconciliation']['differences'])
    cash = {row['currency']: row for row in ledger_result['cash']}
    held = {row['assetId']: row for row in ledger_result['holdings']}
    row, found = cash.get(proposal['currency']), []
    if row is None or row['minorDigits'] != proposal['minorDigits'] or row['availableMinor'] != proposal['openingSettledCashMinor']:
        found.append({'item': proposal['currency'], 'reason': 'AVAILABLE_CASH_DIFFERS'})
    for order in proposal['orders']:
        line = held.get(order['assetId'])
        if line is None or line['currency'] != proposal['currency']:
            found.append({'item': order['assetId'], 'reason': 'ASSET_NOT_IN_LEDGER_CURRENCY'})
        elif _exact(line['shares']) != order['bookReplay']['position']['openingShares']:
            found.append({'item': order['assetId'], 'reason': 'OPENING_SHARES_DIFFER'})
    if found:
        return blocked('PROPOSAL_DOES_NOT_MATCH_LEDGER', found)
    return result | {'ledgerAsOf': ledger_result['asOf'], 'custodianStatement': ledger_result['reconciliation']['status']}
