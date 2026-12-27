"""Refusals and boundaries of the fund portfolio and follow-on models (#1236).

Expected numbers are worked out by hand in the comments.
"""

import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.follow_on import follow_on
from gefi_quant.vc_portfolio import vc_portfolio


def cases(name):
    path = Path(__file__).with_name(f"{name}-fixtures.json")
    return [copy.deepcopy(c["input"]) for c in json.loads(path.read_text())["cases"]]


def event(name, date, kind, shares, amount):
    return dict(id=name, date=date, kind=kind, shares=shares, amountMinor=amount)


def flow(name, date, amount):
    return dict(id=name, date=date, amountMinor=amount)


class Limits(unittest.TestCase):
    def refused(self, code, run, config):
        with self.assertRaises(NumericalError) as caught:
            run(config)
        self.assertEqual(caught.exception.code, code)


class PortfolioLimits(Limits):
    def setUp(self):
        self.home, self.foreign, _ = cases("vc-portfolio")

    def bad(self, code, config=None, position=None, mark=None, events=None):
        c = copy.deepcopy(self.home)
        c.update(config or {})
        if c["positions"]:
            c["positions"][0].update(position or {})
            c["positions"][0]["mark"].update(mark or {})
            c["positions"][0]["events"] += events or []
        with self.subTest(f"{code} {config} {position} {mark} {events}"):
            self.refused(code, vc_portfolio, c)

    def test_policies_and_dates(self):
        self.bad("PORTFOLIO_POLICY", {"accountingPolicy": "net_of_fees"})
        self.bad("PORTFOLIO_POLICY", {"asOfDate": "2025-12-31", "positions": []})
        self.bad("STALE_POLICY", {"stalePolicy": "ignore"})

    def test_exchange_rates(self):
        rate = self.foreign["fxQuotes"][0]
        for change, code in (
            ({"id": "again"}, "FX_QUOTE_DOMAIN"),
            ({"date": "2026-01-02"}, "DUPLICATE_FX_ID"),
        ):
            c = copy.deepcopy(self.foreign)
            c["fxQuotes"].append({**rate, **change})
            with self.subTest(change):
                self.refused(code, vc_portfolio, c)
        for key in ("Numerator", "Denominator"):
            c = copy.deepcopy(self.foreign)
            c["fxQuotes"][0]["baseMinorPerForeignMinor" + key] = "0"
            with self.subTest(key):
                self.refused("FX_QUOTE_DOMAIN", vc_portfolio, c)
        self.foreign["fxQuotes"] = []
        self.refused("DATED_FX_REQUIRED", vc_portfolio, self.foreign)

    def test_fund_payments(self):
        code = "FUND_FLOW_ID_OR_DATE"
        first = flow("call", "2026-01-01", "1")
        last = flow("other", "2027-01-01", "1")
        self.home["fundingEvents"] = [first, last]
        self.assertEqual(vc_portfolio(self.home)["fundCashMinor"], "772")
        self.bad(code, {"fundingEvents": [first, first]})
        self.bad(code, {"fundingEvents": [{**first, "date": "2025-12-31"}]})
        self.bad(code, {"lpDistributions": [{**first, "date": "2027-01-02"}]})

    def test_positions_and_events(self):
        self.bad("DUPLICATE_POSITION", {"positions": self.home["positions"] * 2})
        code = "POSITION_EVENT_ORDER"
        self.bad(code, events=[event("exit", "2026-12-01", "sell", "1", "1")])
        self.bad(code, events=[event("new", "2026-11-30", "sell", "1", "1")])
        self.bad(code, events=[event("new", "2027-01-02", "sell", "1", "1")])
        date = "2026-12-31"
        for kind, shares, amount, code in (
            ("invest", "0", "1", "POSITIVE_UNITS_REQUIRED"),
            ("sell", "0", "1", "EXIT_UNITS_OR_WRITEOFF"),
            ("write_off", "1", "1", "EXIT_UNITS_OR_WRITEOFF"),
            ("dividend", "1", "1", "UNSUPPORTED_SECURITY_EVENT"),
        ):
            self.bad(code, events=[event("new", date, kind, shares, amount)])

    def test_dividend(self):
        self.home["positions"][0]["events"].append(
            event("dividend", "2026-12-15", "dividend", "0", "30")
        )
        result = vc_portfolio(self.home)
        # Cash was 770 without the dividend.
        self.assertEqual(result["fundCashMinor"], "800")
        self.assertEqual(result["positions"][0]["units"], "120")
        self.assertEqual(result["positions"][0]["distributedMinor"], "150")

    def test_marks(self):
        code = "MARK_UNITS_OR_DATE"
        old = {"maxMarkAgeDays": 3660}
        self.bad(code, old, mark={"date": "2026-11-30"})
        self.bad(code, mark={"date": "2027-01-02"})
        self.bad(code, mark={"companyFullyDilutedUnits": "119"})
        # Everything sold, but the mark still has a value.
        self.bad(code, events=[event("rest", "2026-12-31", "sell", "120", "1")])

    def test_fund_below_zero(self):
        # Cash is 1,000 - 350 + 120 = 770 and the holding is worth 480.
        out = flow("out", "2027-01-01", "1251")
        self.bad("NEGATIVE_FUND_NET_ASSETS", {"lpDistributions": [out]})

    def test_returns_count_every_payment_on_a_day(self):
        self.home.update(
            openingCashMinor="0",
            fundingEvents=[
                flow("call1", "2026-01-01", "500"),
                flow("call2", "2026-01-01", "500"),
            ],
        )
        position = self.home["positions"][0]
        position["events"] = [
            event("buy", "2026-01-01", "invest", "100", "1000"),
            event("sell", "2027-01-01", "sell", "50", "550"),
        ]
        position["mark"]["valueMinor"] = "550"
        result = vc_portfolio(self.home)
        # 1,000 becomes 550 in cash and 550 in units after one 365-day year.
        for metrics in (result["fundMetrics"], result["positions"][0]["metrics"]):
            self.assertAlmostEqual(metrics["irr"]["annualRate"], 0.1, places=9)

class FollowOnLimits(Limits):
    def setUp(self):
        self.one, _, _ = cases("follow-on")

    def bad(self, code, config=None, company=None):
        c = {**copy.deepcopy(self.one), **(config or {})}
        c["companies"][0].update(company or {})
        with self.subTest(f"{code} {company}"):
            self.refused(code, follow_on, c)

    def split(self, *weights):
        """One scenario for each weight, all with the same exit."""
        c = copy.deepcopy(self.one)
        c["scenarios"] = [
            {"id": f"s{i}", "exitDate": "2027-01-01", "objectiveWeightPpm": w}
            for i, w in enumerate(weights)
        ]
        c["companies"][0]["exitEquityByScenarioMinor"] = ["4000"] * len(weights)
        return c

    def test_scenarios(self):
        follow_on(self.split(*[200000] * 5))
        self.refused("SCENARIO_LIMIT", follow_on, self.split(0, *[200000] * 5))
        c = self.split(500000, 500000)
        c["scenarios"][1]["id"] = "s0"
        self.refused("SCENARIO_ID_DATE", follow_on, c)
        c = self.split(1000000)
        c["scenarios"][0]["exitDate"] = "2026-01-02"
        follow_on(c)
        c["scenarios"][0]["exitDate"] = "2026-01-01"
        self.refused("SCENARIO_ID_DATE", follow_on, c)

    def test_companies(self):
        company = {**self.one["companies"][0], "currentMarkMinor": "0"}
        rows = [{**company, "id": f"c{i}"} for i in range(9)]
        self.assertEqual(
            len(follow_on({**self.one, "companies": rows[:8]})["selectedChoices"]), 8
        )
        self.bad("COMPANY_LIMIT", {"companies": rows})
        code = "ROUND_UNITS_RIGHTS"
        self.bad(code, {"companies": [company, company]})
        self.bad(code, company={"preRoundUnits": "0", "heldUnits": "0"})
        self.bad(code, company={"preMoneyMinor": "0"})
        self.bad(code, company={"heldUnits": "101"})
        self.bad(code, company={"maxParticipationMinor": "1001"})
        self.bad(
            "EXIT_SCENARIO_ALIGNMENT",
            company={"exitEquityByScenarioMinor": ["4000", "4000"]},
        )

    def test_concentration(self):
        def eligible(c):
            result = follow_on(c)
            flags = [o["eligible"] for o in result["comparisons"][0]["options"]]
            return flags, result["selectedChoices"][0]["choice"]

        # A mark of 100 plus 100 of new money is exactly 20% of 1,000.
        c = {**self.one, "maxPositionNavPpm": 200000}
        self.assertEqual(eligible(c), ([True, True, True], "full"))
        c["maxPositionNavPpm"] = 199999
        self.assertEqual(eligible(c), ([True, True, False], "half"))
        # Already over the limit: only doing nothing is left.
        c["maxPositionNavPpm"] = 50000
        self.assertEqual(eligible(c), ([True, False, False], "none"))
        # A fund with no value has no share to measure.
        c = {**copy.deepcopy(self.one), "fundNavMinor": "0", "reservesMinor": "0"}
        c["companies"][0]["currentMarkMinor"] = "0"
        self.assertEqual(eligible(c), ([True, False, False], "none"))

    def test_a_tie_spends_nothing(self):
        # Full participation adds 5% of the company for 100. At an exit value of
        # 2,000 that is worth exactly 100.
        self.one["companies"][0]["exitEquityByScenarioMinor"] = ["2000"]
        result = follow_on(self.one)
        self.assertEqual(result["selectedChoices"][0]["choice"], "none")
        self.assertEqual(result["committedReserveMinor"], "0")

    def test_two_scenarios(self):
        c = self.split(250000, 750000)
        c["scenarios"][1]["exitDate"] = "2028-01-01"
        c["companies"][0]["exitEquityByScenarioMinor"] = ["1000", "6000"]
        result = follow_on(c)
        # The extra 5% costs 100 and brings 50 or 300, so the gain is -50 or 200.
        # Weighted: -12.5 + 150 = 137.5. Doing nothing is 50 better in the first.
        self.assertEqual(result["selectedChoices"][0]["choice"], "full")
        self.assertEqual(
            result["objectiveExactMinor"], {"numerator": "275", "denominator": "2"}
        )
        self.assertEqual(
            [r["numerator"] for r in result["scenarioRegretExactMinor"]], ["50", "0"]
        )
        low, high = result["comparisons"][0]["options"][2]["scenarios"]
        self.assertEqual(low["incrementalMoic"], {"numerator": "1", "denominator": "2"})
        self.assertEqual(high["incrementalMoic"], {"numerator": "3", "denominator": "1"})
        # Half the money after one year, and three times the money after two.
        self.assertAlmostEqual(low["incrementalIrr"]["annualRate"], -0.5, places=9)
        self.assertAlmostEqual(
            high["incrementalIrr"]["annualRate"], 3**0.5 - 1, places=9
        )


if __name__ == "__main__":
    unittest.main()
