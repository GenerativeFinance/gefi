from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.renewable_ppa_project import renewable_ppa_project
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("renewable-fixtures.json")


def combined_input(negative_rule="settle_normally"):
    project = json.loads(FIXTURE.read_text())["cases"][0]["input"]["project"]
    project.update(periodDays=1, openingCashMinor="500")
    project["facilities"][0].update(
        commitmentMinor="100", openingPrincipalMinor="100", maturityDate="2026-01-03"
    )
    construction = project["periods"][0]
    construction.update(startDate="2026-01-01", endExclusive="2026-01-02", constructionCapexMinor="40")
    operation = deepcopy(construction)
    operation.update(
        startDate="2026-01-02", endExclusive="2026-01-03", phase="operation",
        cashOperatingCostMinor="20", constructionCapexMinor="0",
    )
    operation["debtActions"][0]["scheduledPrincipalMinor"] = "100"
    project["periods"].append(operation)
    settlement = {
        "currency": "USD", "minorDigits": 2, "capacityMilliMw": 1000,
        "contract": {
            "id": "example-contract", "sourceId": "synthetic-ppa-v1", "type": "financial_cfd_two_way",
            "strikeMinorPerMwh": "40", "volumeType": "pay_as_produced_share",
            "sharePpm": 1_000_000, "baseloadMw": None,
        },
        "negativePriceRule": negative_rule,
        "periods": [{
            "id": "2026-01-02",
            "blocks": [
                {"hours": 10, "generationMwh": "5", "referencePriceMinorPerMwh": "50"},
                {"hours": 14, "generationMwh": "8", "referencePriceMinorPerMwh": "-50"},
            ],
        }],
    }
    return {"project": project, "settlement": settlement, "requestedAssurance": "none"}


def reference_cases():
    normal = combined_input()
    suspended = combined_input("suspend_when_reference_negative")
    return [
        (
            "full-hedge", normal,
            "Market 5×50−8×50 = −150. Difference payment (40−50)×5+(40+50)×8 = 670. "
            "Net 520, less 20 expenses produces CFADS 500. Cash 500−40+500−100 = 860.",
            {"settled": "520", "cfads": "500", "closingCash": "860", "dscr": ("5", "1"), "expenses": "20"},
        ),
        (
            "negative-price-suspension", suspended,
            "Market cash is −150. Only the positive-price block is hedged, contributing −50. Net payment 200. "
            "CFADS is −220 after 20 expenses. Cash 500−40−220−100 = 140.",
            {"settled": "-200", "cfads": "-220", "closingCash": "140", "dscr": ("-11", "5"), "expenses": "220"},
        ),
    ]


def expected_fields(hand):
    signed = int(hand["settled"])
    ratio = {"status": "finite", "numerator": hand["dscr"][0], "denominator": hand["dscr"][1]}
    return {
        "computationStatus": "computed",
        "cashBridge": [{
            "startDate": "2026-01-02", "endExclusive": "2026-01-03", "includedInProjectFinance": True,
            "signedElectricityCashMinor": hand["settled"], "electricityReceiptsMinor": str(max(signed, 0)),
            "electricityPaymentsMinor": str(max(-signed, 0)), "operatingExpensesWithSettlementMinor": hand["expenses"],
        }],
        "projectFinance": {
            "debtTailMinor": "0",
            "periods": [
                {"phase": "construction", "closingCashMinor": "460", "cfadsMinor": "0", "cashResidualMinor": "0"},
                {"phase": "operation", "closingCashMinor": hand["closingCash"], "cfadsMinor": hand["cfads"],
                 "cashResidualMinor": "0", "debtServiceDueMinor": "100", "dscr": ratio, "llcr": ratio,
                 "covenantStatus": "breach" if signed < 0 else "compliant_with_declared_definitions"},
            ],
        },
    }


class RenewablePpaProjectTests(unittest.TestCase):
    def test_exact_cash_conservation_covenants_and_signed_settlement(self):
        for name, inputs, _, hand in reference_cases():
            with self.subTest(case=name):
                original = deepcopy(inputs)
                result = renewable_ppa_project(inputs)
                assert_subset(expected_fields(hand), result, 0)
                self.assertEqual(result["settlement"]["periods"][0]["totalRevenueMinor"], hand["settled"])
                self.assertEqual(inputs, original)
                self.assertEqual(renewable_ppa_project(inputs), result)

    def test_settlement_posts_half_even_once(self):
        supplied = combined_input()
        supplied["settlement"]["contract"]["strikeMinorPerMwh"] = "3"
        supplied["settlement"]["periods"][0]["blocks"] = [
            {"hours": 24, "generationMwh": "1.5", "referencePriceMinorPerMwh": "0"},
        ]
        result = renewable_ppa_project(supplied)
        self.assertEqual(result["settlement"]["periods"][0]["roundingAdjustmentMinor"],
                         {"numerator": "-1", "denominator": "2"})
        self.assertEqual(result["cashBridge"][0]["electricityReceiptsMinor"], "4")
        self.assertEqual(result["projectFinance"]["periods"][1]["cfadsMinor"], "-16")

    def test_default_preserves_future_settlement_as_unposted(self):
        supplied = combined_input()
        supplied["project"]["openingCashMinor"] = "40"
        supplied["project"]["periods"][0]["debtActions"][0]["scheduledPrincipalMinor"] = "100"
        result = renewable_ppa_project(supplied)
        self.assertEqual(result["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(len(result["projectFinance"]["periods"]), 1)
        self.assertFalse(result["cashBridge"][0]["includedInProjectFinance"])
        self.assertEqual(result["cashBridge"][0]["signedElectricityCashMinor"], "520")

    def test_terminal_unpaid_debt_blocks_completion(self):
        supplied = combined_input("suspend_when_reference_negative")
        supplied["project"]["openingCashMinor"] = "260"
        result = renewable_ppa_project(supplied)
        self.assertEqual(result["computationStatus"], "blocked_terminal_debt")
        self.assertEqual(result["projectFinance"]["debtTailMinor"], "100")

    def test_unbound_or_double_counted_cash_rejected(self):
        for mutate, code in (
            (lambda value: value["settlement"].update(currency="EUR"), "PPA_PROJECT_MONEY_CONTEXT"),
            (lambda value: value["settlement"].update(minorDigits=0), "PPA_PROJECT_MONEY_CONTEXT"),
            (lambda value: value["settlement"]["periods"][0].update(id="2026-01-01"), "PPA_PROJECT_PERIOD_BINDING"),
            (lambda value: value["settlement"]["periods"].clear(), "PPA_PROJECT_PERIOD_BINDING"),
            (lambda value: value["settlement"]["periods"][0]["blocks"][0].update(hours=9), "PPA_PROJECT_BLOCK_HOURS"),
            (lambda value: value["settlement"]["periods"][0]["blocks"][0].update(hours=11), "PPA_PROJECT_BLOCK_HOURS"),
            (lambda value: value["project"]["periods"][1].update(revenueMinor="1"), "PPA_PROJECT_REVENUE_ALREADY_SUPPLIED"),
        ):
            with self.subTest(code=code):
                supplied = combined_input()
                mutate(supplied)
                with self.assertRaises(NumericalError) as error:
                    renewable_ppa_project(supplied)
                self.assertEqual(error.exception.code, code)

    def test_physical_generation_envelope_and_proof_refusal(self):
        supplied = combined_input()
        supplied["settlement"]["periods"][0]["blocks"][0]["generationMwh"] = "11"
        with self.assertRaisesRegex(NumericalError, "GENERATION_ABOVE_ENVELOPE"):
            renewable_ppa_project(supplied)
        supplied["requestedAssurance"] = "proof_required"
        blocked = renewable_ppa_project(supplied)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertNotIn("projectFinance", blocked)
