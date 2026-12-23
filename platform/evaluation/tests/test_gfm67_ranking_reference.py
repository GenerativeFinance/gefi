"""S10-T11 (GF-M67, #179): tie, missing-factor and reproducible weight-policy acceptance.

The unchanged producer ``multifactor-ranking-1.0.0`` is read back against the
independent exact reference ``gfm67_ranking_reference`` (Fraction weights,
exact winsorisation, z-scores as rational multiples of square roots). Tests
named ``characterise`` pin current producer behaviour that the declaration
does not state or that departs from the exact reference; they are findings for
the GF-M67 owner, not endorsements.
"""
from copy import deepcopy
from fractions import Fraction
import json
import math
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking import VERSION, multifactor_ranking
from gfm67_ranking_reference import compare, reference

PLATFORM = Path(__file__).resolve().parents[2]
AS_OF = "2027-03-01"


def obs(sec, factor, value, published="2027-02-15", period="2026-12-31", source=None):
    return {"securityId": sec, "factor": factor, "value": value, "periodEnd": period, "publishedDate": published,
            "sourceId": source or f"filing-{sec}-{factor}-{published}"}


def make(values, factors, sectors=None, **policy):
    """values: {security: {factor: decimal string}}; factors: [(id, direction, weight)]."""
    pol = {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore",
           "sectorNeutral": False, "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights",
           "maxObservationAgeDays": 365}
    pol.update(policy)
    return {"asOfDate": AS_OF,
            "universe": [{"id": s, "sector": (sectors or {}).get(s, "all"), "eligibleFrom": "2020-01-01", "eligibleTo": None}
                         for s in values],
            "factors": [{"id": f, "direction": d, "weight": w} for f, d, w in factors],
            "weightsApprovedBy": "research-committee-2027-02", "policy": pol,
            "observations": [obs(s, f, v) for s, row in values.items() for f, v in row.items()],
            "evaluation": None, "requestedAssurance": "none"}


TWO = [("value", "higher_better", "0.5"), ("momentum", "lower_better", "0.5")]
THREE = [("f1", "higher_better", "0.1"), ("f2", "higher_better", "0.2"), ("f3", "lower_better", "0.7")]


def aligned():
    """value 1..5 higher-better and momentum 5..1 lower-better: both z = (i-3)/sqrt2, so score E = sqrt2."""
    return make({s: {"value": str(i + 1), "momentum": str(5 - i)} for i, s in enumerate("ABCDE")}, TWO)


def three_factor():
    return make({"A": {"f1": "1", "f2": "4", "f3": "2"}, "B": {"f1": "2", "f2": "1"}, "C": {"f2": "3", "f3": "5"},
                 "D": {"f1": "5", "f2": "2", "f3": "1"}, "E": {"f1": "3", "f2": "5", "f3": "3"}}, THREE)


def code(c):
    try:
        multifactor_ranking(c)
    except NumericalError as error:
        return str(error).split(":")[0]
    return None


def dumps(out):
    return json.dumps(out, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


class ReferenceAgreementTests(unittest.TestCase):
    def agree(self, c):
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        return out

    def test_hand_derived_aligned_scores_are_exact(self):
        ref = reference(aligned())
        self.assertEqual(ref["rows"]["E"]["exact"], {2: Fraction(1)})          # sqrt2
        self.assertEqual(ref["rows"]["D"]["exact"], {2: Fraction(1, 2)})       # 1/sqrt2
        self.assertEqual(ref["rows"]["C"]["exact"], {})                        # 0
        self.assertEqual(ref["rankedOrder"], ["E", "D", "C", "B", "A"])
        out = self.agree(aligned())
        self.assertEqual([r["rank"] for r in out["ranking"]], [1, 2, 3, 4, 5])
        self.assertEqual(out["tieGroups"], [])

    def test_declaration_example_sector_neutral_and_winsorised_agree(self):
        example = json.loads((PLATFORM / "services/quant-engine/declarations" / f"{VERSION}-example.json").read_bytes())["input"]
        example["evaluation"] = None
        self.agree(example)
        c = aligned(); c["policy"]["sectorNeutral"] = True
        for u in c["universe"]:
            u["sector"] = "tech" if u["id"] in "AB" else "energy"
        self.agree(c)
        c = aligned(); c["observations"][4]["value"] = "1000"; c["policy"]["winsorizeUpperQuantile"] = "0.75"
        out = self.agree(c)
        self.assertEqual(out["tieGroups"], [])
        c["policy"]["winsorizeLowerQuantile"] = "0.25"
        self.agree(c)

    def test_seeded_random_fixtures_agree_except_binary64_split_ties(self):
        """Over 400 seeded fixtures, weights, coverage, exclusions and scores always agree; the only
        departures are exact reference ties that binary64 arithmetic splits by at most a few ulps."""
        rng = random.Random(179)
        split = 0
        for _ in range(400):
            factors = rng.choice([THREE, TWO, [("a", "higher_better", "0.3"), ("b", "lower_better", "0.3"),
                                               ("c", "higher_better", "0.4")]])
            secs = [f"S{i:02d}" for i in range(rng.randint(3, 8))]
            values = {s: {f: str(rng.randint(-3, 3)) for f, _, _ in factors if rng.random() > 0.15} for s in secs}
            c = make(values, factors, sectors={s: rng.choice("xy") for s in secs},
                     sectorNeutral=rng.random() < 0.3, missingPolicy=rng.choice(["renormalize_available_weights", "exclude_security"]),
                     winsorizeLowerQuantile=rng.choice(["0", "0.1"]), winsorizeUpperQuantile=rng.choice(["1", "0.9"]))
            try:
                out = multifactor_ranking(deepcopy(c))
            except NumericalError as error:
                self.assertIn(str(error).split(":")[0], {"INSUFFICIENT_RANKED_SECURITIES"})
                continue
            ref = reference(c)
            rank_only = [p for p in compare(out, ref)
                         if not p.startswith(("rankedOrder", "tieGroups", "ranking rows")) and ": rank " not in p]
            self.assertEqual(rank_only, [])
            if out["tieGroups"] != ref["tieGroups"]:
                split += 1
                scores = {r["id"]: r["score"] for r in out["ranking"]}
                for group in ref["tieGroups"]:
                    spread = max(scores[s] for s in group) - min(scores[s] for s in group)
                    self.assertLessEqual(spread, 8 * math.ulp(max(1.0, max(abs(scores[s]) for s in group))))
                # binary64 never invents a tie the exact reference lacks in these integer fixtures
                for group in out["tieGroups"]:
                    self.assertTrue(any(set(group) <= set(g) for g in ref["tieGroups"]), group)
        self.assertGreater(split, 0)  # FINDING: exact ties are split in a measurable share of fixtures


class MissingFactorTests(unittest.TestCase):
    def test_renormalise_gives_exact_available_weight_ratios(self):
        c = three_factor()
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        rows = {r["id"]: r for r in out["ranking"]}
        ew = lambda sec: {f: Fraction(int(w["numerator"]), int(w["denominator"])) for f, w in rows[sec]["effectiveWeights"].items()}
        self.assertEqual(ew("B"), {"f1": Fraction(1, 3), "f2": Fraction(2, 3)})   # 0.1/0.3, 0.2/0.3
        self.assertEqual(ew("C"), {"f2": Fraction(2, 9), "f3": Fraction(7, 9)})   # 0.2/0.9, 0.7/0.9
        self.assertEqual(ew("A"), {"f1": Fraction(1, 10), "f2": Fraction(1, 5), "f3": Fraction(7, 10)})
        self.assertEqual(rows["B"]["effectiveWeights"]["f1"], {"numerator": "1", "denominator": "3"})
        self.assertEqual(rows["B"]["coverage"], {"available": 2, "required": 3})

    def test_exclude_security_drops_incomplete_rows_but_they_still_shape_zscores(self):
        c = three_factor(); c["policy"]["missingPolicy"] = "exclude_security"
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["excluded"], [{"id": "B", "reason": "insufficient_factor_coverage", "availableFactors": ["f1", "f2"]},
                                           {"id": "C", "reason": "insufficient_factor_coverage", "availableFactors": ["f2", "f3"]}])
        self.assertEqual(out["coverage"]["ranked"], 3)
        # Declared order: B and C still enter the f2 normalisation (count 5), so A's score differs from a universe without them.
        self.assertEqual([n["count"] for n in out["normalisation"]], [4, 5, 4])
        alone = make({"A": {"f1": "1", "f2": "4", "f3": "2"}, "D": {"f1": "5", "f2": "2", "f3": "1"},
                      "E": {"f1": "3", "f2": "5", "f3": "3"}}, THREE)
        self.assertNotEqual({r["id"]: r["score"] for r in multifactor_ranking(alone)["ranking"]},
                            {r["id"]: r["score"] for r in out["ranking"]})

    def test_all_factors_missing_is_excluded_under_both_policies(self):
        for policy in ("renormalize_available_weights", "exclude_security"):
            c = aligned(); c["policy"]["missingPolicy"] = policy
            c["observations"] = [o for o in c["observations"] if o["securityId"] != "B"]
            out = multifactor_ranking(deepcopy(c))
            self.assertEqual(compare(out, reference(c)), [])
            self.assertEqual(out["excluded"], [{"id": "B", "reason": "insufficient_factor_coverage", "availableFactors": []}])

    def test_characterise_only_zero_weight_factors_available(self):
        """Characterisation ZERO_WEIGHT_ONLY_EXCLUDED_NOT_REFUSED: a security whose only visible factors carry weight 0
        is excluded (never refused, never ranked with an undefined 0/0 renormalisation)."""
        factors = [("value", "higher_better", "1"), ("momentum", "lower_better", "0")]
        c = aligned(); c["factors"] = [{"id": f, "direction": d, "weight": w} for f, d, w in factors]
        c["observations"] = [o for o in c["observations"] if not (o["securityId"] == "B" and o["factor"] == "value")]
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["excluded"], [{"id": "B", "reason": "zero_weight_on_available_factors"}])
        c["policy"]["missingPolicy"] = "exclude_security"
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["excluded"], [{"id": "B", "reason": "insufficient_factor_coverage", "availableFactors": ["momentum"]}])
        # Every security left with zero weight only: refused as a whole run.
        c["policy"]["missingPolicy"] = "renormalize_available_weights"
        c["observations"] = [o for o in c["observations"] if o["factor"] == "momentum"]
        self.assertEqual(code(c), "INSUFFICIENT_RANKED_SECURITIES")

    def test_characterise_zero_weight_factor_still_counts_for_coverage(self):
        """Under exclude_security a missing weight-0 factor excludes the security even though it cannot change its score."""
        c = aligned()
        c["factors"][0]["weight"], c["factors"][1]["weight"] = "1", "0"
        c["observations"] = [o for o in c["observations"] if not (o["securityId"] == "B" and o["factor"] == "momentum")]
        c["policy"]["missingPolicy"] = "exclude_security"
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["excluded"][0]["id"], "B")
        c["policy"]["missingPolicy"] = "renormalize_available_weights"
        self.assertEqual(multifactor_ranking(c)["coverage"]["ranked"], 5)

    def test_minimum_factor_coverage(self):
        c = three_factor(); c["policy"]["minimumFactorCoverage"] = 3
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual([e["id"] for e in out["excluded"]], ["B", "C"])
        c["policy"]["minimumFactorCoverage"] = 4
        self.assertEqual(code(c), "INVALID_INTEGER")


class TieTests(unittest.TestCase):
    def test_competition_ranks_1224_and_tie_groups(self):
        c = make({"A": {"v": "4"}, "B": {"v": "2"}, "C": {"v": "2"}, "D": {"v": "1"}}, [("v", "higher_better", "1")])
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual([(r["id"], r["rank"]) for r in out["ranking"]], [("A", 1), ("B", 2), ("C", 2), ("D", 4)])
        self.assertEqual(out["tieGroups"], [["B", "C"]])
        self.assertEqual(out["rankedOrder"], ["A", "B", "C", "D"])

    def test_cross_factor_exact_tie(self):
        """Columns are permutations of one multiset, so z maps coincide: B=(2,3) and C=(3,2) tie exactly."""
        c = make({"A": {"x": "1", "y": "4"}, "B": {"x": "2", "y": "3"}, "C": {"x": "3", "y": "2"}, "D": {"x": "4", "y": "1"}},
                 [("x", "higher_better", "0.5"), ("y", "higher_better", "0.5")])
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["tieGroups"], [["A", "B", "C", "D"]])
        c["factors"][0]["weight"], c["factors"][1]["weight"] = "0.7", "0.3"
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["tieGroups"], [])

    def tie_fixture(self):
        """x and y columns are the same multiset, so z maps coincide and swapped pairs tie: A/H, B/C, D/E,
        and G (x only) ties G2 (y only) after renormalisation."""
        return make({"A": {"x": "1", "y": "4"}, "B": {"x": "2", "y": "6"}, "C": {"x": "6", "y": "2"}, "H": {"x": "4", "y": "1"},
                     "D": {"x": "5", "y": "5"}, "E": {"x": "5", "y": "5"}, "F": {"x": "0", "y": "0"},
                     "G": {"x": "2"}, "G2": {"y": "2"}},
                    [("x", "higher_better", "0.5"), ("y", "higher_better", "0.5")])

    def test_ranks_and_tie_groups_invariant_under_permutation_and_relabelling(self):
        base = self.tie_fixture()
        expected = multifactor_ranking(deepcopy(base))
        self.assertEqual(compare(expected, reference(base)), [])
        self.assertEqual(expected["tieGroups"], [["D", "E"], ["B", "C"], ["A", "H"], ["G", "G2"]])
        ranks = {r["id"]: r["rank"] for r in expected["ranking"]}
        scores = {r["id"]: r["score"] for r in expected["ranking"]}
        for seed in range(8):
            rng = random.Random(seed)
            c = deepcopy(base)
            rng.shuffle(c["observations"]); rng.shuffle(c["universe"]); rng.shuffle(c["factors"])
            labels = [f"Q{n}" for n in rng.sample(range(100, 1000), len(ranks))]
            rename = dict(zip(sorted(ranks), labels))
            for u in c["universe"]:
                u["id"] = rename[u["id"]]
            for o in c["observations"]:
                o["securityId"] = rename[o["securityId"]]
            out = multifactor_ranking(deepcopy(c))
            self.assertEqual(compare(out, reference(c)), [], seed)
            self.assertEqual({r["id"]: r["rank"] for r in out["ranking"]}, {rename[s]: k for s, k in ranks.items()}, seed)
            self.assertEqual({r["id"]: r["score"] for r in out["ranking"]}, {rename[s]: v for s, v in scores.items()}, seed)
            self.assertEqual({frozenset(g) for g in out["tieGroups"]},
                             {frozenset(rename[s] for s in g) for g in expected["tieGroups"]}, seed)

    def test_characterise_binary64_splits_exact_tie_and_depends_on_location_shift(self):
        """FINDING: perfectly offsetting factors x=(0,1,0), y=(1,0,1) give every security an exact score of 0,
        but binary64 rounding of the mean 1/3 ranks B first (1.1e-16) and A, C second (5.6e-17).
        Shifting both columns by +10, which z-scoring must erase, restores the three-way tie."""
        factors = [("x", "higher_better", "0.5"), ("y", "higher_better", "0.5")]
        c = make({"A": {"x": "0", "y": "1"}, "B": {"x": "1", "y": "0"}, "C": {"x": "0", "y": "1"}}, factors)
        ref = reference(c)
        self.assertEqual({s: r["exact"] for s, r in ref["rows"].items()}, {"A": {}, "B": {}, "C": {}})
        self.assertEqual(ref["tieGroups"], [["A", "B", "C"]])
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual([(r["id"], r["rank"]) for r in out["ranking"]], [("B", 1), ("A", 2), ("C", 2)])
        self.assertEqual(out["tieGroups"], [["A", "C"]])
        self.assertTrue(all(0 < r["score"] < 1e-15 for r in out["ranking"]))
        self.assertIn("A: rank 2 != 1", compare(out, ref))
        shifted = make({"A": {"x": "10", "y": "11"}, "B": {"x": "11", "y": "10"}, "C": {"x": "10", "y": "11"}}, factors)
        out = multifactor_ranking(shifted)
        self.assertEqual(compare(out, reference(shifted)), [])
        self.assertEqual(out["tieGroups"], [["A", "B", "C"]])
        # Same defect with non-zero scores: x=1..4, y=4..1 (x+y=5) plus E=(9,9) is an exact four-way tie
        # that binary64 reports as two groups; without E (mean 2.5, dyadic) the tie survives.
        values = {s: {"x": str(i + 1), "y": str(4 - i)} for i, s in enumerate("ABCD")}
        four = make(values, factors)
        self.assertEqual(multifactor_ranking(four)["tieGroups"], [["A", "B", "C", "D"]])
        five = make(dict(values, E={"x": "9", "y": "9"}), factors)
        self.assertEqual(reference(five)["tieGroups"], [["A", "B", "C", "D"]])
        self.assertEqual(multifactor_ranking(five)["tieGroups"], [["A", "D"], ["B", "C"]])

    def test_characterise_near_tie_below_binary64_resolution_collapses(self):
        """FINDING (declared as binary64 conversion): inputs accept 12 fractional digits, but 999999.999999999999
        and 1000000 are the same binary64 value, so two exactly ordered securities are reported as tied."""
        one = [("v", "higher_better", "1")]
        c = make({"A": {"v": "1000000"}, "B": {"v": "999999.999999999999"}, "C": {"v": "3"}, "D": {"v": "4"}}, one)
        ref = reference(c)
        self.assertEqual(ref["ranks"], {"A": 1, "B": 2, "D": 3, "C": 4})
        self.assertEqual(ref["tieGroups"], [])
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual([(r["id"], r["rank"]) for r in out["ranking"]], [("A", 1), ("B", 1), ("D", 3), ("C", 4)])
        self.assertEqual(out["tieGroups"], [["A", "B"]])
        self.assertIn("B: rank 1 != 2", compare(out, ref))
        c["observations"][1]["value"] = "999999.9999"  # above binary64 resolution at 1e6 (~1.2e-10)
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["tieGroups"], [])


class WeightPolicyTests(unittest.TestCase):
    def with_weights(self, *weights):
        c = three_factor()
        for f, w in zip(c["factors"], weights):
            f["weight"] = w
        return c

    def test_exact_decimal_weights_accepted(self):
        c = self.with_weights("0.1", "0.2", "0.7")
        self.assertEqual(compare(multifactor_ranking(deepcopy(c)), reference(c)), [])
        c = self.with_weights("0.3333", "0.3333", "0.3334")
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        rows = {r["id"]: r for r in out["ranking"]}
        self.assertEqual(rows["A"]["effectiveWeights"]["f3"], {"numerator": "1667", "denominator": "5000"})
        self.assertEqual(rows["B"]["effectiveWeights"]["f1"], {"numerator": "1", "denominator": "2"})
        self.assertIsNone(code(self.with_weights("0.333333333333", "0.333333333333", "0.333333333334")))

    def test_non_normalised_negative_and_unrepresentable_weights_refused(self):
        self.assertEqual(code(self.with_weights("0.3333", "0.3333", "0.3333")), "WEIGHTS_NOT_NORMALISED")
        self.assertEqual(code(self.with_weights("0.333333333333", "0.333333333333", "0.333333333333")), "WEIGHTS_NOT_NORMALISED")
        self.assertEqual(code(self.with_weights("1.5", "-0.5", "0")), "FACTOR_DOMAIN")  # sums to 1, still refused
        self.assertEqual(code(self.with_weights("0.1", "0.2", "0.7000000000001")), "INVALID_DECIMAL")  # 13 dp: 1/3 never expressible

    def test_characterise_float_and_non_string_weights_refused(self):
        """Weights must be decimal strings: 0.1+0.2+0.7 as binary64 floats is 1.0 in Python, but the producer
        refuses the floats as INVALID_DECIMAL rather than accepting a float sum."""
        self.assertEqual(0.1 + 0.2 + 0.7, 1.0)
        self.assertEqual(code(self.with_weights(0.1, 0.2, 0.7)), "INVALID_DECIMAL")
        self.assertEqual(code(self.with_weights("0.1", "0.2", 0.7)), "INVALID_DECIMAL")
        self.assertEqual(code(self.with_weights(1, 0, 0)), "INVALID_DECIMAL")
        self.assertEqual(code(self.with_weights(True, "0", "0")), "INVALID_DECIMAL")

    def test_weights_approver_required(self):
        c = three_factor(); del c["weightsApprovedBy"]
        self.assertEqual(code(c), "INPUT_FIELDS")
        for bad in ("", None, "has space", 7):
            c = three_factor(); c["weightsApprovedBy"] = bad
            self.assertEqual(code(c), "INVALID_ID", bad)

    def test_characterise_weights_approver_is_not_verified(self):
        """Any identifier-shaped string is accepted; it only reaches the output via the input echo and hash."""
        a, b = three_factor(), three_factor()
        b["weightsApprovedBy"] = "x"
        oa, ob = multifactor_ranking(a), multifactor_ranking(b)
        self.assertNotEqual(oa["configurationSha256"], ob["configurationSha256"])
        for key in ("ranking", "rankedOrder", "tieGroups", "excluded"):
            self.assertEqual(oa[key], ob[key])
        self.assertNotIn("x", json.dumps({k: v for k, v in ob.items() if k != "input"}).split('"'))

    def test_identical_inputs_give_byte_identical_output(self):
        c = three_factor()
        first, second = dumps(multifactor_ranking(deepcopy(c))), dumps(multifactor_ranking(deepcopy(c)))
        self.assertEqual(first, second)
        self.assertEqual(dumps(multifactor_ranking(json.loads(json.dumps(c)))), first)

    def test_characterise_row_order_changes_only_hash_and_echo(self):
        c = three_factor()
        p = deepcopy(c); p["observations"].reverse(); p["universe"].reverse()
        oc, op = multifactor_ranking(c), multifactor_ranking(p)
        self.assertNotEqual(oc["configurationSha256"], op["configurationSha256"])
        strip = lambda o: dumps({k: v for k, v in o.items() if k not in ("input", "configurationSha256")})
        self.assertEqual(strip(oc), strip(op))
        q = deepcopy(c); q["factors"][0]["weight"] = "0.10"  # same exact weight, different spelling
        oq = multifactor_ranking(q)
        self.assertNotEqual(oq["configurationSha256"], oc["configurationSha256"])
        self.assertEqual(strip(oq), strip(oc))


class AdversarialTests(unittest.TestCase):
    def test_non_finite_and_out_of_range_values_refused(self):
        for bad, expected in (("NaN", "INVALID_DECIMAL"), ("Infinity", "INVALID_DECIMAL"), ("-inf", "INVALID_DECIMAL"),
                              ("1e3", "INVALID_DECIMAL"), (float("nan"), "INVALID_JSON_INPUT"),
                              (float("inf"), "INVALID_JSON_INPUT"), (1.0, "INVALID_DECIMAL"), ("1000001", "DECIMAL_RANGE")):
            c = aligned(); c["observations"][0]["value"] = bad
            self.assertEqual(code(c), expected, bad)

    def test_duplicates_and_unknown_factor_refused(self):
        c = aligned(); c["universe"].append(dict(c["universe"][0]))
        self.assertEqual(code(c), "DUPLICATE_ID")
        c = aligned(); c["observations"].append(dict(c["observations"][0], value="9", sourceId="other"))
        self.assertEqual(code(c), "AMBIGUOUS_OBSERVATION")
        c = aligned(); c["factors"].append(dict(c["factors"][0], weight="0"))
        self.assertEqual(code(c), "FACTOR_DOMAIN")
        c = aligned(); c["observations"][0]["factor"] = "quality"
        self.assertEqual(code(c), "UNKNOWN_FACTOR")

    def test_look_ahead_observation_ignored_and_counted(self):
        c = aligned()
        c["observations"].append(obs("A", "value", "100", published="2027-03-02"))
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["coverage"]["lookAheadObservationsExcluded"], 1)
        self.assertEqual(out["ranking"], multifactor_ranking(aligned())["ranking"])
        c["observations"][-1]["publishedDate"] = AS_OF  # published on the as-of date is visible
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        rows = {r["id"]: r for r in out["ranking"]}
        self.assertEqual(rows["A"]["sources"]["value"], "filing-A-value-2027-03-02")
        c = aligned(); c["observations"].append(obs("B", "value", "7", published="2025-01-01", period="2024-12-31"))
        out = multifactor_ranking(deepcopy(c))
        self.assertEqual(compare(out, reference(c)), [])
        self.assertEqual(out["coverage"]["staleObservationsExcluded"], 1)

    def test_characterise_observations_for_unknown_securities_silently_ignored(self):
        """FINDING: observations whose securityId is absent from the universe (including "") are dropped without a
        count or error, unlike look-ahead/stale observations, and securityId is never identifier-checked."""
        for sec in ("ZZZ", ""):
            c = aligned(); c["observations"].append(obs(sec, "value", "3", source="filing-x"))
            out = multifactor_ranking(deepcopy(c))
            self.assertEqual(compare(out, reference(c)), [])
            self.assertEqual(out["coverage"], {"ranked": 5, "universe": 5, "lookAheadObservationsExcluded": 0,
                                               "staleObservationsExcluded": 0})

    def test_characterise_non_string_security_id_escapes_numerical_error(self):
        """FINDING: the declared schema types securityId/factor as strings, but at runtime a list escapes as
        TypeError rather than a NumericalError refusal."""
        for field in ("securityId", "factor"):
            c = aligned(); c["observations"][0][field] = ["A"]
            with self.assertRaises(TypeError):
                multifactor_ranking(c)


class NegativeControlTests(unittest.TestCase):
    def setUp(self):
        self.c = three_factor()
        self.out = multifactor_ranking(deepcopy(self.c))
        self.ref = reference(self.c)
        self.assertEqual(compare(self.out, self.ref), [])

    def corrupt(self, mutate):
        bad = deepcopy(self.out)
        mutate(bad)
        problems = compare(bad, self.ref)
        self.assertTrue(problems)
        return problems

    def test_corrupted_rank_weight_tie_score_and_row_detected(self):
        self.corrupt(lambda o: o["ranking"][2].__setitem__("rank", o["ranking"][2]["rank"] + 1))
        self.corrupt(lambda o: o["ranking"][0]["effectiveWeights"].__setitem__(
            next(iter(o["ranking"][0]["effectiveWeights"])), {"numerator": "1", "denominator": "2"}))
        self.corrupt(lambda o: o["ranking"][0]["effectiveWeights"].__setitem__(
            next(iter(o["ranking"][0]["effectiveWeights"])), {"numerator": "2", "denominator": "20"}))  # unreduced
        self.corrupt(lambda o: o.__setitem__("tieGroups", [o["rankedOrder"][:2]]))
        self.corrupt(lambda o: o["ranking"][1].__setitem__("score", o["ranking"][1]["score"] + 1e-9))
        self.corrupt(lambda o: o["ranking"][1]["contributions"].__setitem__("f2", 0.0))
        self.corrupt(lambda o: o["ranking"].pop())
        self.corrupt(lambda o: o["rankedOrder"].reverse())
        self.corrupt(lambda o: o["coverage"].__setitem__("lookAheadObservationsExcluded", 1))

    def test_reference_rejects_unnormalised_weights_independently(self):
        c = three_factor(); c["factors"][2]["weight"] = "0.6"
        with self.assertRaises(ValueError):
            reference(c)


if __name__ == "__main__":
    unittest.main()
