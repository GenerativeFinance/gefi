"""#1243: the three GF-M35 waterfall-1.0.0 faults that escaped every test after #1206.

Expectations are hand values, not engine output. Standard library only.

1. Tier share approximated with ``Fraction.limit_denominator(10**6)``: caught below by a single tier whose
   claim ratio has a denominator above 10^6.
2. ``chosen = min(stable)`` changed to ``max``: recorded as equivalent on the domain checked. distribute_waterfall
   only reaches that line when every stable election pays the same, and the label could then differ only if two
   or more elections were stable. An exhaustive enumeration of 106,496 stacks (common 1-2 shares; two eligible
   preferred classes, each non-participating or participating with cap = claim .. claim+2, 1-2 shares, claims
   0-3, seniority 0-1; proceeds 0-12) found at most one stable election in every stack, and a 200,000-stack
   random search over up to three eligible classes found none with two. The test below pins the label where
   exactly one election is stable. This is evidence on a bounded domain, not a proof.
3. Cap test ``>=`` changed to ``>``: equivalent. At equality the class's pro-rata share of the remainder is
   exactly its cap gap. Under ``>`` it is either paid that share in the final pro-rata step (the same amount),
   or another class is capped first, which raises the per-share level of the next round strictly above the gap,
   so it is capped then. Water-filling levels only rise between rounds, so a class capped in any round is
   capped in the unique final allocation and both orders reach the same payouts. The boundary case below
   passes under both comparisons; it documents the boundary, it does not detect the fault.
"""
from fractions import Fraction as F
import unittest

from test_waterfall_rounding_regressions import common, exact, field, pref, run, whole


class EscapedWaterfallFaults(unittest.TestCase):
    def test_tier_share_keeps_a_claim_ratio_denominator_above_10_6(self):
        # One senior tier: claims 1 and 1,000,002 (total 1,000,003, prime to both); proceeds 500,000 < claim.
        classes = [common(), pref('a', invested=1), pref('b', invested=1_000_002)]
        result = run(classes, 500_000)
        self.assertEqual(field(result, 'preferenceClaimMinor'), {'a': '1', 'b': '1000002', 'common': '0'})
        self.assertEqual(exact(result), {'a': F(500_000, 1_000_003), 'b': F(500_000 * 1_000_002, 1_000_003),
                                         'common': F(0)})
        # a = 0.4999985..., b = 499,999.5000015...: the one spare unit goes to b's larger remainder.
        self.assertEqual(whole(result), {'a': 0, 'b': 500_000, 'common': 0})

    def test_the_single_stable_election_is_labelled(self):
        # Non-participating 1x on 100 with 1 share beside 1 common share: convert iff proceeds / 2 > 100.
        for proceeds, election in [(200, 'preference'), (202, 'converted_common'), (150, 'preference')]:
            with self.subTest(proceeds=proceeds):
                result = run([common(), pref('p', invested=100, right='elect_common')], proceeds)
                self.assertEqual(field(result, 'election')['p'], election)
                expected = {'p': F(proceeds, 2), 'common': F(proceeds, 2)} if election == 'converted_common' \
                    else {'p': F(min(proceeds, 100)), 'common': F(max(0, proceeds - 100))}
                self.assertEqual(exact(result), expected)

    def test_cap_boundary_where_the_pro_rata_share_equals_the_cap_gap(self):
        # Participating 1x on 100 with a 2x cap (200) and 1 share, beside 1 common share. After the 100
        # preference, proceeds 300 leave 200; the pro-rata share 100 equals the cap gap 100 exactly.
        classes = [common(), pref('p', kind='participating', invested=100, cap=2_000_000)]
        result = run(classes, 300)
        self.assertEqual(exact(result), {'p': F(200), 'common': F(100)})
        result = run(classes, 302)  # one unit past the boundary: p stays at its cap
        self.assertEqual(exact(result), {'p': F(200), 'common': F(102)})


if __name__ == '__main__':
    unittest.main()
