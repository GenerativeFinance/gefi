"""#1248: GF-M70 risk-parity-realised-1.0.0 capital exhaustion and evaluation-date behaviour, recorded.

Characterisation of the pinned 1.0.0 producer only; standard library, exact Fractions, fast (the calc package
also runs this directory with a bare interpreter under a 90-second limit). The tests named ``known_limitation``
record the faults #1248 describes so that a successor (an owner-approved new version, e.g. 1.1.0) is visibly a
change; they are not acceptance of the 1.0.0 behaviour. Solvent paths are asserted exactly and must stay
unchanged in any successor. The two windows touching the decision day (11-12 and 12-13 January) are not
asserted: which field is the decision time, and whether that day is allowed, is an owner decision.
"""
import datetime
from fractions import Fraction as F
import hashlib
from pathlib import Path
import unittest

from gefi_quant import risk_parity_realised as module
from gefi_quant.cash import NumericalError
from gefi_quant.risk_parity_realised import _evaluate, risk_parity_realised
from test_risk_parity_realised import config, fr, returns

PRODUCER_SHA256 = "9cf8f86d910e32aa99a71cc5f73542b225728ef5180e314dad0e97e32f7f9182"
ZERO = [[F(0), F(0)], [F(0), F(0)]]


def two_days(weight, loss_pct, second_pct=None):
    """Both assets lose ``loss_pct`` on day 1 and ``second_pct`` (default: the same) on day 2."""
    day1 = F(-loss_pct, 100)
    day2 = day1 if second_pct is None else F(second_pct, 100)
    return _evaluate([F(weight), F(weight)], [[day1, day1], [day2, day2]], ZERO)


class CapitalExhaustionCharacterisation(unittest.TestCase):
    def test_producer_bytes_are_the_pinned_1_0_0(self):
        self.assertEqual(hashlib.sha256(Path(module.__file__).read_bytes()).hexdigest(), PRODUCER_SHA256)
        self.assertEqual(module.VERSION, "risk-parity-realised-1.0.0")

    def test_sweep_solvent_paths_are_exact(self):
        # 2x (weights 1, 1) and 4x (weights 2, 2); losses 0..99% on both days. Solvent: 1 - leverage*loss > 0.
        solvent = 0
        for weight in (1, 2):
            leverage = 2 * weight
            for loss in range(100):
                equity = 1 - F(leverage * loss, 100)
                if equity <= 0:
                    continue
                solvent += 1
                with self.subTest(leverage=leverage, loss=loss):
                    report = two_days(weight, loss)
                    self.assertEqual(fr(report["cumulativeReturn"]), equity ** 2 - 1)
                    self.assertEqual(fr(report["maxDrawdown"]), 1 - equity ** 2)
        self.assertEqual(solvent, 75)

    def test_known_limitation_insolvent_paths_keep_compounding(self):
        # 1.0.0 compounds past equity <= 0: 125 paths continue to day 2 and 49 (4x, losses 51..99%) report a gain.
        insolvent, continued, gains = {2: 0, 4: 0}, 0, []
        for weight in (1, 2):
            leverage = 2 * weight
            for loss in range(100):
                equity = 1 - F(leverage * loss, 100)
                if equity > 0:
                    continue
                insolvent[leverage] += 1
                report = two_days(weight, loss)
                self.assertEqual(report["periods"], 2)
                self.assertEqual(fr(report["cumulativeReturn"]), equity ** 2 - 1)
                continued += 1
                if fr(report["cumulativeReturn"]) > 0:
                    gains.append((leverage, loss))
        self.assertEqual(insolvent, {2: 50, 4: 75})
        self.assertEqual(continued, 125)
        self.assertEqual(gains, [(4, loss) for loss in range(51, 100)])
        # Examples from #1248: 4x with two 50% losses reports 0%; 2x with two 99% losses reports -3.96%.
        self.assertEqual(fr(two_days(2, 50)["cumulativeReturn"]), 0)
        self.assertEqual(fr(two_days(1, 99)["cumulativeReturn"]), F(-396, 10000))

    def test_known_limitation_zero_equity_then_gain(self):
        # 4x, -25% then +50%: equity is exactly 0 after day 1; 1.0.0 reports -100% and no recovery.
        report = two_days(2, 25, second_pct=50)
        self.assertEqual([fr(v) for v in report["portfolioReturns"]], [F(-1), F(2)])
        self.assertEqual(fr(report["cumulativeReturn"]), -1)
        self.assertEqual(fr(report["maxDrawdown"]), 1)

    def test_known_limitation_m33_leveraged_total_loss_outranks_its_baselines(self):
        # Catalogue M33: equal risk budgets at ~4x (weights ~2, 2); both assets -60% on two days.
        c = config()
        allocation = c["allocation"]
        allocation["market"]["covariance"] = [["0.04", "0"], ["0", "0.04"]]
        allocation["maxLeverage"], allocation["targetVolatility"] = "4", "0.5656854249"
        c["realisedReturns"] = returns(rows=(("-0.6", "-0.6"), ("-0.6", "-0.6")), dates=("2026-01-31", "2026-02-28"))
        result = risk_parity_realised(c)
        self.assertEqual(result["computationStatus"], "computed_provisional")
        proposal = result["proposal"]
        self.assertTrue(all(abs(fr(w["weight"]) - 2) < F(1, 10**8) for w in proposal["weights"]))
        self.assertTrue(fr(proposal["portfolioReturns"][0]) < -1)  # day 1 is below -100%
        self.assertTrue(abs(fr(proposal["cumulativeReturn"]) - F(96, 100)) < F(1, 10**8))  # reported +96%
        self.assertTrue(abs(fr(proposal["maxDrawdown"]) - F(240, 100)) < F(1, 10**8))
        self.assertEqual(fr(result["baselines"]["equalWeight"]["cumulativeReturn"]), F(-84, 100))
        evaluation = result["baselines"]["constrainedMinimumVariance"]["evaluation"]
        self.assertEqual(fr(evaluation["cumulativeReturn"]), F(-84, 100))


class EvaluationDateCharacterisation(unittest.TestCase):
    def m28(self, first_day):
        # Catalogue M28: covariance 2 January; market.asOfDate and market.period.start 12 January.
        c = config()
        market = c["allocation"]["market"]
        market["covarianceAsOfDate"], market["asOfDate"] = "2026-01-02", "2026-01-12"
        market["period"] = {"start": "2026-01-12", "endExclusive": "2026-02-12", "returnType": "simple"}
        market["covariancePeriod"] = dict(market["period"])
        start = datetime.date(2026, 1, first_day)
        dates = (start.isoformat(), (start + datetime.timedelta(days=1)).isoformat())
        c["realisedReturns"] = returns(rows=(("0.01", "0.02"), ("0.02", "0.01")), dates=dates)
        return c

    def test_known_limitation_windows_before_the_allocation_date_are_scored(self):
        # Nine two-day windows end before 12 January (2-3 .. 10-11). 1.0.0 refuses only the one touching the
        # covariance cutoff; the other eight are accepted and scored.
        outcomes = {}
        for first_day in range(2, 11):
            try:
                outcomes[first_day] = risk_parity_realised(self.m28(first_day))["computationStatus"]
            except NumericalError as error:
                outcomes[first_day] = error.code
        self.assertEqual(outcomes, {2: "LOOK_AHEAD", **{d: "computed_provisional" for d in range(3, 11)}})

    def test_window_after_the_allocation_date_is_accepted(self):
        self.assertEqual(risk_parity_realised(self.m28(13))["computationStatus"], "computed_provisional")


if __name__ == "__main__":
    unittest.main()
