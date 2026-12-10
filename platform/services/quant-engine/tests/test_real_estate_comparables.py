from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.real_estate import underwrite_acquisition
from gefi_quant.real_estate_comparables import underwrite_acquisition_comparables
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("reference_studies") / "real-estate-2026-12-04-inputs.json"


def worked_inputs():
    acquisition = json.loads(FIXTURE.read_text())["cases"][0]["input"]
    eligible = [
        {"id": name, "sourceId": f"synthetic-{name}", "sourceUse": "scenario_comparison_permitted",
         "submarketId": "sample-city", "assetClass": "industrial", "closingDate": "2025-11-20",
         "availableDate": "2025-11-22", "priceMinor": "1000", "forwardNoiMinor": noi}
        for name, noi in (("A", "80"), ("B", "100"), ("C", "125"))
    ]
    example = eligible[0]
    extras = [
        {**example, "id": "later", "availableDate": "2026-01-01"},
        {**example, "id": "stale", "closingDate": "2024-11-20", "availableDate": "2024-11-22"},
        {**example, "id": "office", "assetClass": "office"},
        {**example, "id": "unknown", "sourceUse": "unknown", "priceMinor": None, "forwardNoiMinor": None},
        {**example, "id": "restricted", "sourceUse": "not_permitted", "priceMinor": None, "forwardNoiMinor": None},
        {**example, "id": "negative-noi", "forwardNoiMinor": "-1"},
    ]
    return {"acquisition": acquisition, "market": {
        "currency": "USD", "minorDigits": 2, "submarketId": "sample-city", "assetClass": "industrial",
        "informationCutoff": "2025-12-31", "maximumAgeDays": 90, "dataClass": "synthetic", "comparables": eligible + extras,
    }, "requestedAssurance": "none"}


def worked_expectations():
    return {
        "computationStatus": "computed",
        "comparableCoverage": {"count": 3},
        "predictiveAccuracy": {"status": "unavailable", "reason": "no_held_out_observed_transactions"},
        "exitScenarios": [
            {"name": name, "exitCapRatePpm": ppm, "capitalizationRateExact": {"numerator": num, "denominator": den},
             "exit": {"grossSaleMinor": gross, "equityExitAfterPayoffRequirementMinor": equity, "exitResidualMinor": "0"}}
            for name, ppm, num, den, gross, equity in (
                ("downside", 125_000, "1", "8", "800", "200"),
                ("base", 100_000, "1", "10", "1000", "400"),
                ("upside", 80_000, "2", "25", "1250", "650"),
            )
        ],
    }


class RealEstateComparablesTests(unittest.TestCase):
    def test_hand_exit_values_payoff_and_noi_coverage(self):
        data = worked_inputs()
        original = deepcopy(data)
        result = underwrite_acquisition_comparables(data)
        assert_subset(worked_expectations(), result, 0)
        self.assertEqual(result["acquisitionAtSuppliedRates"], underwrite_acquisition(data["acquisition"]))
        self.assertEqual(result["acquisitionAtSuppliedRates"]["periods"][0]["noiMinor"], "100")
        self.assertEqual(result["acquisitionAtSuppliedRates"]["periods"][0]["dscr"],
                         {"status": "finite", "numerator": "5", "denominator": "3"})
        self.assertEqual(data, original)
        self.assertEqual(result, underwrite_acquisition_comparables(original))

    def test_dated_market_and_rights_exclusions_are_visible(self):
        result = underwrite_acquisition_comparables(worked_inputs())
        excluded = {row["id"]: row["reason"] for row in result["comparableCoverage"]["comparables"] if row["status"] == "excluded"}
        self.assertEqual(excluded, {
            "later": "published_after_cutoff", "stale": "stale_transaction", "office": "different_submarket_or_asset_class",
            "unknown": "source_use_unknown", "restricted": "source_use_not_permitted", "negative-noi": "nonpositive_price_or_noi",
        })

    def test_degenerate_rate_no_peers_and_no_default_exit_are_distinct(self):
        data = worked_inputs()
        data["market"]["comparables"] = data["market"]["comparables"][3:]
        result = underwrite_acquisition_comparables(data)
        self.assertEqual(result["computationStatus"], "unavailable_no_eligible_comparables")
        self.assertEqual(result["exitScenarios"], [])

        data = worked_inputs()
        data["market"]["comparables"][2]["forwardNoiMinor"] = "1001"
        result = underwrite_acquisition_comparables(data)
        self.assertEqual(result["exitScenarios"][0]["reason"], "cap_rate_outside_underwriting_range")
        self.assertIsNone(result["exitScenarios"][0]["exit"])
        self.assertIsNotNone(result["exitScenarios"][1]["exit"])

        data = worked_inputs()
        data["acquisition"]["equityContributionMinor"] = "300"
        result = underwrite_acquisition_comparables(data)
        self.assertEqual(result["computationStatus"], "unavailable_comparable_exit")
        self.assertEqual(result["acquisitionAtSuppliedRates"]["computationStatus"], "blocked_default_terms_required")
        self.assertTrue(all(scenario["reason"] == "upstream_exit_unavailable" for scenario in result["exitScenarios"]))

    def test_insufficient_sale_for_payoff_keeps_gap_and_no_irr(self):
        data = worked_inputs()
        data["acquisition"]["exitNextYearNoiMinor"] = "20"
        result = underwrite_acquisition_comparables(data)
        downside = result["exitScenarios"][0]["exit"]
        self.assertEqual((downside["grossSaleMinor"], downside["exitFundingGapMinor"]), ("160", "440"))
        self.assertEqual(downside["investorIrr"], {"status": "unavailable", "reason": "unfunded_scenario"})

    def test_wrong_currency_cutoff_and_dates_rejected(self):
        for mutate, code in (
            (lambda value: value["market"].update(currency="EUR"), "RE_COMPARABLE_MONEY_CONTEXT"),
            (lambda value: value["market"].update(minorDigits=0), "RE_COMPARABLE_MONEY_CONTEXT"),
            (lambda value: value["market"].update(informationCutoff="2026-01-01"), "RE_COMPARABLE_CUTOFF"),
            (lambda value: value["market"]["comparables"][0].update(availableDate="2025-10-01"), "RE_COMPARABLE_DATE_ORDER"),
            (lambda value: value["market"]["comparables"][0].update(sourceUse="licensed"), "RE_COMPARABLE_SOURCE_USE"),
        ):
            with self.subTest(code=code):
                data = worked_inputs()
                mutate(data)
                with self.assertRaises(NumericalError) as error:
                    underwrite_acquisition_comparables(data)
                self.assertEqual(error.exception.code, code)
        blocked = underwrite_acquisition_comparables({**worked_inputs(), "requestedAssurance": "proof_required"})
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")
