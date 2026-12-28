"""GF-M30 ipo-holder-ledger-1.0.0: who owns, sells and is locked up around an offering.

ipo-1.0.0 reports existing shareholders as one block. This ledger allocates the same securities, secondary shares and
lock-up releases to named holders and reconciles them to the unchanged ipo-1.0.0 totals.
"""
from fractions import Fraction

from .cap_table import _id
from .cash import NumericalError, day
from .debt import _fields, _nonnegative
from .discounting import ratio
from .ipo import ipo
from .reference_common import blocked, metadata

VERSION = 'ipo-holder-ledger-1.0.0'


def ipo_holder_ledger(c):
    _fields(c, {'offering', 'holders', 'requestedAssurance'}, 'ipoHolderLedger')
    meta = metadata(c, 'GF-M30', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    offering = c['offering']
    result = ipo(offering)
    offered_on, last_expiry = day(offering['offeringDate'], 'offeringDate'), day(offering['lockupExpiryDate'], 'lockupExpiryDate')
    split = Fraction(offering['splitNumerator'], offering['splitDenominator'])
    per_unit = {s['id']: Fraction(s['commonNumerator'], s['commonDenominator']) * split for s in offering['securities']}
    unallocated = {s['id']: int(s['units']) for s in offering['securities']}
    if not isinstance(c['holders'], list) or not 1 <= len(c['holders']) <= 500:
        raise NumericalError('IPO_HOLDER_LIMIT', 'holders')
    seen, held = set(), []
    for h in c['holders']:
        _fields(h, {'id', 'positions', 'secondaryShares', 'extraSecondaryShares', 'lockups'}, 'holder')
        name = _id(h['id'])
        if name in seen:
            raise NumericalError('DUPLICATE_HOLDER', 'holders.id')
        seen.add(name)
        if not isinstance(h['positions'], list) or not 1 <= len(h['positions']) <= 100:
            raise NumericalError('IPO_POSITION_LIMIT', 'positions')
        owned, securities = 0, set()
        for p in h['positions']:
            _fields(p, {'securityId', 'units'}, 'position')
            security = _id(p['securityId'])
            if security not in per_unit:
                raise NumericalError('UNKNOWN_SECURITY', 'positions.securityId')
            if security in securities:
                raise NumericalError('DUPLICATE_POSITION', 'positions.securityId')
            securities.add(security)
            units = _nonnegative(p['units'], 'positions.units')
            shares = units * per_unit[security]
            if shares.denominator != 1:
                # The class may convert to whole shares while one holder's part does not; cash in lieu is not assumed.
                raise NumericalError('FRACTIONAL_HOLDER_CONVERSION', 'positions.units')
            unallocated[security] -= units
            owned += shares.numerator
        base, extra = _nonnegative(h['secondaryShares'], 'secondaryShares'), _nonnegative(h['extraSecondaryShares'], 'extraSecondaryShares')
        if base + extra > owned:
            raise NumericalError('HOLDER_OVERSALE', 'secondaryShares')
        retained = owned - base - extra
        if not isinstance(h['lockups'], list) or len(h['lockups']) > 20:
            raise NumericalError('IPO_LOCKUP_LIMIT', 'lockups')
        previous, locked, releases = offered_on, 0, []
        for tranche in h['lockups']:
            _fields(tranche, {'expiryDate', 'shares'}, 'lockup')
            when, shares = day(tranche['expiryDate'], 'lockups.expiryDate'), _nonnegative(tranche['shares'], 'lockups.shares')
            if not previous < when <= last_expiry:
                raise NumericalError('LOCKUP_DATE_ORDER', 'lockups.expiryDate')
            if not shares:
                raise NumericalError('EMPTY_LOCKUP', 'lockups.shares')
            previous, locked = when, locked + shares
            releases.append((when, shares))
        if locked > retained:
            raise NumericalError('LOCKUP_EXCEEDS_RETAINED', 'lockups.shares')
        held.append((name, owned, base, extra, retained, locked, releases))
    if any(unallocated.values()):
        raise NumericalError('HOLDER_UNITS_UNRECONCILED', 'positions.units')
    for field, index in (('secondaryShares', 2), ('extraSecondaryShares', 3)):
        if sum(row[index] for row in held) != int(offering[field]):
            raise NumericalError('HOLDER_SALES_UNRECONCILED', field)
    pre, post = int(result['preOfferingCommonShares']), int(result['postOfferingCommonShares'])
    fee = Fraction(offering['underwritingFeePpm'], 1_000_000)
    prices = [int(x) for x in offering['pricePointsMinor']]
    rows = [{'id': name, 'preOfferingShares': str(owned), 'soldShares': str(base + extra), 'retainedShares': str(retained),
             'lockedShares': str(locked), 'notLockedRetainedShares': str(retained - locked),
             'preOfferingOwnership': ratio(Fraction(owned, pre)), 'postOfferingOwnership': ratio(Fraction(retained, post)),
             'saleByPrice': [{'priceMinorPerShare': str(p), 'grossMinor': str((base + extra) * p),
                              'underwritingExactMinor': ratio((base + extra) * p * fee)} for p in prices]}
            for name, owned, base, extra, retained, locked, _ in held]
    by_date = {}
    for *_, releases in held:
        for when, shares in releases:
            by_date[when] = by_date.get(when, 0) + shares
    still, timeline = sum(row[5] for row in held), []
    for when in sorted(by_date):
        still -= by_date[when]
        timeline.append({'date': when.isoformat(), 'releasedShares': str(by_date[when]), 'stillLockedShares': str(still)})
    offered = int(result['publicOfferedShares'])
    totals = []
    for p, row in zip(prices, result['priceSensitivity']):
        exact = sum(h[2] + h[3] for h in held) * p * fee
        totals.append({'priceMinorPerShare': str(p), 'grossResidualMinor': str(sum(h[2] + h[3] for h in held) * p - int(row['secondaryGrossMinor'])),
                       'underwritingPostingDifferenceExactMinor': ratio(int(row['sellerUnderwritingMinor']) - exact)})
    return {**meta, 'computationStatus': 'computed', 'offering': result, 'holders': rows,
            'newInvestors': {'shares': str(offered), 'postOfferingOwnership': ratio(Fraction(offered, post))},
            'shareResidual': str(sum(h[4] for h in held) + offered - post),
            'lockupTimeline': timeline, 'lockupInterpretation': 'expiry_is_permission_not_a_predicted_sale',
            'sellerReconciliation': totals, 'sellerFixedFeesMinor': offering['sellerFixedFeesMinor'],
            'sellerFixedFeeAllocation': 'not_allocated_no_supplied_rule'}
