from copy import deepcopy
from decimal import Decimal, ROUND_HALF_EVEN
from pathlib import Path
import json
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.debt import debt_schedule
from gefi_quant.debt_construction import construction_capitalization


def example():
    return {
        "currency": "USD", "minorDigits": 2, "openingCashMinor": "3000", "openingPrincipalMinor": "360000",
        "commitmentMinor": "400000", "annualCouponPpm": 120000, "dayCount": "ACT/360", "maturityDate": "2027-01-01",
        "requestedAssurance": "none",
        "periods": [
            {"startDate": "2026-01-01", "endExclusive": "2026-01-31", "constructionCapexMinor": "0",
             "sponsorFundingMinor": "0", "requestedDrawMinor": "0"},
            {"startDate": "2026-01-31", "endExclusive": "2026-03-02", "constructionCapexMinor": "0",
             "sponsorFundingMinor": "0", "requestedDrawMinor": "0"},
        ],
    }


class DebtConstructionTests(unittest.TestCase):
    def test_capitalizes_at_period_end_and_compounds_only_in_the_next_period(self):
        result = construction_capitalization(example())
        first, second = result["periods"]
        self.assertEqual([first["accruedInterestMinor"], second["accruedInterestMinor"]], ["3600", "3636"])
        self.assertEqual([first["closingPrincipalMinor"], second["closingPrincipalMinor"]], ["363600", "367236"])
        self.assertEqual(result["operatingHandoff"], {
            "startDate": "2026-03-02", "openingCashMinor": "3000", "openingPrincipalMinor": "367236",
            "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0",
        })

    def test_cap_excess_is_cash_pay_and_bridge_opens_the_existing_operating_engine(self):
        config = example()
        config.update(commitmentMinor="361000", periods=config["periods"][:1])
        result = construction_capitalization(config)
        row, = result["periods"]
        self.assertEqual([row[k] for k in ("capitalizedInterestMinor", "cashInterestPaidMinor", "closingCashMinor")],
                         ["1000", "2600", "400"])
        opening = result["operatingHandoff"]
        fixtures = Path(__file__).with_name("debt-fixtures.json")
        operating = json.loads(fixtures.read_text())["cases"][0]["input"]
        operating.update(openingCashMinor=opening["openingCashMinor"], sweepPpm=0, reserveCashMinor="0")
        facility, = operating["facilities"]
        facility.update(commitmentMinor="361000", maturityDate="2027-01-01",
                        dayCount="ACT/360", referenceFloorPpm=0, spreadPpm=120000, undrawnFeePpm=0,
                        ratePath=[{"effectiveDate": "2026-01-01", "referenceRatePpm": 0}],
                        **{key: opening[key] for key in ("openingPrincipalMinor", "openingUnpaidInterestMinor", "openingUnpaidFeesMinor")})
        operating["periods"] = [{"startDate": opening["startDate"], "endExclusive": "2026-03-02",
                                  "operatingCashFlowMinor": "4000", "actions": [{"facilityId": facility["id"],
                                  "drawMinor": "0", "scheduledPrincipalMinor": "0", "fixedFeeMinor": "0"}]}]
        period, = debt_schedule(operating)["periods"]
        self.assertEqual(period["facilities"][0]["interestPaidMinor"], "3610")
        self.assertEqual(period["closingCashMinor"], "790")

    def test_combined_unfunded_capex_and_cash_coupon_stop_the_path(self):
        config = example()
        config.update(commitmentMinor="361000", openingCashMinor="0")
        config["periods"][0].update(requestedDrawMinor="5000", constructionCapexMinor="1500")
        result = construction_capitalization(config)
        row, = result["periods"]
        self.assertEqual([row[k] for k in ("drawMinor", "deniedDrawMinor", "capitalizedInterestMinor",
                                          "unpaidInterestMinor", "fundingShortfallMinor")],
                         ["1000", "4000", "0", "3610", "4110"])
        self.assertEqual(result["code"], "CONSTRUCTION_FUNDING_REQUIRED")
        self.assertIsNone(result["operatingHandoff"])

    def test_half_even_interest_at_positive_ties(self):
        config = example()
        config.update(annualCouponPpm=6000, periods=config["periods"][:1])
        for opening, expected in (("1000", "0"), ("3000", "2")):
            with self.subTest(opening=opening):
                config["openingPrincipalMinor"] = opening
                self.assertEqual(construction_capitalization(config)["periods"][0]["accruedInterestMinor"], expected)

    def test_seeded_independent_decimal_and_balance_reconciliations(self):
        rng = random.Random(16020261207)
        config = example()
        config["periods"] = config["periods"][:1]
        for _ in range(80):
            balance, capacity, requested, rate = (rng.randrange(n) for n in (20_000, 20_000, 30_000, 1_000_001))
            config.update(openingPrincipalMinor=str(balance), commitmentMinor=str(balance + capacity), annualCouponPpm=rate)
            config["periods"][0]["requestedDrawMinor"] = str(requested)
            draw = min(capacity, requested)
            expected = int((Decimal((balance + draw) * rate) / Decimal(12_000_000)).quantize(Decimal("1"), rounding=ROUND_HALF_EVEN))
            row, = construction_capitalization(config)["periods"]
            self.assertEqual(int(row["accruedInterestMinor"]), expected)
            self.assertEqual(int(row["capitalizedInterestMinor"]), min(expected, capacity - draw))
            for key in ("cashResidualMinor", "principalResidualMinor", "interestResidualMinor"):
                self.assertEqual(row[key], "0")

    def test_fails_closed_on_missing_terms_gaps_maturity_and_proof(self):
        source = example()
        for bad, code in (
            ({k: v for k, v in source.items() if k != "dayCount"}, "INPUT_FIELDS"),
            ({**source, "maturityDate": "2026-03-02"}, "OPERATING_TERM_REQUIRED_AT_MATURITY"),
            ({**source, "commitmentMinor": "359999"}, "COMMITMENT_EXCEEDED"),
        ):
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                construction_capitalization(bad)
        gap = deepcopy(source)
        gap["periods"][1]["startDate"] = "2026-02-01"
        with self.assertRaisesRegex(NumericalError, "NONCONTIGUOUS_PERIODS"):
            construction_capitalization(gap)
        result = construction_capitalization({**source, "requestedAssurance": "proof_required"})
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
