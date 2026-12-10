"""Check disclosure time, terminal quarantine and exact GF-M61 scores."""

from copy import deepcopy
from fractions import Fraction
import json
import unittest

import merger_availability_replay as replay


class MergerAvailabilityReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = replay.load_protocol()
        cls.retained = json.loads(replay.RESULT.read_bytes())
        cls.cases = {case["id"]: case for case in cls.protocol["deals"]}

    def test_full_replay_retains_unscored_deals(self):
        observed = replay.verify(self.protocol, self.retained)
        self.assertEqual(observed["measured"], self.protocol["criteria"])
        self.assertEqual(observed["empiricalStatus"], "not_run")
        rows = observed["deals"]
        self.assertEqual({row["cohort"] for row in rows.values()}, {"completed", "withdrawn", "repriced", "delayed"})
        self.assertEqual(rows["delayed-unresolved"]["unscoredReason"], "terminal_label_after_evaluation_cutoff")
        self.assertIsNotNone(rows["delayed-unresolved"]["signal"])
        self.assertEqual(rows["pre-public-announcement"]["unscoredReason"], "no_signal_at_cutoff")
        self.assertIsNone(rows["pre-public-announcement"]["signal"])

    def test_publication_date_selects_terms_on_both_sides_of_the_boundary(self):
        for name, terms_id in (("repriced-completed", "v2"), ("repriced-withdrawn", "v1")):
            with self.subTest(case=name):
                deal = self.cases[name]
                config, reason = replay.feature_input(self.protocol, deal)
                self.assertIsNone(reason)
                self.assertEqual(config["termsVersions"][-1]["id"], terms_id)
                self.assertTrue(all(row["publishedDate"] <= deal["cutoff"] for row in config["termsVersions"]))
        delayed, _ = replay.feature_input(self.protocol, self.cases["delayed-completed"])
        self.assertEqual(delayed["expectedCloseDate"], "2027-07-10")
        self.assertEqual(delayed["events"][-1]["date"], "2027-03-18")

    def test_future_terminal_and_announcement_values_never_reach_signal_input(self):
        for name, deal in self.cases.items():
            with self.subTest(case=name):
                normal = replay.feature_input(self.protocol, deal)
                alternate = replay.feature_input(self.protocol, replay.perturb_unavailable(deal))
                self.assertEqual(normal, alternate)
                if normal[0] is not None:
                    self.assertEqual(normal[0]["outcome"], {"status": "pending", "labelDate": None, "sourceId": None})
        early = deepcopy(self.cases["completed"])
        early["terminal"][1:3] = ["2027-01-31", "2027-02-01"]
        self.assertEqual(replay.feature_input(self.protocol, early), (None, "public_resolution_at_cutoff"))

    def test_brier_denominator_and_strictly_prior_baseline(self):
        result = self.retained["brier"]
        self.assertEqual(result["resolvedScored"], 5)
        self.assertEqual(replay.exact(result["suppliedForecastBrier"]), Fraction(219, 1000))
        self.assertEqual(replay.exact(result["walkForwardBrier"]), Fraction(2, 9))
        self.assertEqual({p: replay.exact(value) for p, value in result["fixedSensitivityBrier"].items()}, {
            "0.25": Fraction(29, 80), "0.50": Fraction(1, 4), "0.75": Fraction(21, 80),
        })
        rows = {row["dealId"]: row for row in result["cases"]}
        self.assertEqual(rows["completed"]["labelPublishedDate"], rows["withdrawn"]["forecastDate"])
        self.assertEqual(rows["withdrawn"]["eligibleHistoryDealIds"], [])
        self.assertEqual(rows["delayed-completed"]["eligibleHistoryDealIds"], ["completed"])
        self.assertEqual(replay.exact(rows["delayed-completed"]["walkForwardProbability"]), Fraction(2, 3))

    def test_spread_and_failure_decomposition_are_distinct_from_brier(self):
        row = self.retained["deals"]["repriced-completed"]
        spread, economics = row["signal"]["spread"], row["economics"]
        self.assertEqual(tuple(replay.exact(spread[key]) for key in ("cashPerShare", "stockValuePerShare", "spreadPerShare")),
                         (16, 30, 2))
        self.assertEqual(replay.exact(economics["failureNetPerShare"]), Fraction("-10.54"))
        baseline = economics["baselineSensitivity"]["0.50"]
        self.assertEqual(tuple(replay.exact(baseline[key]) for key in ("weightedFailureHaircut", "discountDrag", "fixedCost", "expectedNetPerShare")),
                         (6, Fraction("0.40"), Fraction("0.20"), Fraction("-4.60")))

    def test_mutated_active_terms_baseline_history_and_missing_rows_are_rejected(self):
        for alter in (
            lambda r: r["deals"]["repriced-withdrawn"]["signal"].update(activeTermsId="v2"),
            lambda r: r["brier"]["cases"][1]["eligibleHistoryDealIds"].append("completed"),
            lambda r: r["deals"].pop("delayed-unresolved"),
        ):
            modified = deepcopy(self.retained)
            alter(modified)
            with self.assertRaises(ValueError):
                replay.verify(self.protocol, modified)
