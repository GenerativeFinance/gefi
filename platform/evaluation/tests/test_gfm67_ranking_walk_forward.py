from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import unittest

from gfm67_ranking_walk_forward import (
    PROTOCOL, audit_ranking, configurations, eligible_filings, independent_ranks, interval,
    verify_spread, windows,
)
from gefi_quant.multifactor_ranking import multifactor_ranking
from synthetic_multifactor_panel import panel


class MultifactorWalkForwardStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # The counted CI checkout is shallow; the CLI additionally checks the original Git object.
        cls.protocol_bytes = PROTOCOL.read_bytes()
        cls.protocol = json.loads(cls.protocol_bytes)
        cls.data = panel(cls.protocol, "development")
        cls.development = list(configurations(cls.protocol, "development", cls.data, "globalWinsor"))

    def test_frozen_windows_are_disjoint_and_ordered(self):
        self.assertEqual(sha256(self.protocol_bytes).hexdigest(),
                         "fca2fefb8b40be9322c6d504d9e81e8bcf8b71c6fd4a96b2a0684898e210920a")
        self.assertEqual(len(windows(self.protocol, "development")), 6)
        self.assertEqual(len(windows(self.protocol, "final")), 12)
        dev = self.protocol["partitions"]["development"]
        fin = self.protocol["partitions"]["final"]
        self.assertNotEqual(dev["seed"], fin["seed"])
        self.assertNotEqual(dev["prefix"], fin["prefix"])
        self.assertLess(dev["windows"][-1]["outcomeEnd"], fin["windows"][0]["cutoff"])
        protocol = deepcopy(self.protocol)
        protocol["partitions"]["development"]["windows"][1]["cutoff"] = dev["windows"][0]["outcomeEnd"]
        with self.assertRaisesRegex(ValueError, "overlapping"):
            windows(protocol, "development")

    def test_late_revision_crosses_exactly_the_required_cutoff(self):
        key = ("DEV-08", "quality")
        first = self.development[0]["config"]
        second = self.development[1]["config"]
        self.assertTrue(eligible_filings(first)[1][key]["sourceId"].endswith("-1"))
        self.assertTrue(eligible_filings(second)[1][key]["sourceId"].endswith("-2"))
        inclusive = dict(first, asOfDate="2027-01-05")
        self.assertTrue(eligible_filings(inclusive)[1][key]["sourceId"].endswith("-2"))

    def test_independent_ranks_check_ties_missing_inputs_and_weights(self):
        initial = self.development[0]["config"]
        changed = self.development[3]["config"]
        rows = independent_ranks(initial)
        self.assertNotIn("DEV-39", rows)
        self.assertEqual(rows["DEV-00"]["rank"], rows["DEV-04"]["rank"])
        self.assertEqual(rows["DEV-38"]["weights"], {"value": Fraction(9, 13), "momentum": Fraction(4, 13)})
        self.assertEqual(independent_ranks(changed)["DEV-38"]["weights"],
                         {"value": Fraction(4, 15), "momentum": Fraction(11, 15)})
        self.assertEqual(audit_ranking(initial, multifactor_ranking(initial)), [])

    def test_tampered_source_rank_and_contribution_are_detected(self):
        config = self.development[0]["config"]
        for field, value in (("sources", {}), ("rank", 100), ("contributions", {"value": 999.0})):
            with self.subTest(field=field):
                ranking = multifactor_ranking(config)
                row = ranking["ranking"][0]
                row[field] = value
                self.assertIn(f"independent rank/source/contribution:{row['id']}", audit_ranking(config, ranking))

    def test_outlier_is_clipped_only_in_declared_variants(self):
        global_winsor = multifactor_ranking(self.development[0]["config"])
        raw = next(configurations(self.protocol, "development", self.data, "globalRaw"))
        global_raw = multifactor_ranking(raw["config"])
        self.assertGreater(sum(row["clippedCount"] for row in global_winsor["normalisation"]), 0)
        self.assertEqual(sum(row["clippedCount"] for row in global_raw["normalisation"]), 0)
        self.assertNotEqual(global_winsor["rankedOrder"], global_raw["rankedOrder"])

    def test_independent_net_spread_and_sector_math(self):
        ranked = {"ranking": [{"id": f"A{i}", "rank": i + 1, "sector": "even" if i % 2 == 0 else "odd"}
                              for i in range(10)]}
        actual = {"evaluated": 10, "topTurnover": 0, "bottomTurnover": 1, "topMinusBottomNet": 0.078,
                  "topBucketActiveSectorShare": {"even": 0.5, "odd": -0.5}}
        outcomes = {f"A{i}": "0" for i in range(10)}
        outcomes["A0"], outcomes["A9"] = "0.05", "-0.03"
        prior = ({"A0"}, {"A8"})
        self.assertEqual(verify_spread(ranked, actual, outcomes, prior, "0.002"), (({"A0"}, {"A9"}), True))
        self.assertFalse(verify_spread(ranked, {**actual, "topMinusBottomNet": 0.08}, outcomes, prior, "0.002")[1])

    def test_paired_interval_is_seeded_and_keeps_zero(self):
        spec = self.protocol["bootstrap"]
        self.assertEqual(interval([0, 0, 0], spec), [0, 0])
        paired = [-0.03, -0.01, 0.02, 0.03]
        self.assertEqual(interval(paired, spec), interval(paired, spec))
        self.assertLess(interval(paired, spec)[0], 0)
        self.assertGreater(interval(paired, spec)[1], 0)
