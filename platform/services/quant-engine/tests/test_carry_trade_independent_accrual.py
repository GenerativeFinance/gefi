"""GF-M56 (#168): an independent exact reference for accruals, funding, mark-to-market and exposure of carry-trade-1.0.0.

The existing tests hold the pinned producer to a few hand fixtures and frozen paper cases. This module recomputes,
for seeded synthetic FX carry positions, every realised and expected amount from the definitions written out again
here in exact rationals. It does not use the producer's `year_fraction`, `cip_forward` or posting helpers. The positions
mix ACT/360 and ACT/365F legs, negative and positive rates, rates that change at every mark (applied forward, never
backwards), 1-8 marks with irregular dates, entry, exit and hedge costs, and minor-unit digits from 0 to 6.

Definitions checked (N base notional, S0 entry spot, s_i marks, r_b and r_q the rates fixed at the start of each
interval, tau the leg's ACT/basis year fraction, D_{i-1} the base interest accrued before interval i):
- accrued carry_i = N * r_b * tau_b,i * s_i (base interest converted at the mark), funding_i = N * S0 * r_q * tau_q,i;
- mark-to-market_i = (N + D_{i-1}) * (s_i - s_{i-1}), so accrued interest carries FX risk once accrued;
- total net = sum(carry - funding + mtm) - entry cost - exit cost, posted half-even to the declared minor digits;
- exposure: leverage = N * S0 / capital; leverage exactly at the cap computes, any amount above is infeasible;
- hedged: N * (1 + r_b * tau_b) * F - N * S0 * (1 + r_q * tau_q) - hedge cost - entry cost.

All accrual factors stay positive here (tenors under two years), so these cases do not touch the open accrual-factor
owner decision. Nothing changes the producer, its declaration or any retained attempt; a pass is arithmetic
conformance, not evidence of carry profitability.
"""
from datetime import date, timedelta
from fractions import Fraction as F
import copy
import random
import unittest

from gefi_quant.carry_trade import carry_trade
from test_carry_trade import config

DAYS = {'ACT/360': 360, 'ACT/365F': 365}


def text(x, places=6):
    """Exact decimal string of a rational with at most `places` decimals (checked)."""
    x = F(x)
    scaled = x * 10 ** places
    if scaled.denominator != 1:
        raise ValueError(x)
    sign, n = ('-' if scaled < 0 else ''), abs(scaled.numerator)
    return '%s%d.%0*d' % (sign, n // 10 ** places, places, n % 10 ** places)


def half_even(x):
    floor = x.numerator // x.denominator
    rest = x - floor
    if rest > F(1, 2) or (rest == F(1, 2) and floor % 2):
        return floor + 1
    return floor


def tau(a, b, convention):
    return F((b - a).days, DAYS[convention])


def synthetic(seed):
    rng = random.Random(seed)
    c = config()
    start = date(2027, 3, 1) + timedelta(days=rng.randint(0, 300))
    tenor = rng.randint(20, 700)
    maturity = start + timedelta(days=tenor)
    c['dayCounts'] = {'base': rng.choice(list(DAYS)), 'quote': rng.choice(list(DAYS))}
    spot = F(rng.randint(5000, 20000), 100)
    rb, rq = F(rng.randint(-1000, 900), 10000), F(rng.randint(-1000, 900), 10000)
    fwd = spot * F(rng.randint(9500, 10500), 10000)
    notional = rng.randint(1, 5000) * 1000
    capital = F(rng.randint(1, 400) * notional, 100) * spot / 10
    c['quote'].update(asOf=start.isoformat(), quotedOn=(start - timedelta(days=rng.randint(0, 1))).isoformat(),
                      maturity=maturity.isoformat(), spot=text(spot), forwardOutright=text(fwd),
                      baseRate=text(rb), quoteRate=text(rq), maxQuoteAgeDays=1, maxBasisBps='100000')
    c['position'].update(baseNotional=str(notional), capitalQuote=text(capital, 6),
                         maxLeverage=str(rng.choice([1, 3, 10, 50])), hedged=rng.random() < 0.5,
                         hedgeCostBps=str(rng.randint(0, 20)), entryCostBps=str(rng.randint(0, 15)),
                         exitCostBps=str(rng.randint(0, 15)))
    cuts = sorted(rng.sample(range(1, tenor + 1), rng.randint(1, min(8, tenor))))
    if rng.random() < 0.5 and cuts[-1] != tenor:
        cuts.append(tenor)  # sometimes the path reaches maturity, sometimes it is truncated
    c['marks'] = [{'date': (start + timedelta(days=d)).isoformat(), 'spot': text(spot * F(rng.randint(8000, 12000), 10000)),
                   'baseRate': text(F(rng.randint(-1000, 900), 10000)), 'quoteRate': text(F(rng.randint(-1000, 900), 10000))}
                  for d in cuts]
    c['minorDigits'] = rng.randint(0, 6)
    return c


def reference(c):
    """Every amount from the definitions, in exact rationals."""
    q, p = c['quote'], c['position']
    start, maturity = date.fromisoformat(q['asOf']), date.fromisoformat(q['maturity'])
    dc_b, dc_q = c['dayCounts']['base'], c['dayCounts']['quote']
    n, s0, fwd = F(p['baseNotional']), F(q['spot']), F(q['forwardOutright'])
    rb, rq = F(q['baseRate']), F(q['quoteRate'])
    capital, cap = F(p['capitalQuote']), F(p['maxLeverage'])
    out = {'leverage': n * s0 / capital, 'feasible': n * s0 / capital <= cap}
    tb, tq = tau(start, maturity, dc_b), tau(start, maturity, dc_q)
    out['expectedCarryQuote'] = n * rb * tb * s0 - n * s0 * rq * tq
    entry = n * s0 * F(p['entryCostBps']) / 10000
    carry = funding = mtm = accrued = F(0)
    prev_day, prev_spot, r_b, r_q = start, s0, rb, rq
    for m in c['marks']:
        d, s = date.fromisoformat(m['date']), F(m['spot'])
        interest = n * r_b * tau(prev_day, d, dc_b)
        carry += interest * s
        funding += n * s0 * r_q * tau(prev_day, d, dc_q)
        mtm += (n + accrued) * (s - prev_spot)
        accrued += interest
        prev_day, prev_spot, r_b, r_q = d, s, F(m['baseRate']), F(m['quoteRate'])
    exit_cost = n * prev_spot * F(p['exitCostBps']) / 10000
    total = carry - funding + mtm - entry - exit_cost
    out.update(accruedCarry=carry, fundingCost=funding, markToMarket=mtm, entryCost=entry, exitCost=exit_cost,
               totalNetPnl=total, totalNetPnlMinor=half_even(total * 10 ** c['minorDigits']),
               totalNetReturn=total / capital,
               conversionIdentity=(n + accrued) * prev_spot - n * s0 - funding - (carry - funding + mtm),
               hedged=n * (1 + rb * tb) * fwd - n * s0 * (1 + rq * tq) - n * s0 * F(p['hedgeCostBps']) / 10000 - entry)
    return out


def close(a, b):
    return abs(a - float(b)) <= 1e-12 * max(1.0, abs(float(b)))


class CarryIndependentAccrualTests(unittest.TestCase):
    def test_seeded_positions_match_the_independent_definitions(self):
        seen = {'infeasible': 0, 'computed': 0, 'negative_rate': 0, 'mixed_day_count': 0, 'truncated': 0,
                'negative_funding': 0}
        for seed in range(150):
            c = synthetic(seed)
            before = copy.deepcopy(c)
            out = carry_trade(c)
            want = reference(c)
            with self.subTest(seed=seed):
                self.assertEqual(c, before)
                self.assertTrue(close(out['leverage'], want['leverage']))
                if not want['feasible']:
                    self.assertEqual((out['computationStatus'], out['result']), ('infeasible_leverage', None))
                    seen['infeasible'] += 1
                    continue
                self.assertEqual(out['computationStatus'], 'computed_provisional')
                seen['computed'] += 1
                r = out['realised']
                for key in ('accruedCarry', 'fundingCost', 'markToMarket', 'entryCost', 'exitCost', 'totalNetPnl',
                            'totalNetReturn'):
                    self.assertTrue(close(r[key], want[key]), (key, r[key], float(want[key])))
                self.assertEqual(r['totalNetPnlMinor'], str(want['totalNetPnlMinor']))
                self.assertEqual(r['decompositionResidual'], {'numerator': '0', 'denominator': '1'})
                self.assertEqual(want['conversionIdentity'], 0)
                self.assertTrue(close(out['expected']['carryQuote'], want['expectedCarryQuote']))
                self.assertTrue(close(out['hedged']['netPnl'], want['hedged']))
                rates = [F(c['quote']['baseRate']), F(c['quote']['quoteRate'])] + \
                        [F(m[k]) for m in c['marks'] for k in ('baseRate', 'quoteRate')]
                seen['negative_rate'] += min(rates) < 0
                seen['negative_funding'] += want['fundingCost'] < 0
                seen['mixed_day_count'] += c['dayCounts']['base'] != c['dayCounts']['quote']
                seen['truncated'] += c['marks'][-1]['date'] != c['quote']['maturity']
        for key, count in seen.items():
            self.assertGreater(count, 0, key)

    def test_leverage_exactly_at_the_cap_computes_and_one_minor_unit_less_capital_is_infeasible(self):
        c = config()  # 1,000,000 AUD at 100 JPY = 100,000,000 JPY of exposure
        c['position'].update(capitalQuote='20000000', maxLeverage='5')
        self.assertEqual(carry_trade(c)['computationStatus'], 'computed_provisional')
        c['position']['capitalQuote'] = '19999999.999999'
        self.assertEqual(carry_trade(c)['computationStatus'], 'infeasible_leverage')

    def test_rates_set_at_a_mark_apply_only_to_the_next_interval(self):
        # Doubling the base and quote rates quoted at the last mark changes nothing realised: there is no later
        # interval for them to accrue over. Doubling them at the first of two marks changes only the second interval.
        c = config()
        base = carry_trade(copy.deepcopy(c))['realised']
        c['marks'][-1].update(baseRate='0.1', quoteRate='0.02')
        self.assertEqual(carry_trade(copy.deepcopy(c))['realised'], base)
        c = config()
        c['marks'][0].update(baseRate='0.1', quoteRate='0.02')
        changed = carry_trade(copy.deepcopy(c))['realised']
        self.assertEqual(changed['daily'][0], base['daily'][0])
        self.assertNotEqual(changed['daily'][1], base['daily'][1])
        self.assertTrue(close(changed['accruedCarry'], reference(c)['accruedCarry']))


if __name__ == '__main__':
    unittest.main()
