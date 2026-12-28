"""alt-data-panel-1.1.0: a loss of all capital ends a source, and overlapping
periods are not compounded (#1236)."""

import unittest
from fractions import Fraction as F

from gefi_quant.alt_data_panel import signal_portfolio as portfolio_100
from gefi_quant.alt_data_panel_110 import signal_portfolio
from gefi_quant.cash import NumericalError
from test_alt_data_panel import portfolio_config, q

ADDED = ("compoundingStatus", "capitalExhaustion")


def config(first=None, second=None):
    """The source `good`: A is bought and D sold on 2 March, B bought and A sold on 9 March."""
    c = portfolio_config()
    c["sources"] = c["sources"][:1]
    for period, asset, value in zip(c["returns"], "DA", (first, second)):
        if value is not None:
            period["assetReturns"][asset] = value
    return c


def source(c):
    return signal_portfolio(c)["sources"][0]


class SignalPortfolioTests(unittest.TestCase):
    def test_a_loss_of_all_capital_ends_the_source(self):
        # A earns 2% while D rises 150%: 0.02 - 1.5 - 0.002 of costs. Then A rises 150% too.
        c = config("1.5", "1.5")
        self.assertEqual(q(portfolio_100(c)["sources"][0]["compoundedNetReturn"]), F("-0.761892"))
        found = source(c)
        self.assertEqual((found["status"], q(found["compoundedNetReturn"])), ("capital_exhausted", F("-1.482")))
        self.assertEqual((len(found["dates"]), found["computedDates"]), (1, 1))
        self.assertEqual((q(found["totalTurnover"]), q(found["totalCost"])), (2, F("0.002")))
        ended = found["capitalExhaustion"]
        self.assertEqual((ended["signalDate"], ended["realisedOn"]), ("2026-03-02", "2026-03-09"))
        self.assertEqual((q(ended["netReturn"]), ended["datesNotEvaluated"]), (F("-1.482"), 1))
        self.assertEqual(signal_portfolio(c)["computationStatus"], "capital_exhausted")

    def test_a_loss_on_the_last_date(self):
        # The first period earns 2.8%; the second loses 0.01 - 1.5 - 0.004.
        found = source(config(None, "1.5"))
        self.assertEqual(q(found["compoundedNetReturn"]), F("1.028") * F("-0.494") - 1)
        self.assertEqual(found["capitalExhaustion"]["datesNotEvaluated"], 0)

    def test_exactly_all_capital(self):
        # 0.02 - 1.018 - 0.002 is -1, and one hundredth of a percent less is not.
        self.assertEqual(source(config("1.018"))["status"], "capital_exhausted")
        self.assertEqual(source(config("1.0179"))["status"], "computed_provisional")

    def test_overlapping_periods(self):
        c = config()
        c["returns"][0]["realisedOn"] = "2026-03-10"
        found = source(c)
        self.assertEqual((found["compoundedNetReturn"], found["compoundingStatus"]), (None, "unavailable_overlapping_periods"))
        self.assertEqual([q(d["netReturn"]) for d in found["dates"]], [F("0.028"), F("0.016")])
        c["returns"][0]["realisedOn"] = "2026-03-09"  # the next period starts on the same day
        self.assertEqual(q(source(c)["compoundedNetReturn"]), F("0.044448"))

    def test_other_sources_are_as_before(self):
        c = portfolio_config()
        c["sources"].append({**c["sources"][0], "sourceId": "empty", "scores": []})
        old, new = portfolio_100(c), signal_portfolio(c)
        self.assertEqual(new["modelVersion"], "alt-data-panel-1.1.0")
        self.assertEqual(new["computationStatus"], old["computationStatus"])
        for before, after in zip(old["sources"], new["sources"]):
            self.assertEqual({k: v for k, v in after.items() if k not in ADDED}, before)
        found = [s["compoundingStatus"] for s in new["sources"]]
        self.assertEqual(found, ["computed"] + ["unavailable_missing_returns"] * 3)

    def test_a_loss_after_a_missing_return(self):
        c = config(None, "1.5")
        del c["returns"][0]
        found = source(c)
        self.assertEqual((found["status"], found["compoundedNetReturn"]), ("capital_exhausted", None))

    def test_refusals(self):
        self.assertEqual(signal_portfolio({**config(), "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")
        with self.assertRaises(NumericalError) as caught:
            signal_portfolio({**config(), "costRate": "1.1"})
        self.assertEqual(caught.exception.code, "THRESHOLD_RANGE")


if __name__ == "__main__":
    unittest.main()
