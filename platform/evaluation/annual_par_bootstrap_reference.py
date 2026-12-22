"""Exact discount factors for a bounded annual par-bond fixture."""
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction

from gefi_quant.cash import NumericalError, day, integer
from gefi_quant.forecast_common import number, rows
from gefi_quant.reference_common import fields, ratio

ACT_DENOMINATORS = {'ACT/360': 360, 'ACT/365F': 365}


def simple_accrual_factor(config):
    """Check exact endpoint accrual for a declared fixed-denominator convention."""
    fields(config, 'startDate endDate dayCount annualRate', 'simpleAccrual')
    start = day(config['startDate'], 'startDate')
    end = day(config['endDate'], 'endDate')
    if end <= start:
        raise NumericalError('ACCRUAL_DATE_ORDER', 'endDate')
    basis = config['dayCount']
    if not isinstance(basis, str) or basis not in ACT_DENOMINATORS:
        raise NumericalError('ACCRUAL_DAY_COUNT', 'dayCount')
    year_fraction = Fraction((end - start).days, ACT_DENOMINATORS[basis])
    rate = number(config['annualRate'], 'annualRate')
    factor = 1 + rate * year_fraction
    if factor <= 0:
        raise NumericalError('NONPOSITIVE_ACCRUAL_FACTOR', f'annualRate@{start}..{end}/{basis}')
    return {'yearFraction': ratio(year_fraction), 'accrualFactor': ratio(factor)}


def _annual_zero_pct(discount, maturity):
    with localcontext() as context:
        context.prec = 60
        d = Decimal(discount.numerator) / Decimal(discount.denominator)
        annual = ((-d.ln() / maturity).exp() - 1) * 100
        return str(annual.quantize(Decimal('0.00000001'), rounding=ROUND_HALF_EVEN))


def bootstrap_annual_par(config):
    """Bootstrap regular annual coupons when settlement is on a coupon date."""
    fields(config, 'quoteBasis settlementConvention quotes', 'annualParBootstrap')
    if config['quoteBasis'] != 'annual_coupon_rate_decimal' or config['settlementConvention'] != 'on_coupon_date':
        raise NumericalError('UNSUPPORTED_ANNUAL_PAR_CONVENTION', 'quoteBasis/settlementConvention')
    discounts, result = [], []
    for years, quote in enumerate(rows(config['quotes'], 'quotes', 30, 1), start=1):
        path = f'quotes.{years - 1}'
        fields(quote, 'maturityYears couponRate', path)
        if integer(quote['maturityYears'], 1, 30, f'{path}.maturityYears') != years:
            raise NumericalError('ANNUAL_PAR_TERMS_NOT_CONTIGUOUS', f'{path}.maturityYears')
        coupon = number(quote['couponRate'], f'{path}.couponRate', 0, 1)
        pv_earlier = coupon * sum(discounts)
        final_coupon_and_principal = 1 + coupon
        discount = (1 - pv_earlier) / final_coupon_and_principal
        if discount <= 0:
            raise NumericalError('NONPOSITIVE_BOOTSTRAPPED_DISCOUNT', f'{path}.couponRate')
        discounts.append(discount)
        par_check = 100 * (pv_earlier + final_coupon_and_principal * discount)
        result.append({'maturityYears': years, 'discountFactor': ratio(discount),
                       'annualZeroRatePercent': _annual_zero_pct(discount, years),
                       'repricedPer100': ratio(par_check)})
    return {'scope': 'regular_synthetic_annual_coupon_par', 'dayCount': 'whole_coupon_years',
            'compounding': 'annual_effective', 'zeroRateRounding': '8_places_half_even_percent',
            'discountFactorsExact': True, 'curve': result}
