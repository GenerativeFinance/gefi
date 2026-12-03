"""GF-M07 exact dated free/restricted cash; stop before an unfunded obligation."""
from copy import deepcopy
from datetime import timedelta
from fractions import Fraction as F
from .reference_common import fields, identity, decimal, nonnegative, posted, ratio, metadata, blocked, day, integer, checked, format_money, NumericalError


def liquidity_stress(c):
    fields(c, 'currency minorDigits asOfDate horizonEndExclusive openingCashMinor openingRestrictedMinor flows collateral scenario settlementOrder requestedAssurance', 'liquidity')
    meta = metadata(c, 'GF-M07', 'liquidity-stress-1.0.0')
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    start, end = day(c['asOfDate'], 'asOfDate'), day(c['horizonEndExclusive'], 'horizonEndExclusive')
    if not 1 <= (end - start).days <= 3660:
        raise NumericalError('HORIZON_RANGE', 'horizonEndExclusive')
    if c['settlementOrder'] not in ('inflows_before_outflows', 'outflows_before_inflows'):
        raise NumericalError('SETTLEMENT_POLICY', 'settlementOrder')
    s = c['scenario']
    fields(s, 'id ownerId sourceId effectiveDate inflowMultiplier outflowMultiplier inflowDelayDays collateralHaircut', 'scenario')
    for field in ['id', 'ownerId', 'sourceId']:
        identity(s[field], 'scenario.' + field)
    if day(s['effectiveDate'], 'scenario.effectiveDate') > start:
        raise NumericalError('FUTURE_POLICY', 'scenario.effectiveDate')
    inflow_factor, outflow_factor, haircut = [decimal(s[k], k) for k in ['inflowMultiplier', 'outflowMultiplier', 'collateralHaircut']]
    if not 0 <= inflow_factor <= 1 or not 1 <= outflow_factor <= 10 or not 0 <= haircut <= 1:
        raise NumericalError('STRESS_COEFFICIENT', 'scenario')
    delay = integer(s['inflowDelayDays'], 0, 3660, 'inflowDelayDays')
    free = nonnegative(c['openingCashMinor'], 'openingCashMinor')
    restricted = nonnegative(c['openingRestrictedMinor'], 'openingRestrictedMinor')
    if not isinstance(c['flows'], list) or len(c['flows']) > 1000 or not isinstance(c['collateral'], list) or len(c['collateral']) > 100:
        raise NumericalError('EVENT_LIMIT', 'flows/collateral')
    ids, funding_sources, asset_rows, events = set(), set(), [], []

    def unique(value):
        identity(value)
        if value in ids:
            raise NumericalError('DUPLICATE_EVENT_OR_COLLATERAL', value)
        ids.add(value)

    def delayed(when):
        try:
            return when + timedelta(days=delay)
        except OverflowError as error:
            raise NumericalError('DATE_RANGE', 'inflowDelayDays') from error

    for asset in c['collateral']:
        fields(asset, 'id currency faceMinor pledged maturityDate monetizationDate fundingSourceId', 'collateral')
        unique(asset['id'])
        source = identity(asset['fundingSourceId'], 'fundingSourceId')
        if source in funding_sources:
            raise NumericalError('DUPLICATE_COLLATERAL_CAPACITY', 'fundingSourceId')
        funding_sources.add(source)
        face = nonnegative(asset['faceMinor'], 'faceMinor')
        if asset['currency'] != c['currency'] or type(asset['pledged']) is not bool:
            raise NumericalError('COLLATERAL_CONTEXT', 'currency/pledged')
        maturity = day(asset['maturityDate'], 'maturityDate')
        when = None if asset['monetizationDate'] is None else day(asset['monetizationDate'], 'monetizationDate')
        if when is not None and (when < maturity or when < start):
            raise NumericalError('COLLATERAL_MATURITY_POLICY', 'monetizationDate')
        # Proceeds round down; the collateral cannot fund another event afterwards.
        raw = face * (1 - haircut) * inflow_factor
        proceeds = checked(raw.numerator // raw.denominator)
        state = 'no_monetization_instruction' if when is None else 'pledged_capacity_unavailable' if asset['pledged'] else 'scheduled'
        available_date = delayed(when) if when is not None else None
        if state == 'scheduled' and available_date >= end:
            state = 'after_horizon'
        asset_rows.append({'id': asset['id'], 'faceMinor': str(face), 'fundingSourceId': source,
                           'proceedsMinor': str(proceeds), 'maturityDate': asset['maturityDate'],
                           'cashDate': available_date.isoformat() if available_date is not None else None, 'state': state})
        if state == 'scheduled':
            events.append({'date': available_date, 'id': asset['id'], 'kind': 'inflow', 'account': 'free',
                           'amount': proceeds, 'sourceId': source, 'sourceKind': 'collateral'})
    for flow in c['flows']:
        fields(flow, 'id currency settlementDate kind account amountMinor sourceId collateralId', 'flows')
        unique(flow['id'])
        identity(flow['sourceId'], 'sourceId')
        if flow['collateralId'] is not None or (flow['kind'] == 'inflow' and flow['sourceId'] in funding_sources):
            raise NumericalError('DUPLICATE_COLLATERAL_CAPACITY', 'flows')
        if flow['currency'] != c['currency'] or flow['kind'] not in ('inflow', 'outflow', 'release_restricted') or flow['account'] not in ('free', 'restricted'):
            raise NumericalError('FLOW_CONTEXT', 'flows')
        if flow['kind'] == 'release_restricted' and flow['account'] != 'restricted':
            raise NumericalError('RESTRICTED_RELEASE_ACCOUNT', 'account')
        when = day(flow['settlementDate'], 'settlementDate')
        if when < start:
            raise NumericalError('FLOW_BEFORE_START', 'settlementDate')
        value = nonnegative(flow['amountMinor'], 'amountMinor')
        value = posted(value * (inflow_factor if flow['kind'] == 'inflow' else outflow_factor if flow['kind'] == 'outflow' else 1))
        if flow['kind'] == 'inflow':
            when = delayed(when)
        events.append({'date': when, 'id': flow['id'], 'kind': flow['kind'], 'account': flow['account'],
                       'amount': value, 'sourceId': flow['sourceId'], 'sourceKind': 'contract'})
    priority = {'inflow': 0, 'release_restricted': 1, 'outflow': 2} if c['settlementOrder'] == 'inflows_before_outflows' else {'outflow': 0, 'release_restricted': 1, 'inflow': 2}
    events.sort(key=lambda e: (e['date'], priority[e['kind']], e['id']))
    processed, rows, first = set(), [], None
    current = start
    while current < end:
        opening_free, opening_restricted = free, restricted
        fi = fo = ri = ro = 0
        settled = []
        due = [e for e in events if e['date'] == current]
        for e in due:
            value = e['amount']
            account_balance = free if e['account'] == 'free' else restricted
            if e['kind'] != 'inflow' and value > account_balance:
                first = {'id': e['id'], 'date': current.isoformat(), 'account': e['account'],
                         'requiredMinor': str(value), 'availableMinor': str(account_balance),
                         'gapMinor': str(value - account_balance), 'sourceId': e['sourceId']}
                break
            if e['kind'] == 'release_restricted':
                restricted = checked(restricted - value); free = checked(free + value)
                ro = checked(ro + value); fi = checked(fi + value)
            elif e['account'] == 'free':
                if e['kind'] == 'inflow': free = checked(free + value); fi = checked(fi + value)
                else: free = checked(free - value); fo = checked(fo + value)
            else:
                if e['kind'] == 'inflow': restricted = checked(restricted + value); ri = checked(ri + value)
                else: restricted = checked(restricted - value); ro = checked(ro + value)
            processed.add(e['id']); settled.append(e['id'])
            if e['sourceKind'] == 'collateral':
                next(a for a in asset_rows if a['id'] == e['id'])['state'] = 'monetized_once'
        assert opening_free + fi - fo == free and opening_restricted + ri - ro == restricted
        due_free = sum(e['amount'] for e in due if e['account'] == 'free' and e['kind'] == 'outflow')
        rows.append({'date': current.isoformat(), 'free': {'openingMinor': str(opening_free), 'availableInflowsMinor': str(fi), 'paidOutflowsMinor': str(fo), 'closingMinor': str(free)},
                     'restricted': {'openingMinor': str(opening_restricted), 'availableInflowsMinor': str(ri), 'paidOutflowsMinor': str(ro), 'closingMinor': str(restricted)},
                     'settledIds': settled, 'scheduledFreeOutflowsMinor': str(checked(due_free)),
                     'paidFlowReconciliationResidualMinor': '0',
                     'contractualCoverageRatio': ratio(F(opening_free + fi, due_free)) if due_free else None})
        if first is not None:
            break
        current += timedelta(days=1)
    pending = [{**{k: v for k, v in e.items() if k not in ('date', 'amount')}, 'date': e['date'].isoformat(), 'amountMinor': str(e['amount'])} for e in events if e['id'] not in processed]
    return {**meta, 'currency': c['currency'], 'minorDigits': c['minorDigits'], 'scenario': deepcopy(s),
            'computationStatus': 'truncated_first_unmet_obligation' if first else 'computed_provisional',
            'settlementOrder': c['settlementOrder'], 'tiePolicy': 'lexicographic_id_within_event_priority',
            'defaultPolicy': 'stop_before_unfunded_indivisible_obligation_no_implicit_borrowing',
            'roundingPolicy': 'half_even_stressed_contracts_floor_collateral_proceeds',
            'daysCovered': (day(first['date'], 'first.date') - start).days if first else (end - start).days,
            'firstUnmetObligation': first, 'periods': rows, 'unprocessedEvents': pending,
            'collateral': asset_rows, 'closingFreeMinor': str(free), 'closingRestrictedMinor': str(restricted),
            'regulatory': {'LCR': None, 'NSFR': None, 'reason': 'approved_jurisdiction_rule_pack_required'}}
