"""#1243: whole-unit enumeration over participating-capped and convertible GF-M35 stacks.

test_waterfall_rounding_regressions.py enumerates whole-unit allocations only over stacks with no participation
and no election. This file extends the enumeration to stacks with a participating class under a cap and a
non-participating class that may elect common, against a reference written separately from the engine:

* Participation is not water-filled round by round. For every subset of participants the reference supposes
  exactly that subset is held at its cap, solves the single per-share level that would distribute the rest,
  and keeps the subset whose level is consistent (every held class at or below the level, every other class
  at or above it). The level is unique, so all consistent subsets give the same payouts; the test checks that.
* Elections are the declared rule (WATERFALL-HANDOFF.md, electionPolicy class_best_response_preference_on_tie):
  a profile is stable when no converted class would get at least as much by taking its preference and no
  unconverted class would get strictly more by converting. The reference expects the engine to refuse
  (NO_UNIQUE_STABLE_ELECTION_PAYOUT) exactly when no stable profile exists or stable profiles pay differently.
* Whole units come from closest_whole_units in the regressions file: every allocation of the proceeds is listed
  and the one closest to the exact payouts (class-id tie) is kept.

Claims and caps are rounded half to even once at setup, so cap multiples of 1.5x on odd invested amounts give
caps the engine and the reference must both round the same way. Standard library only.

Faults injected one at a time into a scratch copy of gefi_quant/waterfall.py (15 Dec 2026, main 49803a89), with
failures in this file / in the six earlier waterfall files: cap rounded down 644 / 5; cap rounded half up 520 / 2;
pro-rata split equally instead of by shares 2,912 / 144; participating classes never participate 2,692 / 14;
remainder tie by reversed class id 1,680 / 90; cap applied to a converted class in the cap test: both time out
(the loop never ends). Three faults leave every test green and are recorded here as equivalent, not tested:

* cap test ``>=`` to ``>``: the argument is in test_waterfall_escaped_faults.py.
* a converted class kept subject to its cap in the ``active`` filter: a converted class has no preference, so it
  holds 0 until the final pro-rata step (the cap test already excludes converted classes); ``active`` therefore
  never drops it, and after that step nothing remains. Equivalent by construction.
* a converted class treated as stable on a tie (``<=`` to ``<``): the tie profile is then also stable, but it
  pays everyone the same as the unconverted profile in every case found, and ``min(stable)`` keeps the
  unconverted label. Searched with the reference over 21,600 stacks of two convertible non-participating
  classes (claims 1-4 and 0-4, 1-3 shares, either rank) with or without a senior participating class, common
  1-2 shares, proceeds 0-24: no stack where the two rules differ. Evidence on a bounded domain, not a proof.
"""
from fractions import Fraction as F
from itertools import combinations, product
import unittest

from gefi_quant.cash import NumericalError
from test_waterfall_rounding_regressions import closest_whole_units, common, exact, field, pref, run, whole


def half_even(numerator, denominator):
    q, r = divmod(numerator, denominator)
    return q + (2 * r > denominator or (2 * r == denominator and q % 2))


def terms(row):
    invested = int(row['investedMinor'])
    claim = half_even(invested * row['preferenceMultiplePpm'], 1_000_000)
    cap = row['participationCapMultiplePpm']
    return claim, None if cap is None else half_even(invested * cap, 1_000_000)


def reference_payout(classes, proceeds, converted):
    """Exact payouts for one election profile, by solving the participation level directly."""
    out = {c['id']: F(0) for c in classes}
    left = F(proceeds)
    preferred = [c for c in classes if c['kind'] != 'common' and c['id'] not in converted]
    for rank in sorted({c['seniority'] for c in preferred}):
        tier = [c for c in preferred if c['seniority'] == rank]
        claims = {c['id']: terms(c)[0] for c in tier}
        total = sum(claims.values())
        paid = min(left, total)
        for key, claim in claims.items():
            out[key] += paid * F(claim, total) if total else 0
        left -= paid
    # Participants and the most each may still receive (None: no cap; a converted class has no cap).
    room = {}
    shares = {}
    for c in classes:
        if c['kind'] == 'common' or c['id'] in converted or c['kind'] == 'participating':
            cap = None if c['id'] in converted else terms(c)[1]
            room[c['id']] = None if cap is None else cap - out[c['id']]
            shares[c['id']] = int(c['asConvertedShares'])
    if not left:
        return out
    solutions = set()
    keys = sorted(room)
    for size in range(len(keys) + 1):
        for held in combinations(keys, size):
            if any(room[k] is None for k in held):
                continue
            free = [k for k in keys if k not in held]
            free_shares = sum(shares[k] for k in free)
            if not free_shares:
                continue
            level = (left - sum(room[k] for k in held)) / free_shares
            if level < 0:
                continue
            if all(room[k] <= shares[k] * level for k in held) and \
                    all(room[k] is None or room[k] >= shares[k] * level for k in free):
                solutions.add(tuple(sorted(
                    (k, room[k] if k in held else shares[k] * level) for k in keys)))
    if len(solutions) != 1:
        raise AssertionError(('participation level not unique', solutions))
    for key, amount in solutions.pop():
        out[key] += amount
    if sum(out.values()) != proceeds:
        raise AssertionError(('reference does not conserve proceeds', out, proceeds))
    return out


def reference(classes, proceeds):
    """(payouts, converted ids) under the declared election rule, or None where the engine must refuse."""
    eligible = sorted(c['id'] for c in classes if c['conversionRight'] == 'elect_common')
    profiles = {}
    for flags in product((False, True), repeat=len(eligible)):
        converted = frozenset(k for k, flag in zip(eligible, flags) if flag)
        profiles[converted] = reference_payout(classes, proceeds, converted)
    stable = []
    for converted, payout in profiles.items():
        def switched(key):
            return profiles[converted ^ {key}][key]
        if all((switched(k) < payout[k]) if k in converted else (switched(k) <= payout[k]) for k in eligible):
            stable.append(converted)
    if not stable or any(profiles[s] != profiles[stable[0]] for s in stable):
        return None, stable
    return profiles[stable[0]], stable


P_TERMS = [(invested, cap) for invested in (1, 3) for cap in (1_000_000, 1_500_000, 2_000_000)]


def stacks():
    """One common share; one participating class (claim 1 or 3 at 1x, cap 1x/1.5x/2x so caps 1, 2, 3, 4 (4.5 half
    to even) and 6, 1-2 shares, may or may not elect common); one non-participating class that may elect common
    (claim 0, 1 or 3, 1-2 shares); each preferred class senior (0) or junior (1)."""
    for (p_inv, p_cap), p_shares, p_rank, p_right, n_inv, n_shares, n_rank in product(
            P_TERMS, (1, 2), (0, 1), ('never', 'elect_common'), (0, 1, 3), (1, 2), (0, 1)):
        yield [common(),
               pref('p', kind='participating', shares=p_shares, invested=p_inv, cap=p_cap, seniority=p_rank,
                    right=p_right),
               pref('n', shares=n_shares, invested=n_inv, seniority=n_rank, right='elect_common')]


class CappedConvertibleEnumeration(unittest.TestCase):
    def test_reference_reproduces_hand_values(self):
        # Hand values before the enumeration relies on the reference. Participating 1x on 2 with a 1.5x cap (3),
        # 1 share; common 1 share; proceeds 10: p takes 2, then 1 more to its cap of 3, common takes 7.
        classes = [common(), pref('p', kind='participating', invested=2, cap=1_500_000)]
        self.assertEqual(reference(classes, 10)[0], {'common': F(7), 'p': F(3)})
        # Invested 3 at 1.5x: cap 4.5 rounds half to even to 4. Proceeds 4: p 3 + 1/2 (below the cap), common 1/2;
        # proceeds 5 reach the cap exactly (p 4, common 1); proceeds 6 hold p at 4 (common 2).
        classes = [common(), pref('p', kind='participating', invested=3, cap=1_500_000)]
        self.assertEqual(reference(classes, 4)[0], {'common': F(1, 2), 'p': F(7, 2)})
        self.assertEqual(reference(classes, 5)[0], {'common': F(1), 'p': F(4)})
        self.assertEqual(reference(classes, 6)[0], {'common': F(2), 'p': F(4)})
        # Non-participating 1x on 3, 1 share, may convert, beside 1 common share: converts iff proceeds/2 > 3.
        classes = [common(), pref('n', invested=3, right='elect_common')]
        self.assertEqual(reference(classes, 6), ({'common': F(3), 'n': F(3)}, [frozenset()]))
        self.assertEqual(reference(classes, 7), ({'common': F(7, 2), 'n': F(7, 2)}, [frozenset({'n'})]))

    def test_whole_unit_allocation_over_capped_and_convertible_stacks(self):
        scenarios = refused = fractional = id_ties = converted = capped = 0
        for index, classes in enumerate(stacks()):
            for proceeds in range(13):
                expected, stable = reference(classes, proceeds)
                ordered = classes[::-1] if (index + proceeds) % 2 else classes
                scenarios += 1
                with self.subTest(classes=classes, proceeds=proceeds):
                    if expected is None:
                        refused += 1
                        with self.assertRaises(NumericalError) as caught:
                            run(ordered, proceeds)
                        self.assertEqual(caught.exception.args[0], 'NO_UNIQUE_STABLE_ELECTION_PAYOUT')
                        continue
                    result = run(ordered, proceeds)
                    units = closest_whole_units(expected)
                    self.assertEqual(exact(result), expected)
                    self.assertEqual(whole(result), units)
                    if len(stable) == 1:
                        labels = field(result, 'election')
                        for key in ('p', 'n'):
                            if key in stable[0]:
                                self.assertEqual(labels[key], 'converted_common')
                            else:
                                self.assertEqual(labels[key], 'preference')
                part = {k: v - v.numerator // v.denominator for k, v in expected.items()}
                up = {k: units[k] - expected[k].numerator // expected[k].denominator for k in units}
                fractional += any(part.values())
                id_ties += any(part[a] and part[a] == part[b] and up[a] != up[b] for a in part for b in part)
                converted += bool(stable[0])
                p = next(c for c in classes if c['id'] == 'p')
                capped += 'p' not in stable[0] and expected['p'] == terms(p)[1] and terms(p)[1] > terms(p)[0]
        # Pins the domain so a change to the stacks or the reference that stops exercising caps, conversions or
        # rounding is visible: counts are from the reference, not the engine.
        self.assertEqual((scenarios, refused, fractional, id_ties, converted, capped),
                         EXPECTED_COUNTS)


# scenarios, refused, fractional, id-tie decided, some class converted, participating class held at its cap
EXPECTED_COUNTS = (7488, 0, 3636, 1680, 4256, 1700)


if __name__ == '__main__':
    unittest.main()
