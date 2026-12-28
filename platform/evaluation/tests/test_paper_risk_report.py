import copy
import json
import unittest

from gefi_quant.cash import NumericalError
from paper_risk_report import risk_report

# Synthetic. NAV 1,000 = 400 + 200 (one issuer) + 300 + 100 cash. Closings fall 10%, rise, then fall 20% from the peak of 1,250.
CLOSINGS = ["1000", "900", "1250", "1000", "1000"]


def request(**change):
    base = {"id": "book", "currency": "USD", "minorDigits": 2, "asOf": "2026-01-09", "cashMinor": "100",
            "holdings": [{"id": key, "issuer": issuer, "valueMinor": value, "markDate": "2026-01-09"} for key, issuer, value in (("a1", "alpha", "400"), ("a2", "alpha", "200"), ("b", "beta", "300"))],
            "history": [{"date": f"2026-01-0{5 + i}", "valueMinor": value} for i, value in enumerate(CLOSINGS)], "confidencePpm": 750_000,
            "stress": [{"id": "fall", "modelVersion": "shock-1.0.0", "changePpm": {"a1": -500_000, "a2": 0, "b": -100_000}}],
            "mandate": {"id": "mandate", "version": "v1", "limits": {"maxIssuerPpm": 600_000, "maxDrawdownPpm": 200_000, "maxShortfallPpm": 200_000, "maxStressLossPpm": 230_000}}}
    return copy.deepcopy(base | change)


def limits(**change):
    base = request()["mandate"]
    return base | {"limits": base["limits"] | change}


def states(report):
    return {row["measure"]: row["state"] for row in report["mandate"]["checks"]}


class RiskReportTests(unittest.TestCase):
    def refused(self, code, value):
        with self.assertRaises(NumericalError) as caught:
            risk_report(value)
        self.assertEqual(caught.exception.code, code)

    def test_measures_match_hand_values_and_equal_limits_are_within(self):
        report = risk_report(request())
        self.assertEqual(report["netAssetValueMinor"], "1000")
        self.assertEqual((report["concentration"]["largestIssuer"], report["concentration"]["sharePpm"]), ("alpha", 600_000))
        self.assertEqual(report["drawdown"], {"status": "computed", "basis": "measured", "lossPpm": 200_000})
        self.assertEqual((report["expectedShortfall"]["lossPpm"], report["expectedShortfall"]["returns"]), (200_000, 4))
        self.assertEqual((report["stress"][0]["changeMinor"], report["stress"][0]["lossPpm"], report["stress"][0]["basis"]), ("-230", 230_000, "modelled"))
        self.assertEqual(report["mandate"]["state"], "within")
        self.assertEqual(report["window"], {"start": "2026-01-05", "end": "2026-01-09", "expectedDays": 5, "observedDays": 5})

    def test_one_part_per_million_below_a_measure_is_a_breach(self):
        for limit, measure, value in (("maxIssuerPpm", "issuer_concentration", 599_999), ("maxDrawdownPpm", "drawdown", 199_999), ("maxShortfallPpm", "expected_shortfall", 199_999),
                                      ("maxStressLossPpm", "stress:fall", 229_999)):
            report = risk_report(request(mandate=limits(**{limit: value})))
            self.assertEqual([key for key, state in states(report).items() if state == "breach"], [measure])
            self.assertEqual(report["mandate"]["state"], "breach")
        # 1/3 of the book shows as 333,333 ppm, yet it is above that limit.
        thirds = [{"id": key, "issuer": key, "valueMinor": "1", "markDate": "2026-01-09"} for key in ("x", "y", "z")]
        report = risk_report(request(holdings=thirds, cashMinor="0", stress=[{"id": "none", "modelVersion": "v1", "changePpm": {"x": 0, "y": 0, "z": 0}}], mandate=limits(maxIssuerPpm=333_333)))
        self.assertEqual((report["mandate"]["checks"][0]["observedPpm"], states(report)["issuer_concentration"]), (333_333, "breach"))

    def test_the_tail_counts_a_part_day_and_needs_one_whole_day(self):
        # Losses 20%, 10%, 0%, -38.9%. At 62.5% confidence the tail is 1.5 days: (20 + 0.5 x 10) / 1.5.
        self.assertEqual(risk_report(request(confidencePpm=625_000))["expectedShortfall"]["lossPpm"], 166_667)
        report = risk_report(request(confidencePpm=950_000))
        self.assertEqual(report["expectedShortfall"]["reason"], "TAIL_SMALLER_THAN_ONE_DAY")
        self.assertEqual((states(report)["expected_shortfall"], report["mandate"]["state"]), ("not_evaluated", "not_fully_evaluated"))

    def test_missing_days_withhold_the_tail_and_make_drawdown_a_minimum(self):
        history = request()["history"]
        history[1]["valueMinor"] = None
        report = risk_report(request(history=history))
        self.assertEqual((report["drawdown"]["status"], report["window"]["observedDays"]), ("at_least", 4))
        self.assertEqual((states(report)["drawdown"], states(report)["expected_shortfall"]), ("not_evaluated", "not_evaluated"))
        self.assertEqual(states(risk_report(request(history=history, mandate=limits(maxDrawdownPpm=100_000))))["drawdown"], "breach")
        empty = [row | {"valueMinor": None} for row in history]
        self.assertEqual(risk_report(request(history=empty))["drawdown"]["reason"], "HISTORY_MISSING")

    def test_a_missing_or_stale_price_blocks_what_depends_on_it(self):
        for change, state in (({"valueMinor": None, "markDate": None}, "missing"), ({"markDate": "2026-01-08"}, "stale")):
            holdings = request()["holdings"]
            holdings[2] |= change
            report = risk_report(request(holdings=holdings))
            self.assertIsNone(report["netAssetValueMinor"])
            self.assertEqual(report["notCurrentlyPriced"][0]["state"], state)
            self.assertEqual((report["concentration"]["status"], report["stress"][0]["reason"]), ("unavailable", "HOLDING_NOT_PRICED"))
            self.assertEqual((states(report)["issuer_concentration"], states(report)["drawdown"]), ("not_evaluated", "within"))

    def test_a_stress_must_cover_every_holding(self):
        report = risk_report(request(stress=[{"id": "part", "modelVersion": "v1", "changePpm": {"a1": -PPM_ALL}}]))
        self.assertEqual((report["stress"][0]["reason"], report["stress"][0]["notCovered"]), ("HOLDING_NOT_COVERED", ["a2", "b"]))
        self.assertEqual(states(report)["stress:part"], "not_evaluated")
        self.refused("STRESS_INPUT", request(stress=[{"id": "other", "modelVersion": "v1", "changePpm": {"unknown": 0}}]))

    def test_malformed_input_is_refused_and_the_report_is_repeatable(self):
        good = request()
        self.refused("DATE_ORDER", request(history=[good["history"][0], good["history"][0]]))
        self.refused("WINDOW_END", request(history=good["history"][:-1]))
        self.refused("NON_POSITIVE_VALUE", request(history=[good["history"][0] | {"valueMinor": "0"}, good["history"][-1]]))
        self.refused("MARK_AFTER_REPORT", request(holdings=[good["holdings"][0] | {"markDate": "2026-01-10"}]))
        self.refused("MARK_INCOMPLETE", request(holdings=[good["holdings"][0] | {"markDate": None}]))
        self.refused("DUPLICATE_HOLDING", request(holdings=[good["holdings"][0]] * 2))
        for bad in (request(confidencePpm=True), request(mandate=limits(maxIssuerPpm=-1)), request() | {"extra": 1}):
            with self.assertRaises(NumericalError):
                risk_report(bad)
        self.assertEqual(json.dumps(risk_report(good)), json.dumps(risk_report(request())))


PPM_ALL = 1_000_000

if __name__ == "__main__":
    unittest.main()
