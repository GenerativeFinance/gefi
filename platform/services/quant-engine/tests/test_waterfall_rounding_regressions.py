"""GF-M35 exact-allocation and rounding regressions for waterfall-1.0.0.

WATERFALL-HANDOFF.md declares three numerical rules: each monetary claim and cap rounds half to even once at
setup; elections and water-filling use exact fractions; final minor units use largest remainder with
lexicographic class-ID ties. The hand fixtures and recorded studies only use 1x preference multiples, cap
multiples that give whole amounts and proceeds below ten thousand minor units, so a different claim or
cap rounding mode, an election compared in binary floating point and a remainder ranked in floating point all
left every earlier waterfall test green. No expectation below is produced by the engine: each is a hand value,
a closed form, or an enumeration of whole-unit allocations.

test_waterfall_exact_allocations.py covers half-even ties, binary64 elections and remainders, two caps and a
three-class enumeration. This file keeps only what that one misses: rounding twice (via thousandths or
hundredths), remainders quantised to a fixed number of decimals and a cap compared in floating point at
int64 scale, whole-unit rounding over stacks of two to five classes (up to four spare units) with preferred tiers, and the
declared one-unit fall in a displayed payout.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.waterfall import distribute_waterfall


def common(key='common', shares=1):
    return {'id': key, 'kind': 'common', 'seniority': 100, 'asConvertedShares': str(shares),
            'investedMinor': '0', 'preferenceMultiplePpm': 0, 'participationCapMultiplePpm': None,
            'conversionRight': 'already_common'}


def pref(key, kind='non_participating', shares=1, invested=1, multiple=1_000_000, cap=None, seniority=0, right='never'):
    return {'id': key, 'kind': kind, 'seniority': seniority, 'asConvertedShares': str(shares),
            'investedMinor': str(invested), 'preferenceMultiplePpm': multiple,
            'participationCapMultiplePpm': cap, 'conversionRight': right}


def run(classes, proceeds):
    result = distribute_waterfall({'currency': 'USD', 'minorDigits': 2, 'proceedsMinor': str(proceeds),
                                   'electionPolicy': 'class_best_response_preference_on_tie',
                                   'roundingPolicy': 'largest_remainder_id_tie', 'classes': classes})
    if (result['conservationResidualMinor'], result['exactConservationResidualMinor']['numerator']) != ('0', '0'):
        raise AssertionError(('proceeds not conserved', proceeds))
    return result


def exact(result):
    return {r['classId']: F(int(r['payoutExactMinor']['numerator']), int(r['payoutExactMinor']['denominator']))
            for r in result['classes']}


def whole(result):
    return {r['classId']: int(r['payoutMinor']) for r in result['classes']}


def field(result, name):
    return {r['classId']: r[name] for r in result['classes']}


def allocations(spans, total):
    # Every tuple taking one whole amount from each span and summing to the total.
    if len(spans) == 1:
        if total in spans[0]:
            yield (total,)
        return
    for amount in spans[0]:
        if amount > total:
            break
        for rest in allocations(spans[1:], total - amount):
            yield (amount,) + rest


def closest_whole_units(amounts, window=None):
    """The declared rounding outcome, derived without the engine's floor-and-top-up.

    Lists whole-unit allocations of the total (all nonnegative ones, or those within `window` units of each exact
    amount when the total is too large to list) and keeps the one with the least squared distance to the exact
    amounts. Largest remainder is that minimiser; where several are equally close they differ only in which of
    the classes with equal remainders takes the unit, and the declared rule gives it to the earlier class id.
    """
    ids, total = sorted(amounts), F(sum(amounts.values()))
    if total.denominator != 1:
        raise AssertionError(('exact amounts do not sum to whole units', total))
    spans = [range(int(total) + 1) if window is None else
             range(max(0, amounts[key].numerator // amounts[key].denominator - window),
                   amounts[key].numerator // amounts[key].denominator + window + 2) for key in ids]
    best = min(allocations(spans, int(total)),
               key=lambda units: (sum((unit - amounts[key]) ** 2 for unit, key in zip(units, ids)), [-unit for unit in units]))
    return dict(zip(ids, best))


def stack(tiers, commons):
    return ([pref(f'p{rank}{i}', invested=claim, seniority=rank) for rank, claims in enumerate(tiers)
             for i, claim in enumerate(claims)] + [common(f'c{i}', shares) for i, shares in enumerate(commons)])


def closed_form(tiers, commons, proceeds):
    # No election and no participation: each seniority tier takes what is left up to its claims, split by claim
    # when short; common holders share the rest by shares.
    left, out = F(proceeds), {}
    for rank, claims in enumerate(tiers):
        paid = min(left, sum(claims))
        out.update({f'p{rank}{i}': paid * F(claim, sum(claims)) for i, claim in enumerate(claims)})
        left -= paid
    out.update({f'c{i}': left * F(shares, sum(commons)) for i, shares in enumerate(commons)})
    return out


# 28 small stacks x proceeds 0..12 = 364 scenarios: 12 common-only share vectors, 8 single equal-rank tiers and
# 8 two-tier stacks (tier claims in minor units at 1x, then common share counts).
SMALL_STACKS = (
    [((), shares) for shares in [(1, 1), (1, 2), (2, 3), (1, 1, 1), (1, 2, 3), (1, 3, 3), (2, 3, 5), (3, 3, 4),
                                 (1, 1, 1, 1), (1, 2, 3, 4), (1, 1, 2, 3), (2, 3, 5, 7)]]
    + [(((7, 7),), (1,)), (((3, 4),), (1, 1)), (((5, 5, 5),), (1,)), (((2, 3, 4),), (1, 2)),
       (((1, 1, 1),), (2, 3)), (((6, 1),), (1, 1, 1)), (((4, 9),), (1,)), (((2, 2, 3),), (1, 1))]
    + [(((3,), (4, 4)), (1,)), (((2, 2), (3, 3)), (1,)), (((1, 2), (5,)), (1, 2)), (((5,), (2, 3, 4)), (1,)),
       (((3, 3, 3), (2,)), (1,)), (((4,), (1, 1, 1)), (1,)), (((2, 5), (3, 2)), (1,)), (((1,), (1,)), (2, 3))])

TWO_53 = 2 ** 53  # 9,007,199,254,740,992: the first magnitude at which a binary double cannot hold every integer


class WaterfallRoundingRegressionTests(unittest.TestCase):
    def test_preference_claims_round_half_to_even_once(self):
        # Claim = invested x multiple / 1e6, rounded half to even once. Hand values:
        #   3 x 1.5 = 4.5 -> 4 (tie, even is below)      5 x 1.5 = 7.5 -> 8 (tie, even is above)
        #   1 x 0.5 = 0.5 -> 0                           3 x 0.5 = 1.5 -> 2
        #   7 x 1.25 = 8.75 -> 9 (not truncated)         10 x 1.01 = 10.1 -> 10 (not raised)
        #   1667 x 0.0015 = 2.5005 -> 3 (rounding to thousandths first would give 2.500 -> 2)
        for invested, multiple, claim in [(3, 1_500_000, 4), (5, 1_500_000, 8), (1, 500_000, 0), (3, 500_000, 2),
                                          (7, 1_250_000, 9), (10, 1_010_000, 10), (1667, 1_500, 3)]:
            with self.subTest(invested=invested, multiple=multiple):
                r = run([common(), pref('p', invested=invested, multiple=multiple)], 1000)
                self.assertEqual(field(r, 'preferenceClaimMinor'), {'common': '0', 'p': str(claim)})
                self.assertEqual(exact(r), {'common': 1000 - claim, 'p': claim})
                self.assertEqual(whole(r), {'common': 1000 - claim, 'p': claim})
        # The rounded claims are also the weights of a short equal-rank tier: claims 4 and 8 share 10 as
        # 10 x 4/12 = 3 1/3 and 10 x 8/12 = 6 2/3 -> 3 and 7. (Claims 5:8 or 4:7 would both pay 4 and 6.)
        short = run([common(), pref('a', invested=3, multiple=1_500_000), pref('b', invested=5, multiple=1_500_000)], 10)
        self.assertEqual(exact(short), {'a': F(10, 3), 'b': F(20, 3), 'common': 0})
        self.assertEqual(whole(short), {'a': 3, 'b': 7, 'common': 0})
        # ...and the amount a conversion election is measured against. One preferred and one common share:
        # claim 4 at proceeds 9 converts (9/2 = 4.5 > 4); claim 8 at proceeds 15 keeps the preference (7.5 < 8).
        converts = run([common(), pref('p', invested=3, multiple=1_500_000, right='elect_common')], 9)
        self.assertEqual((field(converts, 'election')['p'], exact(converts)), ('converted_common', {'common': F(9, 2), 'p': F(9, 2)}))
        self.assertEqual(whole(converts), {'common': 5, 'p': 4})
        keeps = run([common(), pref('p', invested=5, multiple=1_500_000, right='elect_common')], 15)
        self.assertEqual((field(keeps, 'election')['p'], whole(keeps)), ('preference', {'common': 7, 'p': 8}))

    def test_participation_caps_round_half_to_even_once(self):
        # Total-return cap = invested x cap multiple / 1e6, rounded half to even once; the preference is 1x.
        #   3 x 1.5 = 4.5 -> 4      5 x 1.5 = 7.5 -> 8      7 x 1.25 = 8.75 -> 9      10 x 1.01 = 10.1 -> 10
        #   1667 x 2.0015 = 3336.5005 -> 3337 (rounding to thousandths first would give 3336.500 -> 3336)
        # One participating and one common share at proceeds 10,000: the class is far past its cap, so it
        # receives exactly the cap and common receives the rest.
        for invested, cap_multiple, cap in [(3, 1_500_000, 4), (5, 1_500_000, 8), (7, 1_250_000, 9),
                                            (10, 1_010_000, 10), (1667, 2_001_500, 3337)]:
            with self.subTest(invested=invested, cap_multiple=cap_multiple):
                r = run([common(), pref('p', 'participating', invested=invested, cap=cap_multiple)], 10_000)
                self.assertEqual(field(r, 'participationCapMinor'), {'common': None, 'p': str(cap)})
                self.assertEqual(field(r, 'preferenceClaimMinor')['p'], str(invested))
                self.assertEqual(exact(r), {'common': 10_000 - cap, 'p': cap})
                self.assertEqual(whole(r), {'common': 10_000 - cap, 'p': cap})
        # One unit below the proceeds that reach the cap the class is still participating: claim 5, cap 8,
        # proceeds 10 -> 5 + (10 - 5)/2 = 7.5 < 8. (A cap of 7 would stop it at exactly 7.)
        below = run([common(), pref('p', 'participating', invested=5, cap=1_500_000)], 10)
        self.assertEqual(exact(below), {'common': F(5, 2), 'p': F(15, 2)})
        self.assertEqual(whole(below), {'common': 3, 'p': 7})

    def test_closest_whole_unit_allocation_over_small_stacks(self):
        # Independent enumeration: for each scenario the exact payouts come from the closed form above and the
        # whole-unit payouts from listing every allocation of the proceeds. Classes are supplied in id order
        # for even proceeds and reversed for odd ones, so the id tie rule cannot be an input-order rule.
        scenarios = fractional = id_ties = 0
        for tiers, commons in SMALL_STACKS:
            for proceeds in range(13):
                expected = closed_form(tiers, commons, proceeds)
                units = closest_whole_units(expected)
                classes = stack(tiers, commons)
                r = run(classes[::-1] if proceeds % 2 else classes, proceeds)
                with self.subTest(tiers=tiers, commons=commons, proceeds=proceeds):
                    self.assertEqual(exact(r), expected)
                    self.assertEqual(whole(r), units)
                    self.assertTrue(all(abs(units[key] - expected[key]) < 1 for key in units))
                part = {key: value - value.numerator // value.denominator for key, value in expected.items()}
                up = {key: units[key] - expected[key].numerator // expected[key].denominator for key in units}
                scenarios += 1
                fractional += any(part.values())
                id_ties += any(part[a] and part[a] == part[b] and up[a] != up[b] for a in part for b in part)
        # Guards against an enumeration that quietly stops exercising rounding: 364 scenarios, of which 239
        # have a fractional exact payout and 83 are decided by the class-id tie rule.
        self.assertEqual((scenarios, fractional, id_ties), (364, 239, 83))

    def test_remainders_and_caps_stay_exact_at_int64_scale(self):
        # Remainders 2 parts in 7e18 apart: 2e18, 2e18 + 1 and 3e18 shares split two minor units. c holds
        # 0.857..., a and b both 0.571428571428... (the same double, and the same value at any fixed number of
        # decimals), yet b's remainder is the larger, so the second unit is b's and not the earlier id's.
        total = 7 * 10 ** 18 + 1
        near = run([common('a', 2 * 10 ** 18), common('b', 2 * 10 ** 18 + 1), common('c', 3 * 10 ** 18)], 2)
        self.assertEqual(exact(near), {'a': F(4 * 10 ** 18, total), 'b': F(4 * 10 ** 18 + 2, total), 'c': F(6 * 10 ** 18, total)})
        self.assertEqual(whole(near), {'a': 0, 'b': 1, 'c': 1})
        self.assertEqual(whole(near), closest_whole_units(exact(near)))
        # Shares 1:3:3 on 7e18 + 3 and 7e18 + 4 minor units: remainders are sevenths of a unit on amounts of
        # 1e18 and 3e18, where a double has no fractional digits at all.
        #   +3: a 1e18 + 3/7, b and c 3e18 + 1 + 2/7 -> the one spare unit goes to a.
        #   +4: a 1e18 + 4/7, b and c 3e18 + 1 + 5/7 -> the two spare units go to b and c.
        for extra, units in [(3, {'a': 10 ** 18 + 1, 'b': 3 * 10 ** 18 + 1, 'c': 3 * 10 ** 18 + 1}),
                             (4, {'a': 10 ** 18, 'b': 3 * 10 ** 18 + 2, 'c': 3 * 10 ** 18 + 2})]:
            proceeds = 7 * 10 ** 18 + extra
            r = run([common('a', 1), common('b', 3), common('c', 3)], proceeds)
            self.assertEqual(exact(r), {'a': F(proceeds, 7), 'b': F(3 * proceeds, 7), 'c': F(3 * proceeds, 7)})
            self.assertEqual(whole(r), units)
            self.assertEqual(units, closest_whole_units(exact(r), window=1))
        # A cap missed by a third of a unit is not reached. Two common shares and one 1x participating share
        # capped at 2x of 2^53, proceeds 4 x 2^53 - 1: the class holds 2^53 + (3 x 2^53 - 1)/3 = 2^54 - 1/3,
        # below its cap of 2^54, although both sides of that comparison are the same double.
        capped = run([common(shares=2), pref('p', 'participating', invested=TWO_53, cap=2_000_000)], 4 * TWO_53 - 1)
        self.assertEqual(field(capped, 'participationCapMinor')['p'], str(2 * TWO_53))
        self.assertEqual(exact(capped), {'common': 2 * TWO_53 - F(2, 3), 'p': 2 * TWO_53 - F(1, 3)})
        self.assertEqual(whole(capped), {'common': 2 * TWO_53 - 1, 'p': 2 * TWO_53})
        # The cap itself is integer arithmetic: (2^53 + 1) x 2 = 2^54 + 2, which a double cannot hold (it lies
        # halfway between the neighbours 2^54 and 2^54 + 4), so a cap computed by float division is off by two.
        wide = run([common(), pref('p', 'participating', invested=TWO_53 + 1, cap=2_000_000)], 10)
        self.assertEqual(field(wide, 'participationCapMinor')['p'], str(2 * TWO_53 + 2))

    def test_declared_rounding_can_lower_a_displayed_payout_by_one_unit(self):
        # Characterisation of the declared policy, not a defect in its arithmetic. Three common classes hold
        # 1:3:3 shares. Raising proceeds from $700,000.03 to $700,000.04 raises every exact recovery, but:
        #   $700,000.03: a 10,000,000 3/7, b and c 30,000,001 2/7 -> one spare cent, to a (3/7 > 2/7)
        #   $700,000.04: a 10,000,000 4/7, b and c 30,000,001 5/7 -> two spare cents, to b and c (5/7 > 4/7)
        # so a's whole-cent payout is $100,000.01 and then $100,000.00. Largest remainder keeps every payout
        # within one cent of its exact value and conserves proceeds; it does not promise that a displayed
        # payout never falls as proceeds rise. Marginal returns must therefore be measured on payoutExactMinor.
        # Guaranteeing monotone displayed payouts would be a new rounding policy and model version, decided by
        # the model owner; if that is adopted these literals change with it.
        classes = [common('a', 1), common('b', 3), common('c', 3)]
        low, high = run(classes, 70_000_003), run(classes, 70_000_004)
        for result, proceeds in [(low, 70_000_003), (high, 70_000_004)]:
            self.assertEqual(exact(result), {'a': F(proceeds, 7), 'b': F(3 * proceeds, 7), 'c': F(3 * proceeds, 7)})
            self.assertEqual(whole(result), closest_whole_units(exact(result), window=1))
        self.assertEqual(whole(low), {'a': 10_000_001, 'b': 30_000_001, 'c': 30_000_001})
        self.assertEqual(whole(high), {'a': 10_000_000, 'b': 30_000_002, 'c': 30_000_002})
        self.assertEqual({key: exact(high)[key] - exact(low)[key] for key in 'abc'}, {'a': F(1, 7), 'b': F(3, 7), 'c': F(3, 7)})
        # Over two full seven-cent cycles exact recoveries never fall, every whole-cent payout stays within
        # one cent of its exact value, and the only falls in a displayed payout are single cents on 'a', at
        # the two proceeds values that leave 4 cents over when divided by 7.
        falls, previous = [], run(classes, 70_000_000)
        for proceeds in range(70_000_001, 70_000_015):
            current = run(classes, proceeds)
            self.assertTrue(all(exact(current)[key] >= exact(previous)[key] for key in 'abc'))
            self.assertTrue(all(abs(whole(current)[key] - exact(current)[key]) < 1 for key in 'abc'))
            falls += [(proceeds, key, whole(current)[key] - whole(previous)[key]) for key in 'abc'
                      if whole(current)[key] < whole(previous)[key]]
            previous = current
        self.assertEqual(falls, [(70_000_004, 'a', -1), (70_000_011, 'a', -1)])


if __name__ == '__main__':
    unittest.main()
