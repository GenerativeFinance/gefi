"""GF-M64 vol_arb 1.0.0 when crossed quotes leave a role, or the whole request, with no priced row (Refs #176).

This records the measured 1.0.0 behaviour; it does not endorse it and it is not the successor behaviour.
A crossed quote (bid above ask) is excluded per quote with code CROSSED_QUOTE and the request still returns
computationStatus computed_provisional, even when no calibration row, no holdout row or no row at all is priced.
The registered GF-M64 v1 attempt fails its controlled-refusal criterion on exactly this per-quote exclusion
(test_gf_m64.py); that failure is kept.

What a run with zero priced rows should return (a whole-request CROSSED_QUOTE refusal, or partial output with
usable-row counts per role and a status other than computed_provisional) is an open successor decision for the
repository / GF-M64 model owner (#176). It needs a new producer version under a GF-M64 v2 protocol. When that
successor lands it gets its own tests; these assertions keep describing 1.0.0 unchanged.

surface.calibrationQuoteCount counts the declared calibration ids, not priced calibration rows, so it stays 2
in every case below. No vol_arb.py, declaration, protocol, measure or frozen study file is touched.
"""
from copy import deepcopy
import unittest

from gefi_quant.vol_arb import vol_arb
from test_m64_vol_arb import base, quote

ALL = ("c90", "c100", "c110", "p100")

# (bid/ask swapped on, priced ids, calibrationCount, holdoutCount, calibrationRmse is None, holdoutRmse is None)
CASES = (
    ((), ALL, 2, 2, False, False),
    (("c90", "c110"), ("c100", "p100"), 0, 2, True, False),
    (("c100", "p100"), ("c90", "c110"), 2, 0, False, True),
    (ALL, (), 0, 0, True, True),
)
ROLES = {"c90": "calibration", "c100": "holdout", "c110": "calibration", "p100": "holdout"}


def request(crossed):
    """base() (calibration c90, c110; holdout c100) plus an ATM put p100, with bid and ask swapped on `crossed`."""
    data = base()
    data["quotes"].append(quote("p100", 100, kind="put"))
    for q in data["quotes"]:
        if q["id"] in crossed:
            q["bid"], q["ask"] = q["ask"], q["bid"]
    return data


class EmptyPricedRolesAsMeasured(unittest.TestCase):
    def test_four_crossing_patterns(self):
        for crossed, priced, calibration_count, holdout_count, calibration_none, holdout_none in CASES:
            with self.subTest(crossed=crossed):
                data = request(crossed)
                before = deepcopy(data)
                out = vol_arb(data)
                self.assertEqual(data, before)
                # 1.0.0 behaviour, recorded, not endorsed: computed even with nothing priced.
                self.assertEqual(out["computationStatus"], "computed_provisional")
                rows = {r["id"]: r for r in out["quotes"]}
                self.assertEqual(tuple(rows), ALL)
                self.assertEqual({i: r["role"] for i, r in rows.items()}, ROLES)
                self.assertEqual(tuple(i for i in ALL if "modelPrice" in rows[i]), priced)
                excluded = tuple(i for i in ALL if i not in priced)
                self.assertEqual(excluded, tuple(i for i in ALL if i in crossed))
                for i in excluded:
                    self.assertEqual((rows[i]["classification"], rows[i]["code"]), ("excluded", "CROSSED_QUOTE"))
                    self.assertNotIn("modelPrice", rows[i])
                    self.assertNotIn("greeks", rows[i])
                for i in priced:
                    self.assertEqual(rows[i]["classification"], "model_inside_bid_ask")
                    self.assertNotIn("code", rows[i])
                fit = out["fit"]
                self.assertEqual((fit["calibrationCount"], fit["holdoutCount"]), (calibration_count, holdout_count))
                self.assertEqual((fit["calibrationRmse"] is None, fit["holdoutRmse"] is None), (calibration_none, holdout_none))
                # Declared calibration ids, not priced calibration rows.
                self.assertEqual(out["surface"]["calibrationQuoteCount"], 2)
                self.assertEqual(data["surface"]["calibrationQuoteIds"], ["c90", "c110"])

    def test_nothing_priced_still_reports_computed_with_no_scores(self):
        out = vol_arb(request(ALL))
        self.assertEqual(out["computationStatus"], "computed_provisional")
        self.assertEqual(out["arbitrageDiagnostics"], [])
        self.assertEqual([r["code"] for r in out["quotes"]], ["CROSSED_QUOTE"] * 4)
        self.assertEqual(out["fit"]["calibrationRmse"], None)
        self.assertEqual(out["fit"]["holdoutRmse"], None)
        self.assertEqual((out["fit"]["calibrationCount"], out["fit"]["holdoutCount"]), (0, 0))


if __name__ == "__main__":
    unittest.main()
