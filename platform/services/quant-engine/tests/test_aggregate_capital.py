from copy import deepcopy
from decimal import Decimal
from fractions import Fraction
import unittest

from gefi_quant.aggregate_capital import aggregate_capital_sensitivity
from gefi_quant.reference_common import NumericalError


def portfolio():
    components = {
        key: {"sourceId": f"{key}-terms", "preFloorMinor": str(pre), "standardizedMinor": str(standard)}
        for key, pre, standard in (
            ("credit", 450, 650), ("market", 20, 100), ("operational", 80, 170),
            ("cva", 50, 80), ("other", 0, 0),
        )
    }
    return {
        "currency": "EUR", "minorDigits": 2, "reportingDate": "2026-12-07",
        "riskComponents": components, "requestedAssurance": "none",
        "capital": {"cet1Minor": "70", "at1Minor": "0", "tier2Minor": "0"},
        "policy": {
            "id": "reference", "version": "2026.1", "jurisdiction": "illustration",
            "sourceId": "illustrative-policy-source", "effectiveFrom": "2026-01-01",
            "effectiveUntil": "2027-01-01", "floorFactor": "0.65",
            "minimumRates": {"cet1": "0.045", "tier1": "0.06", "total": "0.08"},
            "buffers": [
                {"id": "conservation", "sourceId": "illustration", "rate": "0.025"},
                {"id": "countercyclical", "sourceId": "illustration", "rate": "0.01"},
            ],
        },
    }


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class AggregateCapitalTests(unittest.TestCase):
    def test_aggregate_floor_and_binding_buffer_under_two_supplied_factors(self):
        model = portfolio()
        original = deepcopy(model)
        for factor, expected_denominator, expected_headroom in (
            ("0.65", 650, "-4.75"), ("0.55", 600, "1"),
        ):
            model["policy"]["floorFactor"] = factor
            with self.subTest(factor=factor):
                result = aggregate_capital_sensitivity(model)
                denominator = max(Decimal(600), Decimal(1000) * Decimal(factor))
                self.assertEqual(denominator, expected_denominator)
                self.assertEqual(exact(result["rwaDenominatorMinor"]), denominator)
                self.assertEqual(exact(result["floorUpliftMinor"]), denominator - 600)
                self.assertEqual(exact(result["bufferHeadroomMinor"]), Decimal(expected_headroom))
                self.assertEqual(result["bindingBufferTiers"], ["total"])
                for tier, requirement in [("cet1", "0.08"), ("tier1", "0.095"), ("total", "0.115")]:
                    row = result["capitalTiers"][tier]
                    self.assertEqual(exact(row["minimumPlusBuffersRate"]), Decimal(requirement))
                    self.assertEqual(exact(row["capitalRatio"]), Fraction(70, int(denominator)))
                    self.assertEqual(exact(row["headroomMinor"]), Decimal(70) - denominator * Decimal(requirement))
                self.assertEqual(result["regulatoryStatus"], "research_assumptions_unreviewed")
                self.assertEqual(result["experimentStatus"], "not_run")
        original["policy"]["floorFactor"] = "0.55"
        self.assertEqual(model, original)

    def test_floor_is_not_summed_across_risk_classes(self):
        model = portfolio()
        result = aggregate_capital_sensitivity(model)
        individual_floor_then_sum = Decimal("0.65") * (100 + 170 + 80) + 450
        self.assertEqual(individual_floor_then_sum, Decimal("677.5"))
        self.assertEqual(exact(result["rwaDenominatorMinor"]), 650)

    def test_fractional_minor_units_and_large_aggregates_remain_exact(self):
        model = portfolio()
        model["riskComponents"]["market"]["standardizedMinor"] = "101"
        result = aggregate_capital_sensitivity(model)
        self.assertEqual(exact(result["rwaDenominatorMinor"]), Fraction(13013, 20))
        model["riskComponents"]["credit"]["preFloorMinor"] = "9223372036854775807"
        model["riskComponents"]["market"]["preFloorMinor"] = "9007199254740993"
        result = aggregate_capital_sensitivity(model)
        self.assertEqual(result["preFloorRwaMinor"], str(2**63 - 1 + 2**53 + 1 + 130))

    def test_cet1_still_binds_with_sufficient_additional_capital(self):
        model = portfolio()
        model["capital"].update(cet1Minor="50", at1Minor="30", tier2Minor="30")
        result = aggregate_capital_sensitivity(model)
        self.assertEqual(result["bindingBufferTiers"], ["cet1"])
        self.assertEqual(exact(result["bufferHeadroomMinor"]), -2)
        self.assertEqual(result["bufferAssumptions"]["conservation"]["sourceId"], "illustration")

    def test_zero_rwa_never_claims_capital_ratios(self):
        model = portfolio()
        for item in model["riskComponents"].values():
            item.update(preFloorMinor="0", standardizedMinor="0")
        result = aggregate_capital_sensitivity(model)
        self.assertEqual(result["ratioStatus"], "unavailable_zero_rwa")
        self.assertTrue(all(tier["capitalRatio"] is None for tier in result["capitalTiers"].values()))

    def test_absent_denominator_class_and_unapproved_proof_fail(self):
        model = portfolio()
        del model["riskComponents"]["cva"]
        with self.assertRaisesRegex(NumericalError, "INPUT_FIELDS"):
            aggregate_capital_sensitivity(model)
        model["requestedAssurance"] = "proof_required"
        self.assertEqual(aggregate_capital_sensitivity(model)["code"], "UNSUPPORTED_CAPABILITY")

    def test_dated_policy_and_invalid_factors_refused(self):
        for expected, change in (
            ("POLICY_OUTSIDE_EFFECTIVE_DATES", dict(effectiveUntil="2026-12-07")),
            ("FLOOR_FACTOR_RANGE", dict(floorFactor="1.01")),
            ("CAPITAL_MINIMUM_ORDER", dict(minimumRates={"cet1": "0.07", "tier1": "0.06", "total": "0.08"})),
        ):
            with self.subTest(expected=expected):
                model = portfolio()
                model["policy"].update(change)
                with self.assertRaisesRegex(NumericalError, expected):
                    aggregate_capital_sensitivity(model)
