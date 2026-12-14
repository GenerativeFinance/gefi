from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.ipo import ipo
from gefi_quant.ipo_comparables import ipo_comparables
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("ipo-fixtures.json")


def worked_inputs():
    offering = json.loads(FIXTURE.read_text())["cases"][0]["input"]
    peers = [
        {"id": name, "sourceId": f"synthetic-{name}", "availableDate": date, "enterpriseValueMinor": ev,
         "ltmEbitdaMinor": ebitda}
        for name, date, ev, ebitda in (
            ("A", "2025-12-29", "400", "100"),
            ("B", "2025-12-30", "600", "100"),
            ("C", "2025-12-31", "1000", "100"),
            ("late", "2026-01-01", "90000", "100"),
            ("lossmaking", "2025-12-29", "600", "-10"),
        )
    ]
    return {
        "offering": offering,
        "market": {"currency": "USD", "minorDigits": 2, "informationCutoff": "2025-12-31", "dataClass": "synthetic",
                   "target": {"ltmEbitdaMinor": "200", "netDebtMinor": "300", "otherSeniorClaimsMinor": "100"}, "peers": peers},
        "requestedAssurance": "none",
    }


def worked_expectations():
    return {
        "computationStatus": "computed",
        "eligiblePeerCount": 3,
        "evToEbitdaRange": {
            "minimum": {"numerator": "4", "denominator": "1"},
            "median": {"numerator": "6", "denominator": "1"},
            "maximum": {"numerator": "10", "denominator": "1"},
            "spread": {"numerator": "6", "denominator": "1"},
        },
        "offeringAtSuppliedPrices": {
            "preOfferingCommonShares": "100", "postOfferingCommonShares": "123", "shareResidual": "0",
            "publicOwnership": {"numerator": "35", "denominator": "123"},
            "primaryDilutionFraction": {"numerator": "23", "denominator": "123"},
        },
        "comparableScenarios": [
            {
                "name": name,
                "enterpriseValueMinorExact": {"numerator": ev, "denominator": "1"},
                "preIssueEquityMinorExact": {"numerator": equity, "denominator": "1"},
                "postedPriceMinorPerShare": price, "preIssueCommonShares": "100",
                "offeringAtComparablePrice": {
                    "issuerNetProceedsMinor": issuer, "sellerNetProceedsMinor": seller, "proceedsResidualMinor": "0",
                },
            }
            for name, ev, equity, price, issuer, seller in (
                ("downside", "800", "400", "4", "81", "43"),
                ("base", "1200", "800", "8", "166", "87"),
                ("upside", "2000", "1600", "16", "337", "177"),
            )
        ],
    }


class IpoComparablesTests(unittest.TestCase):
    def test_hand_equity_price_fee_and_share_bridge(self):
        data = worked_inputs()
        original = deepcopy(data)
        result = ipo_comparables(data)
        assert_subset(worked_expectations(), result, 0)
        self.assertEqual(result["offeringAtSuppliedPrices"], ipo(original["offering"]))
        self.assertEqual([(row["id"], row["reason"]) for row in result["peers"] if row["status"] == "excluded"],
                         [("late", "published_after_cutoff"), ("lossmaking", "nonpositive_enterprise_value_or_ebitda")])
        self.assertEqual(data, original)
        self.assertEqual(result, ipo_comparables(original))

    def test_even_median_and_half_even_share_prices(self):
        data = worked_inputs()
        data["market"]["peers"] = data["market"]["peers"][:2]
        data["market"]["target"].update(ltmEbitdaMinor="100", netDebtMinor="0", otherSeniorClaimsMinor="50")
        result = ipo_comparables(data)
        self.assertEqual(result["evToEbitdaRange"]["median"], {"numerator": "5", "denominator": "1"})
        scenario = result["comparableScenarios"][1]
        self.assertEqual(scenario["priceMinorPerShareExact"], {"numerator": "9", "denominator": "2"})
        self.assertEqual(scenario["postedPriceMinorPerShare"], "4")
        self.assertEqual(scenario["offeringAtComparablePrice"]["priceMinorPerShare"], "4")

    def test_nonpositive_equity_and_subunit_prices_are_unavailable(self):
        data = worked_inputs()
        data["market"]["target"].update(netDebtMinor="1099")
        result = ipo_comparables(data)
        low, base, high = result["comparableScenarios"]
        self.assertEqual(low["reason"], "nonpositive_preissue_equity")
        self.assertEqual(base["reason"], "price_below_posting_unit")
        self.assertEqual(base["preIssueEquityMinorExact"], {"numerator": "1", "denominator": "1"})
        self.assertIsNone(base["offeringAtComparablePrice"])
        self.assertEqual(high["postedPriceMinorPerShare"], "8")

    def test_missing_comparable_basis_never_extrapolates(self):
        data = worked_inputs()
        data["market"]["peers"] = data["market"]["peers"][-2:]
        outcome = ipo_comparables(data)
        self.assertEqual(outcome["reason"], "no_eligible_comparables")
        self.assertIsNone(outcome["evToEbitdaRange"])
        data = worked_inputs()
        data["market"]["target"]["ltmEbitdaMinor"] = "0"
        outcome = ipo_comparables(data)
        self.assertEqual(outcome["reason"], "nonpositive_target_ebitda")
        self.assertEqual(outcome["comparableScenarios"], [])
        self.assertEqual(len(outcome["offeringAtSuppliedPrices"]["priceSensitivity"]), 2)

    def test_fees_can_block_a_derived_price(self):
        data = worked_inputs()
        data["offering"]["issuerFixedFeesMinor"] = "105"
        result = ipo_comparables(data)
        low = result["comparableScenarios"][0]["offeringAtComparablePrice"]
        self.assertEqual(low["computationStatus"], "blocked_fee_funding")
        self.assertEqual(low["issuerFundingGapMinor"], "19")
        self.assertEqual(low["sellerNetProceedsMinor"], "43")

    def test_scope_cutoff_duplicate_inputs_and_proof(self):
        for mutate, code in (
            (lambda value: value["market"].update(currency="EUR"), "IPO_COMPARABLE_MONEY_CONTEXT"),
            (lambda value: value["market"].update(minorDigits=0), "IPO_COMPARABLE_MONEY_CONTEXT"),
            (lambda value: value["market"].update(informationCutoff="2026-01-01"), "IPO_COMPARABLE_CUTOFF"),
            (lambda value: value["market"]["peers"][1].update(id="A"), "DUPLICATE_ID"),
            (lambda value: value["market"].update(dataClass="unknown"), "IPO_COMPARABLE_DATA_CLASS"),
        ):
            with self.subTest(code=code):
                data = worked_inputs()
                mutate(data)
                with self.assertRaises(NumericalError) as error:
                    ipo_comparables(data)
                self.assertEqual(error.exception.code, code)
        self.assertEqual(ipo_comparables({**worked_inputs(), "requestedAssurance": "proof_required"})["code"],
                         "UNSUPPORTED_CAPABILITY")
