"""Review findings on the ledger, money and specialist references (#1639, #1641, #1651-#1655), each with a hand value."""
from fractions import Fraction as F
import json
import unittest

from intelligence.financial_oracle import ledger, money
from intelligence.financial_oracle.money import Money, OracleError
from intelligence.specialists import dispatch as d
from test_intelligence_specialists import run as call, ref, request

CHART = {"cash": "asset", "ar": "asset", "fxcash": "asset", "loan": "liability", "equity": "equity", "re": "equity",
         "sales": "income", "cost": "expense", "fx": "income"}
MAX = 2**63 - 1


def usd(minor):
    return Money("USD", 2, minor)


def eur(minor):
    return Money("EUR", 2, minor)


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.book = ledger.Ledger(CHART, {"cash"}, "re")

    def refuses(self, code, function, *args):
        with self.assertRaises(OracleError) as caught:
            function(*args)
        self.assertEqual(caught.exception.code, code)

    def revalue(self, carried, rate=F(11, 10), rounding="half_even", accounts=("fxcash",)):
        return self.book.revaluation("USD", 2, {"EUR": rate}, set(accounts), "fx", carried, rounding)

    def test_a_missing_carrying_amount_is_not_zero(self):
        self.book.post([("fxcash", eur(10000), "debit"), ("equity", eur(10000), "credit")])
        self.refuses("CARRYING_AMOUNT_REQUIRED", self.revalue, {})
        self.assertEqual(self.revalue({"fxcash": 10900})["unrealisedGain"], 100)  # 10000 x 1.1 - 10900

    def test_a_settled_account_releases_what_it_carries(self):
        self.book.post([("fxcash", eur(10000), "debit"), ("equity", eur(10000), "credit")])
        self.book.post([("fxcash", eur(10000), "credit"), ("equity", eur(10000), "debit")])
        out = self.revalue({"fxcash": 10900})
        self.assertEqual((out["translated"], out["unrealisedGain"]), ({"fxcash": 0}, -10900))
        self.assertEqual(out["adjustment"], [("fxcash", usd(10900), "credit"), ("fx", usd(10900), "debit")])

    def test_carrying_amounts_name_a_foreign_monetary_account(self):
        self.book.post([("fxcash", eur(1), "debit"), ("equity", eur(1), "credit")])
        self.refuses("CARRYING_AMOUNT_ACCOUNT", self.revalue, {"fxcash": 1, "ar": 5})
        self.refuses("NOT_INTEGER", self.revalue, {"fxcash": 1.0})

    def test_directed_rounding_of_a_liability(self):
        self.book.post([("ar", eur(1), "debit"), ("loan", eur(1), "credit")])  # the loan is -1 x 1.5 = -1.5
        for mode, expected in (("floor", -2), ("ceiling", -1), ("toward_zero", -1), ("half_up", -2), ("half_even", -2)):
            with self.subTest(mode=mode):
                self.assertEqual(self.revalue({"loan": -1}, F(3, 2), mode, ("loan",))["translated"], {"loan": expected})

    def test_each_period_has_its_own_cash_flow_statement(self):
        self.book.post([("cash", usd(100), "debit"), ("sales", usd(100), "credit")], "operating")
        self.book.close_period()
        self.assertEqual(self.book.cash_flow_statement("USD", 2, 0)["activities"]["operating"], 100)
        self.book.post([("cash", usd(50), "debit"), ("sales", usd(50), "credit")], "operating")
        second = self.book.cash_flow_statement("USD", 2, 100)
        self.assertEqual((second["activities"]["operating"], second["closingCash"], second["reconciles"]), (50, 150, True))
        self.book.close_period()
        self.book.close_period()  # nothing left to close
        self.assertTrue(self.book.cash_flow_statement("USD", 2, 100)["reconciles"])

    def test_a_close_that_overflows_changes_nothing(self):
        self.book.post([("ar", eur(5), "debit"), ("sales", eur(5), "credit")])
        for _ in range(2):
            self.book.post([("ar", usd(MAX), "debit"), ("sales", usd(MAX), "credit")])
        before = dict(self.book.balances), self.book.entries
        self.refuses("OVERFLOW", self.book.close_period)
        self.assertEqual((self.book.balances, self.book.entries), before)

    def test_malformed_values_are_typed_refusals(self):
        self.refuses("UNKNOWN_ACCOUNT", self.book.post, [(["cash"], usd(1), "debit"), ("sales", usd(1), "credit")])
        self.refuses("RATE_UNIT", money.rate, 1, ["bps"])
        self.refuses("RATE_SYNTAX", money.rate, "-0.0", "bps")
        self.refuses("RATE_SYNTAX", money.rate, "1" * 5000, "bps")
        self.refuses("DECIMAL_SYNTAX", Money.parse_decimal, "1" * 5000, "USD", 2)


class SpecialistReferenceTests(unittest.TestCase):
    LOSSES = {"currency": "USD", "confidence": "0.5", "losses_minor": ["1", "2", "3", "4"]}

    def test_a_method_reference_says_exactly_which_method_it_admits(self):
        good = {"synthetic_method": "loss-tail"}
        self.assertEqual(call(request("loss-tail", self.LOSSES), ref("loss-tail", content=good))["status"], "completed")
        for content in ({}, {"synthetic_method": "scenario-tail"}, {**good, "revoked": True}, {**good, "quantile": "upper"}):
            with self.subTest(content=content):
                result = call(request("loss-tail", self.LOSSES), ref("loss-tail", content=content))
                self.assertEqual((result["status"], result["reason"], result["result"]),
                                 ("refused", "reference_method_mismatch", None))

    def test_every_tool_either_reads_its_reference_or_requires_its_method(self):
        for name in d.TOOLS:
            result = call(request(name, {}), ref(name, content={"synthetic_method": name, "revoked": True}))
            with self.subTest(tool=name):
                self.assertEqual((result["status"], result["result"]), ("refused", None))
                if name not in d._READS_REFERENCE:
                    self.assertEqual(result["reason"], "reference_method_mismatch")
        self.assertLess(d._READS_REFERENCE, set(d.TOOLS))

    def test_unencodable_arguments_are_refused_without_repeating_them(self):
        for args, reason in ((json.loads('{"\\ud800": 1.5}'), "float_not_allowed"),
                             ({"private words " * 3: 1.5}, "float_not_allowed"),
                             ({"x": "\ud800"}, "malformed_request_or_reference"),
                             ({"x": 10**5000}, "malformed_request_or_reference")):
            result = call(request("loss-tail", args))
            self.assertEqual((result["status"], result["reason"]), ("refused", reason))

    def test_a_rounded_price_stays_inside_its_bounds(self):
        # Zero volatility: the price is the bound itself, which has more than 12 decimals.
        base = {"currency": "USD", "discount": "0.123456789012", "years": "1", "volatility": "0"}
        for args in ({**base, "option_kind": "call", "forward_minor": "100.7", "strike_minor": "0.000000000001"},
                     {**base, "option_kind": "put", "forward_minor": "0.000000000001", "strike_minor": "100.7"}):
            out = call(request("option-price", args))["result"]
            price, low, high = (F(int(out[k]["numerator"]), int(out[k]["denominator"]))
                                for k in ("price", "lower_bound", "upper_bound"))
            self.assertTrue(low <= price <= high)
            self.assertLess(price - low, F(1, 10**12))


if __name__ == "__main__":
    unittest.main()
