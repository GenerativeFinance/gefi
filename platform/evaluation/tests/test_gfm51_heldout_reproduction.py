"""PR-tier checks of the read-only GF-M51 (#163) held-out reproduction.

The full reproduction regenerates the final seed (about 30 s for the final stage, about 65 s for development), so it
runs as `gfm51_heldout_reproduction.py --stage final|development` in the scheduled/release tier. These tests use
the stored attempts, the development seed's generator only, and hand cases.
"""
import copy
import hashlib
import json
import re
import sys
import unittest
from fractions import Fraction as F
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm51_heldout_reproduction as h  # noqa: E402
import gfm51_trend_experiment as x  # noqa: E402
import synthetic_futures_trend_dgp as dgp  # noqa: E402

DOC = Path(x.__file__).with_name("GFM51-TREND-FOLLOWING.md")


def digests():
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(x.RESULTS.iterdir())}


class HeldoutReproduction(unittest.TestCase):
    def test_independent_drawdown_hand_cases(self):
        self.assertEqual(h.independent_drawdown([]), 0)
        self.assertEqual(h.independent_drawdown([F(1, 5), F(-1, 4), F(1, 5), F(-1, 3), F(25, 12)]), F(2, 5))
        self.assertEqual(h.independent_drawdown([F(-1, 5), F(1, 8)]), F(1, 5))  # the initial unit is the first peak

    def test_changed_identity_is_reported_and_nothing_is_regenerated_or_written(self):
        before = digests()
        for field, change in (("producerSha256", lambda r: r["producerSha256"].update({"gefi_quant.trend_following": "0" * 64})),
                              ("protocolSha256", lambda r: r.update(protocolSha256="0" * 64)),
                              ("generatorVersion", lambda r: r.update(generatorVersion="other"))):
            retained = copy.deepcopy(h.attempt("final"))
            change(retained)
            report = h.reproduce("final", retained=retained)
            self.assertIsNone(report["reproduced"], field)
            self.assertTrue(any(m["field"].startswith(field) for m in report["mismatches"]), field)
        self.assertEqual(digests(), before)

    def test_development_holdout_bytes_are_the_retained_dataset(self):
        protocol = json.loads(x.PROTOCOL.read_text())
        retained = h.attempt("development")
        for part in h.WORLDS:
            spec = protocol["partitions"][part]
            pop = dgp.population(spec["world"], spec["prefix"], protocol["dgp"]["seeds"]["development"], spec["markets"])
            self.assertEqual(x.sha256(x.canonical([m["bars"] for m in pop])), retained["datasetSha256"][part], part)

    def test_retained_outcomes_stay_as_recorded(self):
        # The final primary criterion is inconclusive: its interval straddles zero. A reproduction may never promote it.
        final = h.attempt("final")
        metric = final["metrics"]["sharpe-difference"]
        self.assertLess(metric["interval"]["lower"], 0)
        self.assertGreater(metric["interval"]["upper"], 0)
        self.assertEqual(final["contract"]["criterionOutcomes"]["sharpe-difference"], "inconclusive")
        self.assertEqual(final["contract"]["states"]["computation"], "inconclusive")
        self.assertEqual(h.attempt("development")["contract"]["criterionOutcomes"]["sharpe-difference"], "inconclusive")

    def test_documented_held_out_drawdown_and_turnover_match_the_final_attempt(self):
        text = DOC.read_text()
        trend = h.attempt("final")["holdout"]["trend"]
        drawdown = re.search(r"median maximum drawdown: (\d+)%", text)
        turnover = re.search(r"mean one-way turnover: (\d+) units", text)
        self.assertEqual(int(drawdown.group(1)), round(trend["medianMaxDrawdown"] * 100))
        self.assertEqual(int(turnover.group(1)), round(trend["meanTurnover"]))


if __name__ == "__main__":
    unittest.main()
