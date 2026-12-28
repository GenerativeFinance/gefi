"""GF-M40 dates, labels and limits, with multiples worked out by hand."""
import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_performance import fund_performance


def flow(name, date, paid="0", received="0"):
    return {"id": name, "date": date, "contributionMinor": paid, "distributionMinor": received, "currency": "USD"}


# Gross: 1,000 + 500 paid in, 600 paid out, 1,500 left. Net: 1,600 paid in, 400 paid out, 1,200 left.
FUND = {"currency": "USD", "minorDigits": 2, "asOfDate": "2027-01-01", "maxMarkAgeDays": 31, "stalePolicy": "block",
        "markPolicy": "carry_mark_to_asof_with_age",
        "gross": {"basis": "portfolio_before_fund_fees_expenses_carry", "residualValueMinor": "1500", "markDate": "2026-12-31",
                  "flows": [flow("a", "2026-01-01", "1000"), flow("b", "2026-01-01", "500"), flow("c", "2026-07-01", received="600")]},
        "net": {"basis": "investor_after_all_fees_expenses_carry", "residualValueMinor": "1200", "markDate": "2026-12-31",
                "flows": [flow("a", "2026-01-01", "1600"), flow("c", "2026-07-15", received="400")]}}


class FundPerformanceRecordTests(unittest.TestCase):
    def refused(self, code, change, series=None):
        config = copy.deepcopy(FUND)
        (config[series] if series else config).update(change)
        with self.assertRaises(NumericalError) as raised:
            fund_performance(config)
        self.assertEqual(raised.exception.code, code)

    def test_multiples_labels_and_dates(self):
        r = fund_performance(copy.deepcopy(FUND))
        part = lambda series, key: tuple(int(r[series][key][k]) for k in ("numerator", "denominator"))
        self.assertEqual([part("gross", k) for k in ("dpi", "rvpi", "tvpi", "moic")], [(2, 5), (1, 1), (7, 5), (7, 5)])
        self.assertEqual([part("net", k) for k in ("dpi", "rvpi", "tvpi", "moic")], [(1, 4), (3, 4), (1, 1), (1, 1)])
        self.assertEqual([r[s]["basis"] for s in ("gross", "net")], [FUND[s]["basis"] for s in ("gross", "net")])
        self.assertEqual(r["gross"]["cashDates"], [{"date": "2026-01-01", "netAmountMinor": "-1500"},
                                                   {"date": "2026-07-01", "netAmountMinor": "600"},
                                                   {"date": "2027-01-01", "netAmountMinor": "1500"}])
        self.assertEqual(r["periodAlignment"], {"status": "different_gross_net_dates",
                                                "grossOnly": ["2026-07-01"], "netOnly": ["2026-07-15"]})

    def test_valuation_of_exactly_the_maximum_age_is_fresh(self):
        config = copy.deepcopy(FUND)
        config["gross"]["markDate"] = "2026-12-01"
        self.assertEqual(fund_performance(config)["gross"]["markFreshness"],
                         {"markDate": "2026-12-01", "ageDays": 31, "status": "fresh"})
        self.refused("STALE_MARK", {"markDate": "2026-11-30"}, "gross")
        self.refused("FUTURE_MARK", {"markDate": "2027-01-02"}, "net")

    def test_unknown_policies_and_currency(self):
        self.refused("PERFORMANCE_POLICY", {"stalePolicy": "ignore"})
        self.refused("PERFORMANCE_POLICY", {"markPolicy": "interpolate"})
        with self.assertRaises(NumericalError):
            config = copy.deepcopy(FUND)
            config["currency"] = "usd"
            for series in ("gross", "net"):
                for row in config[series]["flows"]:
                    row["currency"] = "usd"
            fund_performance(config)

    def test_at_most_one_thousand_flows(self):
        rows = [flow(f"f{i}", "2026-01-01", "1") for i in range(1001)]
        config = copy.deepcopy(FUND)
        config["gross"]["flows"] = rows[:1000]
        self.assertEqual(fund_performance(config)["gross"]["paidInMinor"], "1000")
        self.refused("FLOW_LIMIT", {"flows": rows}, "gross")


if __name__ == "__main__":
    unittest.main()
