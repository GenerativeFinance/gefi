"""GF-M36 whole-share settlement of exact conversions: declared rounding, aggregation, cash in lieu.

Wraps the unchanged conversion-1.0.0 engine (`convert_instruments`). Nothing here
re-derives prices or share counts; it only settles the exact fractional output
under an explicitly declared policy and reconciles every settlement unit.
"""
from copy import deepcopy
from fractions import Fraction as F

from .reference_common import fields, ratio, posted, metadata, blocked, NumericalError
from .cap_table import _id
from .conversion import convert_instruments

VERSION = 'conversion-settlement-1.0.0'
SLICE1_FIELDS = ('currency minorDigits conversionDate baseCapitalizationShares roundPriceExactMinorPerShare '
                 'newInvestmentMinor sharePolicy instruments')
# Slice-1 errors that are outcomes of declared terms (not malformed input): passed through as statuses.
PASS_THROUGH = {
    'QUALIFIED_FINANCING_NOT_MET', 'UNRESOLVED_CONVERSION_CLAUSE', 'UNRESOLVED_SAFE_CLAUSE',
    'UNRESOLVED_NOTE_CLAUSE', 'MATURITY_CONVERSION_TERMS_REQUIRED', 'UNSUPPORTED_INSTRUMENT_RULE',
    'UNRESOLVED_CAPITALIZATION_OR_CUSTOM_CYCLE', 'CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION',
}
ROUNDING = ('round_down_cash_in_lieu', 'block_fractional')
AGGREGATION = ('per_instrument', 'per_holder')
UNITS = {
    'shares': 'shares; whole counts are integer strings, exact counts are {numerator, denominator}',
    'price': 'minor currency units per share, exact {numerator, denominator}',
    'cash': 'minor currency units; *ExactMinor are exact ratios, *PostedMinor are integer strings',
    'ownership': 'fraction of the stated ownershipBasis denominator, exact {numerator, denominator}',
}
EVENT_SHAPE = 'neutral_conversion_issuance_v1_requires_gf_m34_mapping'


def _frac(row):
    return F(int(row['numerator']), int(row['denominator']))


def _policy(value):
    if value is None:
        return None
    fields(value, 'rounding aggregation cashInLieuPrice', 'settlementPolicy')
    if value['rounding'] not in ROUNDING:
        raise NumericalError('SETTLEMENT_POLICY', 'rounding')
    if value['aggregation'] not in AGGREGATION:
        raise NumericalError('SETTLEMENT_POLICY', 'aggregation')
    if value['cashInLieuPrice'] != 'conversion_price':
        raise NumericalError('SETTLEMENT_POLICY', 'cashInLieuPrice')
    return dict(value)


def _holder_map(value):
    if not isinstance(value, dict) or not 1 <= len(value) <= 10:
        raise NumericalError('HOLDER_MAP', 'holderMap')
    return {_id(k): _id(v) for k, v in value.items()}


def _units(rows, holders, aggregation):
    """Group slice-1 instruments into settlement units with a single conversion price each."""
    groups = {}
    for row in rows:
        price = _frac(row['conversionPriceExactMinorPerShare'])
        key = row['id'] if aggregation == 'per_instrument' else (holders[row['id']], price)
        group = groups.setdefault(key, {'holderId': holders[row['id']], 'price': price,
                                        'instrumentIds': [], 'shares': F(0), 'amount': 0})
        group['instrumentIds'].append(row['id'])
        group['shares'] += _frac(row['conversionShares'])
        group['amount'] += int(row['conversionAmountMinor'])
    units = list(groups.values())
    if aggregation == 'per_holder':
        units.sort(key=lambda u: (u['holderId'], u['price']))
        counts = {}
        for u in units:
            counts[u['holderId']] = counts.get(u['holderId'], 0) + 1
            u['unitId'] = f"{u['holderId']}:{counts[u['holderId']]}"
    else:
        for u in units:
            u['unitId'] = u['instrumentIds'][0]
    for u in units:
        u['whole'] = u['shares'].numerator // u['shares'].denominator
        u['fraction'] = u['shares'] - u['whole']
    return units


def _settle(u):
    """Round down; cash in lieu = fraction x unit conversion price; half-even posting."""
    whole_value = u['whole'] * u['price']
    exact_cash = u['fraction'] * u['price']
    posted_cash = posted(exact_cash)
    return {
        'unitId': u['unitId'], 'holderId': u['holderId'], 'instrumentIds': list(u['instrumentIds']),
        'conversionPriceExactMinorPerShare': ratio(u['price']),
        'exactShares': ratio(u['shares']), 'wholeShares': str(u['whole']),
        'fractionalShares': ratio(u['fraction']),
        'issuanceStatus': 'issued' if u['whole'] else 'cash_only_no_whole_share',
        'conversionAmountMinor': str(u['amount']),
        'wholeShareValueExactMinor': ratio(whole_value),
        'cashInLieuExactMinor': ratio(exact_cash),
        'cashInLieuPostedMinor': str(posted_cash),
        'cashInLieuRoundingResidualMinor': ratio(posted_cash - exact_cash),
        'reconciliationResidualExactMinor': ratio(u['amount'] - whole_value - exact_cash),
    }, posted_cash, exact_cash


def _ownership(base, settled):
    """Deltas vs slice-1's pre-conversion denominator (baseCapitalizationShares); new money excluded."""
    holders = {}
    for row in settled:
        holders[row['holderId']] = holders.get(row['holderId'], 0) + int(row['wholeShares'])
    post = base + sum(holders.values())
    base_after = F(base, post)
    rows = [{'holderId': h, 'wholeShares': str(n), 'ownershipBefore': ratio(0),
             'ownershipAfter': ratio(F(n, post)), 'ownershipDelta': ratio(F(n, post))}
            for h, n in sorted(holders.items())]
    delta_sum = base_after - 1 + sum((F(n, post) for n in holders.values()), F(0))
    return {
        'ownershipBasis': 'base_plus_settled_whole_conversion_shares_excludes_new_money',
        'preConversionFullyDilutedShares': str(base),
        'postSettlementShares': str(post),
        'baseCapitalization': {'shares': str(base), 'ownershipBefore': ratio(1),
                               'ownershipAfter': ratio(base_after), 'ownershipDelta': ratio(base_after - 1)},
        'holders': rows,
        'ownershipDeltaResidual': ratio(delta_sum),
    }


def settle_conversions(c):
    """Settle slice-1 exact conversions into whole-share issuance events plus cash in lieu."""
    fields(c, SLICE1_FIELDS + ' settlementPolicy holderMap requestedAssurance', 'conversionSettlement')
    meta = metadata(c, 'GF-M36', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    policy = _policy(c['settlementPolicy'])
    holders = _holder_map(c['holderMap'])
    common = {**meta, 'currency': c['currency'], 'minorDigits': c['minorDigits'],
              'conversionDate': c['conversionDate'], 'settlementPolicy': policy, 'units': UNITS,
              'perHolderPriceRule': 'fractions_summed_only_within_same_holder_and_same_exact_conversion_price',
              'issuanceEventShape': EVENT_SHAPE}
    empty = {'blockingField': None, 'settlementUnits': None, 'fractionalUnits': None,
             'issuanceEvents': None, 'totals': None, 'ownership': None}
    try:
        conversion = convert_instruments(deepcopy({k: c[k] for k in SLICE1_FIELDS.split()}))
    except NumericalError as error:
        if error.code not in PASS_THROUGH:
            raise
        return {**common, **empty, 'computationStatus': 'blocked_' + error.code.lower(),
                'blockingField': error.field, 'conversion': None}
    rows = conversion['instruments']
    if set(holders) != {r['id'] for r in rows}:
        raise NumericalError('HOLDER_MAP_COVERAGE', 'holderMap')
    common['conversion'] = conversion
    if policy is None:
        return {**common, **empty, 'computationStatus': 'blocked_settlement_policy_missing',
                'blockingField': 'settlementPolicy'}
    units = _units(rows, holders, policy['aggregation'])
    if policy['rounding'] == 'block_fractional':
        fractional = [{'unitId': u['unitId'], 'holderId': u['holderId'], 'instrumentIds': list(u['instrumentIds']),
                       'exactShares': ratio(u['shares']), 'fractionalShares': ratio(u['fraction'])}
                      for u in units if u['fraction']]
        if fractional:
            return {**common, **empty, 'computationStatus': 'blocked_fractional_shares',
                    'blockingField': 'settlementPolicy.rounding', 'fractionalUnits': fractional}
    settled, posted_total, exact_total = [], 0, F(0)
    for u in units:
        row, posted_cash, exact_cash = _settle(u)
        settled.append(row)
        posted_total += posted_cash
        exact_total += exact_cash
    events = [{'holderId': r['holderId'], 'classId': None, 'wholeShares': r['wholeShares'],
               'priceExact': r['conversionPriceExactMinorPerShare'], 'sourceInstrumentIds': list(r['instrumentIds'])}
              for r in settled if r['issuanceStatus'] == 'issued']
    whole_total = sum(int(r['wholeShares']) for r in settled)
    amount_total = sum(int(r['conversionAmountMinor']) for r in settled)
    exact_shares = _frac(conversion['totalConversionShares'])
    totals = {
        'conversionAmountMinor': str(amount_total),
        'wholeShares': str(whole_total),
        'exactConversionShares': ratio(exact_shares),
        'unissuedFractionalShares': ratio(exact_shares - whole_total),
        'wholeShareValueExactMinor': ratio(sum((_frac(r['wholeShareValueExactMinor']) for r in settled), F(0))),
        'cashInLieuExactMinor': ratio(exact_total),
        'cashInLieuPostedMinor': str(posted_total),
        'cashInLieuRoundingResidualMinor': ratio(posted_total - exact_total),
        'reconciliationResidualExactMinor': ratio(sum((_frac(r['reconciliationResidualExactMinor'])
                                                       for r in settled), F(0))),
    }
    return {**common, **empty, 'computationStatus': 'computed_provisional', 'settlementUnits': settled,
            'issuanceEvents': events, 'totals': totals,
            'ownership': _ownership(int(c['baseCapitalizationShares']), settled)}
