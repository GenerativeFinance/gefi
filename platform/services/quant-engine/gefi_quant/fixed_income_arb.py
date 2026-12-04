"""GF-M60 DV01-hedged bond relative value: exact accrual, repo financing, margin and path replay.

Bounded numerical slice: one fixed-coupon long bond hedged with one fixed-coupon
short bond. Accrued interest is exact (30/360 US bond basis or ACT/ACT ICMA).
Prices use street-convention yield discounting with fractional first period.
The long leg is repo-financed, the short leg is borrowed via reverse repo;
haircuts set margin demand. Each declared path (curve twist, funding
disruption, liquidity widening, convergence) replays marks to a net outcome
with carry, financing, price and cost terms that reconcile exactly.
"""
import calendar
from datetime import date
from fractions import Fraction as F
from .reference_common import fields, identity, decimal, metadata, blocked, integer, ratio, NumericalError
from .strategy_common import bounded, notional, max_drawdown
from .cash import day

VERSION = 'fixed-income-arb-1.0.0'
DAY_COUNTS = ('30/360', 'ACT/ACT_ICMA')


def add_months(d, months, anchor_day):
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    return date(y, m + 1, min(anchor_day, calendar.monthrange(y, m + 1)[1]))


def schedule(maturity, frequency, first_after):
    """Coupon dates generated backward from maturity; returns dates strictly after `first_after` plus the one before."""
    step = 12 // frequency
    dates, k = [maturity], 1
    while dates[-1] > first_after:
        dates.append(add_months(maturity, -step * k, maturity.day))
        k += 1
    return sorted(dates)


def days360(a, b):
    d1, d2 = min(a.day, 30), b.day
    if d2 == 31 and d1 >= 30:
        d2 = 30
    return 360 * (b.year - a.year) + 30 * (b.month - a.month) + (d2 - d1)


def accrual_fraction(prev, settle, nxt, convention):
    """Fraction of the current coupon period elapsed at settlement (exact)."""
    if convention == '30/360':
        return F(days360(prev, settle), days360(prev, nxt))
    return F((settle - prev).days, (nxt - prev).days)


def bond_state(b, settle):
    dates = schedule(b['maturity'], b['frequency'], settle)
    prev = max(d for d in dates if d <= settle)
    future = [d for d in dates if d > settle]
    coupon = b['couponRate'] / b['frequency'] * 100
    accrued_fraction = accrual_fraction(prev, settle, future[0], b['dayCount'])
    return {'previousCoupon': prev, 'futureCoupons': future, 'couponPer100': coupon,
            'accruedFraction': accrued_fraction, 'accruedPer100': coupon * accrued_fraction}


def dirty_price(b, settle, y):
    """Dirty price per 100 face: sum CF_k / (1+y/f)^(w+k), w = remaining fraction of the current period."""
    s = bond_state(b, settle)
    f = b['frequency']
    w = float(1 - s['accruedFraction'])
    base = 1 + y / f
    if base <= 0:
        raise NumericalError('YIELD_RANGE', 'yield')
    c = float(s['couponPer100'])
    n = len(s['futureCoupons'])
    return sum((c + (100 if k == n - 1 else 0)) / base ** (w + k) for k in range(n))


def dv01(b, settle, y):
    """Price change per 100 face for a 1bp yield fall (symmetric bump)."""
    return (dirty_price(b, settle, y - 0.0001) - dirty_price(b, settle, y + 0.0001)) / 2


def _bond(c, field):
    fields(c, 'id couponRate frequency maturity dayCount', field)
    if c['dayCount'] not in DAY_COUNTS:
        raise NumericalError('DAY_COUNT', field + '.dayCount')
    if c['frequency'] not in (1, 2, 4) or type(c['frequency']) is not int:
        raise NumericalError('FREQUENCY', field + '.frequency')
    rate = decimal(c['couponRate'], field + '.couponRate')
    if not 0 <= rate <= F(1, 4):
        raise NumericalError('COUPON_RANGE', field + '.couponRate')
    return {'id': identity(c['id'], field + '.id'), 'couponRate': rate, 'frequency': c['frequency'],
            'maturity': day(c['maturity'], field + '.maturity'), 'dayCount': c['dayCount']}


def coupons_between(b, start, end):
    """Coupon dates in (start, end] and the cash per 100 face."""
    dates = [d for d in schedule(b['maturity'], b['frequency'], start) if start < d <= end]
    return dates, b['couponRate'] / b['frequency'] * 100


def fixed_income_arb(c):
    fields(c, 'long short settlement entry hedgeLotFace costs paths requestedAssurance', 'fixedIncomeArb')
    meta = metadata(c, 'GF-M60', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    a, b = _bond(c['long'], 'long'), _bond(c['short'], 'short')
    settle = day(c['settlement'], 'settlement')
    if settle >= a['maturity'] or settle >= b['maturity']:
        raise NumericalError('SETTLEMENT_AFTER_MATURITY', 'settlement')
    e = c['entry']
    fields(e, 'longFace longYield shortYield repoRate reverseRepoRate longHaircut shortHaircut targetSpreadBps', 'entry')
    face_a = notional(e['longFace'], 'entry.longFace')
    ya, yb = (bounded(e[k], 'entry.' + k, -0.05, 0.5) for k in ('longYield', 'shortYield'))
    repo, rrepo = (decimal(e[k], 'entry.' + k) for k in ('repoRate', 'reverseRepoRate'))
    ha, hb = (decimal(e[k], 'entry.' + k) for k in ('longHaircut', 'shortHaircut'))
    if not (0 <= ha < 1 and 0 <= hb < 1):
        raise NumericalError('HAIRCUT_RANGE', 'entry')
    target = bounded(e['targetSpreadBps'], 'entry.targetSpreadBps', -1000, 1000)
    lot = notional(c['hedgeLotFace'], 'hedgeLotFace')
    fields(c['costs'], 'entryBpsOfPrice exitBpsOfPrice', 'costs')
    entry_bps = bounded(c['costs']['entryBpsOfPrice'], 'costs.entryBpsOfPrice', 0, 500)
    exit_bps = bounded(c['costs']['exitBpsOfPrice'], 'costs.exitBpsOfPrice', 0, 500)

    sa, sb = bond_state(a, settle), bond_state(b, settle)
    pa, pb = dirty_price(a, settle, ya), dirty_price(b, settle, yb)
    da, db = dv01(a, settle, ya), dv01(b, settle, yb)
    if da <= 0 or db <= 0:
        raise NumericalError('NONPOSITIVE_DV01', 'entry')
    exact_face_b = float(face_a) * da / db
    lots = round(exact_face_b / float(lot))
    face_b = lots * float(lot)
    fa = float(face_a)
    residual_dv01 = fa * da / 100 - face_b * db / 100
    entry_cost = (fa * pa + face_b * pb) / 100 * entry_bps / 10000
    cash_a, cash_b = fa * pa / 100, face_b * pb / 100
    margin0 = cash_a * float(ha) + cash_b * float(hb)
    spread0 = (ya - yb) * 10000
    common = {**meta, 'units': {'prices': 'per_100_face', 'amounts': 'currency', 'dv01': 'currency_per_bp',
                                'yields': 'annual_street_convention', 'repo': 'ACT/360_simple'},
              'roundingPolicy': 'exact_rational_accrued_interest; hedge_face_rounded_half_even_to_lot',
              'missingValuePolicy': 'all_fields_required; no_interpolated_marks',
              'permittedUse': 'research_relative_value_analysis_not_execution',
              'legs': {'long': {'id': a['id'], 'face': fa, 'dirtyPrice': pa, 'cleanPrice': pa - float(sa['accruedPer100']),
                                'accruedPer100': ratio(sa['accruedPer100']), 'accruedFraction': ratio(sa['accruedFraction']),
                                'dv01Per100': da, 'nextCoupon': sa['futureCoupons'][0].isoformat(), 'cashFlowSign': 1},
                       'short': {'id': b['id'], 'face': face_b, 'exactHedgeFace': exact_face_b, 'lots': lots,
                                 'dirtyPrice': pb, 'cleanPrice': pb - float(sb['accruedPer100']),
                                 'accruedPer100': ratio(sb['accruedPer100']), 'accruedFraction': ratio(sb['accruedFraction']),
                                 'dv01Per100': db, 'nextCoupon': sb['futureCoupons'][0].isoformat(), 'cashFlowSign': -1}},
              'hedge': {'method': 'dv01_neutral_face', 'residualDv01': residual_dv01, 'lotFace': float(lot)},
              'entrySpreadBps': spread0, 'targetSpreadBps': target, 'initialMarginDemand': margin0, 'entryCost': entry_cost}

    if not isinstance(c['paths'], list) or not 1 <= len(c['paths']) <= 20:
        raise NumericalError('PATH_COUNT', 'paths')
    paths = []
    for path in c['paths']:
        fields(path, 'id marks', 'paths')
        marks = path['marks']
        if not isinstance(marks, list) or not 1 <= len(marks) <= 500:
            raise NumericalError('MARK_COUNT', 'paths.marks')
        prev, rows, pnl_path = settle, [], [-entry_cost]
        carry_total = financing_total = 0.0
        cur_repo, cur_rrepo = float(repo), float(rrepo)
        flows = []
        for m in marks:
            fields(m, 'date longYield shortYield repoRate reverseRepoRate longHaircut shortHaircut', 'paths.marks')
            d = day(m['date'], 'paths.marks.date')
            if d <= prev or d >= min(a['maturity'], b['maturity']):
                raise NumericalError('MARK_DATES', 'paths.marks.date')
            # Financing accrues over (prev, d] at the rates set at the start of the interval.
            days = (d - prev).days
            fin = -cash_a * (1 - float(ha)) * cur_repo * days / 360 + cash_b * cur_rrepo * days / 360
            dates_a, ca = coupons_between(a, prev, d)
            dates_b, cb = coupons_between(b, prev, d)
            coupon_cash = fa * float(ca) / 100 * len(dates_a) - face_b * float(cb) / 100 * len(dates_b)
            flows += [{'date': x.isoformat(), 'leg': 'long', 'amount': fa * float(ca) / 100} for x in dates_a]
            flows += [{'date': x.isoformat(), 'leg': 'short', 'amount': -face_b * float(cb) / 100} for x in dates_b]
            financing_total += fin
            carry_total += coupon_cash
            y1a, y1b = (bounded(m[k], 'paths.marks.' + k, -0.05, 0.5) for k in ('longYield', 'shortYield'))
            pa1, pb1 = dirty_price(a, d, y1a), dirty_price(b, d, y1b)
            value = fa * (pa1 - pa) / 100 - face_b * (pb1 - pb) / 100
            total = value + carry_total + financing_total - entry_cost
            m_ha, m_hb = decimal(m['longHaircut'], 'paths.marks.longHaircut'), decimal(m['shortHaircut'], 'paths.marks.shortHaircut')
            if not (0 <= m_ha < 1 and 0 <= m_hb < 1):
                raise NumericalError('HAIRCUT_RANGE', 'paths.marks')
            margin = fa * pa1 / 100 * float(m_ha) + face_b * pb1 / 100 * float(m_hb)
            rows.append({'date': m['date'], 'spreadBps': (y1a - y1b) * 10000, 'dirtyLong': pa1, 'dirtyShort': pb1,
                         'dirtyValueChange': value, 'couponCashToDate': carry_total, 'financingToDate': financing_total,
                         'cumulativePnl': total, 'marginDemand': margin, 'marginCall': margin - margin0,
                         'residualDv01': fa * dv01(a, d, y1a) / 100 - face_b * dv01(b, d, y1b) / 100})
            pnl_path.append(total)
            cur_repo, cur_rrepo = float(decimal(m['repoRate'], 'paths.marks.repoRate')), float(decimal(m['reverseRepoRate'], 'paths.marks.reverseRepoRate'))
            prev = d
        last = rows[-1]
        exit_cost = (fa * last['dirtyLong'] + face_b * last['dirtyShort']) / 100 * exit_bps / 10000
        net = last['cumulativePnl'] - exit_cost
        spread1 = last['spreadBps']
        status = 'converged' if spread1 <= target else 'non_convergence_widened' if spread1 > spread0 else 'non_convergence_partial'
        paths.append({'id': identity(path['id'], 'paths.id'), 'marks': rows, 'cashFlows': flows,
                      'decomposition': {'dirtyPriceChange': last['dirtyValueChange'], 'couponCarry': carry_total,
                                        'repoFinancing': financing_total, 'entryCost': -entry_cost, 'exitCost': -exit_cost},
                      'netOutcome': net, 'maxDrawdown': max_drawdown(pnl_path + [net]),
                      'peakMarginDemand': max(r['marginDemand'] for r in rows), 'convergence': status,
                      'maxAbsResidualDv01': max(abs(r['residualDv01']) for r in rows)})
    return {**common, 'computationStatus': 'computed_provisional', 'paths': paths,
            'limitations': ['Two fixed-coupon bullets; no curve model, optionality, inflation linkage or futures delivery',
                            'Yields per mark are caller-declared; dirty price change already includes accrued interest',
                            'Full GF-M60 experiment not_run; complete-workload proof unsupported']}
