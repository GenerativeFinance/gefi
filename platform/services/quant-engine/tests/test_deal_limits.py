"""Refusals and boundaries of the merger, accretion, conversion and cap table models (#1236).

Expected numbers are worked out by hand in the comments.
"""

import copy
import json
from pathlib import Path
import unittest

from gefi_quant.accretion_dilution import accretion_dilution
from gefi_quant.cap_table import cap_table
from gefi_quant.cash import NumericalError
from gefi_quant.conversion import convert_instruments
from gefi_quant.merger import merger


def cases(name):
    path = Path(__file__).with_name(f"{name}-fixtures.json")
    return [c["input"] for c in json.loads(path.read_text())["cases"]]


class Limits(unittest.TestCase):
    def refused(self, code, run, config):
        with self.assertRaises(NumericalError) as caught:
            run(config)
        self.assertEqual(caught.exception.code, code)


class MergerLimits(Limits):
    def setUp(self):
        self.deal = copy.deepcopy(cases("merger")[1])  # paid in shares

    def close_on(self, date):
        self.deal["closingDate"] = date
        self.deal["allocation"].update(
            valuationDate=date, amortizationStartDate="2027-01-01"
        )

    def test_closing_date_and_period(self):
        self.close_on("2026-12-31")
        self.assertEqual(
            merger(self.deal)["ownedPeriodFraction"],
            {"numerator": "1", "denominator": "365"},
        )
        self.close_on("2027-01-01")
        self.refused("MERGER_PERIOD_POLICY", merger, self.deal)
        self.close_on("2026-01-01")
        self.deal["periodEndExclusive"] = "2027-01-02"  # 366 days
        merger(self.deal)
        self.deal["periodEndExclusive"] = "2027-01-03"
        self.refused("MERGER_PERIOD_POLICY", merger, self.deal)

    def test_policy(self):
        self.deal["transactionPolicy"] = "fees_capitalized"
        self.refused("MERGER_PERIOD_POLICY", merger, self.deal)

    def test_buyer_has_shares_and_a_price(self):
        for key in ("units", "unitPriceNumerator", "unitPriceDenominator"):
            deal = copy.deepcopy(self.deal)
            deal["buyer"][key] = "0"
            with self.subTest(key):
                self.refused("BUYER_UNITS_PRICE", merger, deal)

    def test_allocation_is_for_this_deal(self):
        for key, value in (
            ("currency", "EUR"),
            ("minorDigits", 3),
            ("valuationDate", "2025-12-31"),
        ):
            deal = copy.deepcopy(self.deal)
            deal["allocation"][key] = value
            with self.subTest(key):
                self.refused("ALLOCATION_CONTEXT", merger, deal)

    def test_earlier_and_minority_holdings(self):
        for key in ("previousInterestFairValueMinor", "noncontrollingFairValueMinor"):
            deal = copy.deepcopy(self.deal)
            deal["allocation"][key] = "10"
            with self.subTest(key):
                self.refused("UNSUPPORTED_PREVIOUS_OR_NCI", merger, deal)

    def test_cash_and_debt_items(self):
        for key, value in (
            ("cashAssetIds", ["missing"]),
            ("cashAssetIds", ["cash", "cash"]),
            ("debtLiabilityIds", ["missing"]),
            ("debtLiabilityIds", ["debt", "debt"]),
        ):
            with self.subTest(f"{key} {value}"):
                deal = {**copy.deepcopy(self.deal), key: value}
                self.refused("ALLOCATION_ITEM_CLASSIFICATION", merger, deal)

    def test_all_the_cash_can_be_used(self):
        self.deal["existingCashUseMinor"] = "500"
        result = merger(self.deal)
        # Fees are 15, so 485 of the 500 stays. The target brings 40.
        self.assertEqual(result["retainedFinancingCashMinor"], "485")
        self.assertEqual(result["closingBalanceSheet"]["cashMinor"], "525")
        self.deal["existingCashUseMinor"] = "501"
        self.refused("EXISTING_CASH_EXCEEDED", merger, self.deal)

    def test_break_even_saving_when_the_target_is_owned_half_the_year(self):
        self.deal.update(periodStart="2024-01-01", periodEndExclusive="2025-01-01")
        self.close_on("2024-07-02")
        result = accretion_dilution({"transaction": self.deal})
        # Profit is 100 + 20 + 10 - 5 - 0.15 - 15 = 109.85 on 115 average shares.
        # Matching 1 per share needs 5.15 more. Half a year gives that at 10.30 a
        # year, on top of the 20 already in the deal.
        self.assertEqual(
            result["breakEvenFullPeriodAfterTaxSynergyMinor"],
            {"numerator": "303", "denominator": "10"},
        )
        self.assertEqual(result["breakEvenEpsResidual"]["numerator"], "0")


class ConversionLimits(Limits):
    def setUp(self):
        self.safe, _, _, self.post, self.note = copy.deepcopy(cases("conversion"))

    def changed(self, config, **values):
        config = copy.deepcopy(config)
        config["instruments"][0].update(values)
        return config

    def test_shares_and_price_are_above_zero(self):
        self.refused(
            "CONVERSION_SHARE_POLICY",
            convert_instruments,
            {**self.safe, "baseCapitalizationShares": "0"},
        )
        for price in (("0", "1"), ("1", "0")):
            config = copy.deepcopy(self.safe)
            config["roundPriceExactMinorPerShare"] = dict(
                zip(("numerator", "denominator"), price)
            )
            with self.subTest(price):
                self.refused("POSITIVE_PRICE_REQUIRED", convert_instruments, config)

    def test_number_of_instruments(self):
        row = self.safe["instruments"][0]
        self.safe["instruments"] = [{**row, "id": f"safe{i}"} for i in range(10)]
        # Each converts 100 at the cap price of 1.
        self.assertEqual(
            convert_instruments(self.safe)["totalConversionShares"],
            {"numerator": "1000", "denominator": "1"},
        )
        self.safe["instruments"].append({**row, "id": "safe10"})
        self.refused("INSTRUMENT_LIMIT", convert_instruments, self.safe)
        self.safe["instruments"] = [row, row]
        self.refused("DUPLICATE_INSTRUMENT", convert_instruments, self.safe)

    def test_dates(self):
        convert_instruments(self.changed(self.safe, issuedOn="2026-01-31"))
        self.refused(
            "CONVERSION_DATE_ORDER",
            convert_instruments,
            self.changed(self.safe, issuedOn="2026-02-01"),
        )
        convert_instruments(self.changed(self.note, maturityDate="2026-01-31"))
        self.refused(
            "MATURITY_CONVERSION_TERMS_REQUIRED",
            convert_instruments,
            self.changed(self.note, maturityDate="2026-01-30"),
        )

    def test_amounts_and_terms(self):
        for config, change, code in (
            (self.safe, {"principalMinor": "0"}, "POSITIVE_PRINCIPAL_REQUIRED"),
            (self.safe, {"capMinor": "0"}, "POSITIVE_CAP_REQUIRED"),
            (self.note, {"interestTreatment": "none"}, "UNRESOLVED_NOTE_CLAUSE"),
            (self.note, {"maturityDate": None}, "UNRESOLVED_NOTE_CLAUSE"),
        ):
            with self.subTest(change):
                self.refused(code, convert_instruments, self.changed(config, **change))

    def test_holders_cannot_convert_into_the_whole_company(self):
        for row in self.post["instruments"]:
            row["principalMinor"] = "500"  # two halves of a cap of 1,000
        self.refused(
            "CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION",
            convert_instruments,
            self.post,
        )

    def test_a_cap_equal_to_the_round_price_is_a_tie(self):
        # 2,000 over 1,000 shares is the round price of 2.
        tie = self.changed(self.safe, capMinor="2000", discountPpm=0)
        row = convert_instruments(tie)["instruments"][0]
        self.assertEqual(row["bindingRule"], "cap_discount_tie")
        # Post-money: 100 at a price of 2 adds 50 shares, and 2,100 / 1,050 is 2.
        self.post["instruments"].pop()
        tie = self.changed(self.post, capMinor="2100")
        row = convert_instruments(tie)["instruments"][0]
        self.assertEqual(row["bindingRule"], "cap_discount_tie")
        self.assertEqual(row["conversionShares"], {"numerator": "50", "denominator": "1"})


class CapTableLimits(Limits):
    def setUp(self):
        self.round, _, self.ledger = copy.deepcopy(cases("cap-table"))
        self.grant = self.ledger["events"][0]

    def after_grant(self, kind, **payload):
        """100 options granted, 40 vested, from a pool of 200; then one event."""
        event = {
            "id": "next",
            "date": "2026-02-01",
            "type": kind,
            "payload": {"awardId": "award", **payload},
        }
        return {**copy.deepcopy(self.ledger), "events": [self.grant, event]}

    def test_dates(self):
        config = {**self.round, "asOfDate": "2025-12-31", "events": []}
        self.refused("DATE_ORDER", cap_table, config)
        self.round["events"][0]["date"] = "2026-12-31"
        cap_table(self.round)
        self.round["events"][0]["date"] = "2027-01-01"
        self.refused("EVENT_DATE_ORDER", cap_table, self.round)

    def test_lists(self):
        rows = [{"holder": f"h{i}", "shares": "1"} for i in range(1001)]
        config = {**self.round, "events": [], "positions": rows[:1000]}
        self.assertEqual(cap_table(config)["outstandingShares"], "1000")
        self.refused("LEDGER_LIMIT", cap_table, {**config, "positions": rows})
        award = self.grant["payload"]
        option = {"id": "safe", "kind": "safe"}
        for key, value, code in (
            ("positions", [rows[0], rows[0]], "DUPLICATE_HOLDER"),
            ("awards", [award, award], "DUPLICATE_AWARD"),
            ("awards", [{**award, "vestedShares": "101"}], "VESTING_EXCEEDS_AWARD"),
            ("unresolvedInstruments", [option, option], "DUPLICATE_INSTRUMENT"),
        ):
            with self.subTest(code):
                self.refused(code, cap_table, {**config, key: value})

    def test_grant_uses_at_most_the_pool(self):
        self.ledger["events"] = [self.grant]
        self.grant["payload"]["shares"] = "200"
        self.assertEqual(cap_table(self.ledger)["unallocatedPoolShares"], "0")
        self.grant["payload"]["shares"] = "201"
        self.refused("POOL_EXHAUSTED", cap_table, self.ledger)

    def test_vesting_and_exercise(self):
        award = cap_table(self.after_grant("vest", shares="60"))["awards"][0]
        self.assertEqual((award["shares"], award["vestedShares"]), ("100", "100"))
        for kind, shares, code in (
            ("vest", "61", "VESTING_EXCEEDS_AWARD"),
            ("exercise", "41", "UNVESTED_EXERCISE"),
        ):
            with self.subTest(kind):
                self.refused(code, cap_table, self.after_grant(kind, shares=shares))
        config = self.after_grant("exercise", shares="1")
        config["events"][1]["payload"]["awardId"] = "other"
        self.refused("UNKNOWN_AWARD", cap_table, config)

    def test_cancellation(self):
        result = cap_table(
            self.after_grant(
                "cancel", shares="70", vestedShares="10", returnToPool=False
            )
        )
        # 60 unvested and 10 vested options go. The pool keeps its other 100, so the
        # full count drops from 1,200 to 1,130.
        award = result["awards"][0]
        self.assertEqual((award["shares"], award["vestedShares"]), ("30", "30"))
        self.assertEqual(result["unallocatedPoolShares"], "100")
        self.assertEqual(result["knownFullyDilutedShares"], "1130")
        self.assertEqual(result["trace"][1]["fullyDilutedResidualShares"], "0")
        for shares, vested in (("70", "9"), ("10", "11")):
            config = self.after_grant(
                "cancel", shares=shares, vestedShares=vested, returnToPool=True
            )
            with self.subTest(shares):
                self.refused("INVALID_CANCELLATION", cap_table, config)

    def test_round_terms(self):
        for change in (
            {"pricingBasis": "outstanding_only"},
            {"preMoneyMinor": "0"},
            {"investmentMinor": "0"},
        ):
            config = copy.deepcopy(self.round)
            config["events"][0]["payload"].update(change)
            with self.subTest(change):
                self.refused("ROUND_TERMS_REQUIRED", cap_table, config)
        self.round["positions"] = []
        self.round["events"][0]["payload"]["poolTiming"] = "post_money"
        self.refused("EMPTY_PRICING_DENOMINATOR", cap_table, self.round)


if __name__ == "__main__":
    unittest.main()
