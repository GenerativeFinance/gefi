"""GF-M07 liquidity-stress-1.1.0: idiosyncratic, market-wide or combined shocks applied by declared exposure.

1.0.0 applies one set of coefficients to every flow, so a firm-specific run on deposits also delays an unrelated coupon.
Here each contractual flow and collateral asset names the shock it is exposed to. The coefficients are applied exactly
once, then the unchanged 1.0.0 ladder settles the stressed amounts with neutral coefficients.
"""
from copy import deepcopy
from datetime import timedelta

from .cash import NumericalError, day, integer
from .liquidity_stress import liquidity_stress
from .reference_common import blocked, decimal, fields, format_money, identity, metadata, nonnegative, posted

VERSION = 'liquidity-stress-1.1.0'
SHOCKS = ('idiosyncratic', 'market_wide')
SCOPES = {'unstressed': (), 'idiosyncratic': ('idiosyncratic',), 'market_wide': ('market_wide',), 'combined': SHOCKS}
EXPOSURES = {'none': (), 'idiosyncratic': ('idiosyncratic',), 'market_wide': ('market_wide',), 'both': SHOCKS}
RULES = {'compound': 'multipliers and retained collateral value multiply; delays add',
         'worst_of': 'each coefficient takes its more adverse value; amounts are not multiplied'}


def _shock(s, name, start):
    """One owned shock with 1.0.0's coefficient domains."""
    where = 'shocks.' + name
    fields(s, 'id ownerId sourceId effectiveDate inflowMultiplier outflowMultiplier inflowDelayDays collateralHaircut', where)
    for key in ('id', 'ownerId', 'sourceId'):
        identity(s[key], f'{where}.{key}')
    if day(s['effectiveDate'], where + '.effectiveDate') > start:
        raise NumericalError('FUTURE_POLICY', where + '.effectiveDate')
    inflow, outflow, haircut = (decimal(s[k], f'{where}.{k}') for k in ('inflowMultiplier', 'outflowMultiplier', 'collateralHaircut'))
    if not 0 <= inflow <= 1 or not 1 <= outflow <= 10 or not 0 <= haircut <= 1:
        raise NumericalError('STRESS_COEFFICIENT', where)
    return inflow, outflow, integer(s['inflowDelayDays'], 0, 3660, where + '.inflowDelayDays'), 1 - haircut


def _effective(shocks, active, rule):
    """(inflow multiplier, outflow multiplier, delay in days, retained collateral value) of the active shocks."""
    inflow, outflow, delay, retained = 1, 1, 0, 1
    for name in active:
        a, b, d, k = shocks[name]
        if rule == 'compound':
            inflow, outflow, delay, retained = inflow * a, outflow * b, delay + d, retained * k
        else:
            inflow, outflow, delay, retained = min(inflow, a), max(outflow, b), max(delay, d), min(retained, k)
    return inflow, outflow, delay, retained


def _later(text, days, field):
    try:
        return (day(text, field) + timedelta(days=days)).isoformat()
    except OverflowError as error:
        raise NumericalError('DATE_RANGE', 'inflowDelayDays') from error


def _ladder(c, neutral, shocks, scope):
    flows, collateral, faces = [], [], {}
    coefficients = {name: _effective(shocks, [s for s in hit if s in SCOPES[scope]], c['combinationRule'])
                    for name, hit in EXPOSURES.items()}
    for flow in c['flows']:
        inflow, outflow, delay, _ = coefficients[flow['exposure']]
        row = {k: v for k, v in flow.items() if k != 'exposure'}
        if flow['kind'] in ('inflow', 'outflow'):
            row['amountMinor'] = str(posted(nonnegative(flow['amountMinor'], 'amountMinor') * (inflow if flow['kind'] == 'inflow' else outflow)))
        if flow['kind'] == 'inflow':
            row['settlementDate'] = _later(flow['settlementDate'], delay, 'settlementDate')
        flows.append(row)
    for asset in c['collateral']:
        inflow, _, delay, retained = coefficients[asset['exposure']]
        row = {k: v for k, v in asset.items() if k != 'exposure'}
        raw = nonnegative(asset['faceMinor'], 'faceMinor') * retained * inflow
        faces[asset['id']] = asset['faceMinor']
        row['faceMinor'] = str(raw.numerator // raw.denominator)
        if asset['monetizationDate'] is not None:
            row['monetizationDate'] = _later(asset['monetizationDate'], delay, 'monetizationDate')
        collateral.append(row)
    base = {k: c[k] for k in ('currency', 'minorDigits', 'asOfDate', 'horizonEndExclusive', 'openingCashMinor',
                              'openingRestrictedMinor', 'settlementOrder', 'requestedAssurance')}
    result = liquidity_stress({**base, 'flows': flows, 'collateral': collateral, 'scenario': neutral})
    for row in result['collateral']:
        row['faceMinor'] = faces[row['id']]
    return result


def _summary(scope, r):
    return {'scope': scope, 'computationStatus': r['computationStatus'], 'daysCovered': r['daysCovered'],
            'firstUnmetObligation': r['firstUnmetObligation'], 'closingFreeMinor': r['closingFreeMinor'],
            'closingRestrictedMinor': r['closingRestrictedMinor']}


def scoped_liquidity_stress(c):
    """The full ladder for one scope, and the outcome of every scope on the same positions."""
    fields(c, 'currency minorDigits asOfDate horizonEndExclusive openingCashMinor openingRestrictedMinor flows collateral '
              'shocks scope combinationRule settlementOrder requestedAssurance', 'liquidity')
    meta = metadata(c, 'GF-M07', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    if not isinstance(c['scope'], str) or c['scope'] not in SCOPES:
        raise NumericalError('SHOCK_SCOPE', 'scope')
    if not isinstance(c['combinationRule'], str) or c['combinationRule'] not in RULES:
        raise NumericalError('COMBINATION_RULE', 'combinationRule')
    start = day(c['asOfDate'], 'asOfDate')
    fields(c['shocks'], ' '.join(SHOCKS), 'shocks')
    shocks = {name: _shock(c['shocks'][name], name, start) for name in SHOCKS}
    if not isinstance(c['flows'], list) or len(c['flows']) > 1000 or not isinstance(c['collateral'], list) or len(c['collateral']) > 100:
        raise NumericalError('EVENT_LIMIT', 'flows/collateral')
    for flow in c['flows']:
        fields(flow, 'id currency settlementDate kind account amountMinor sourceId collateralId exposure', 'flows')
        if flow['kind'] not in ('inflow', 'outflow', 'release_restricted'):
            raise NumericalError('FLOW_CONTEXT', 'flows')
        if day(flow['settlementDate'], 'settlementDate') < start:
            raise NumericalError('FLOW_BEFORE_START', 'settlementDate')
    for asset in c['collateral']:
        fields(asset, 'id currency faceMinor pledged maturityDate monetizationDate fundingSourceId exposure', 'collateral')
        identity(asset['id'])
        # Checked before any delay, which could otherwise move an early instruction past maturity.
        if asset['monetizationDate'] is not None:
            when = day(asset['monetizationDate'], 'monetizationDate')
            if when < day(asset['maturityDate'], 'maturityDate') or when < start:
                raise NumericalError('COLLATERAL_MATURITY_POLICY', 'monetizationDate')
    for row in c['flows'] + c['collateral']:
        if not isinstance(row['exposure'], str) or row['exposure'] not in EXPOSURES:
            raise NumericalError('SHOCK_EXPOSURE', 'exposure')
        if row.get('kind') == 'release_restricted' and row['exposure'] != 'none':
            raise NumericalError('RELEASE_NOT_STRESSED', 'exposure')
    neutral = {'id': 'neutral', 'ownerId': 'neutral', 'sourceId': 'neutral', 'effectiveDate': c['asOfDate'],
               'inflowMultiplier': '1', 'outflowMultiplier': '1', 'inflowDelayDays': 0, 'collateralHaircut': '0'}
    runs = {scope: _ladder(c, neutral, shocks, scope) for scope in SCOPES}
    chosen = {k: v for k, v in runs[c['scope']].items() if k not in meta and k != 'scenario'}
    return {**meta, **chosen, 'scope': c['scope'], 'shocks': deepcopy(c['shocks']),
            'combinationRule': c['combinationRule'], 'combinationRuleMeaning': RULES[c['combinationRule']],
            'scopeComparison': [_summary(scope, r) for scope, r in runs.items()]}
