"""GF-M27 recapitalization-equity-rounds-1.0.0: post-transaction shares by financing round (#140)."""

import copy
import json
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.cap_table import cap_table
from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization_funding_priority
from gefi_quant.recapitalization_equity_rounds import recapitalization_equity_rounds

STUDIES = Path(__file__).resolve().parent / "reference_studies"


def hand_case():
    """The frozen full-refinance case with 100 of equity, and a ledger whose closing-date round raises that 100."""
    recap = json.loads((STUDIES / "recapitalization-2026-12-04-inputs.json").read_text())["cases"][0]["input"]
    recap = {**recap, "equityInjectionMinor": "100"}
    ledger = {
        "currency": "USD", "minorDigits": 2, "openingDate": "2026-01-01", "asOfDate": "2026-12-31",
        "securityPolicy": "single_common_class_whole_shares_no_treasury",
        "positions": [{"holder": "founder", "shares": "800"}], "awards": [], "unallocatedPoolShares": "200",
        "unresolvedInstruments": [],
        "events": [
            {"id": "recap-equity", "date": "2026-01-01", "type": "round", "payload": {
                "investor": "sponsor", "preMoneyMinor": "1000", "investmentMinor": "100", "poolTopupShares": "0",
                "poolTiming": "post_money", "pricingBasis": "known_fully_diluted_including_unallocated"}},
            {"id": "growth", "date": "2026-06-01", "type": "round", "payload": {
                "investor": "growth", "preMoneyMinor": "2200", "investmentMinor": "550", "poolTopupShares": "100",
                "poolTiming": "pre_money", "pricingBasis": "known_fully_diluted_including_unallocated"}},
        ],
    }
    return {"recapitalization": recap, "capTable": ledger}


class RecapitalizationEquityRoundsTests(unittest.TestCase):
    def test_hand_case(self):
        case = hand_case()
        original = copy.deepcopy(case)
        result = recapitalization_equity_rounds(case)
        self.assertEqual(case, original)
        self.assertEqual((result["model"], result["modelVersion"], result["compositionStatus"]),
                         ("GF-M27", "recapitalization-equity-rounds-1.0.0", "computed"))
        self.assertEqual(result["recapitalization"], recapitalization_funding_priority(copy.deepcopy(case["recapitalization"])))
        # Sources 20 + 100 + 200 = 320; payoff 110 and fees 5; distribution 100; retained 105.
        self.assertEqual((result["recapitalization"]["sourcesMinor"], result["recapitalization"]["distributionMinor"],
                          result["recapitalization"]["retainedCashMinor"]), ("320", "100", "105"))
        self.assertEqual((result["equityInjectionMinor"], result["closingRoundsInvestmentMinor"],
                          result["equityReconciliationResidualMinor"]), ("100", "100", "0"))
        # Round 1 (closing): fully diluted 800 + 200 = 1000, price 1000/1000 = 1, 100 shares -> 900 / 1100.
        # Round 2: pre-money pool top-up 100, price 2200/1200 = 11/6, 550 / (11/6) = 300 shares -> 1200 / 1500.
        rows = [(r["eventId"], r["atRecapitalizationClosing"], r["priceExactMinorPerShare"], r["newShares"],
                 r["outstandingSharesBefore"], r["outstandingSharesAfter"], r["knownFullyDilutedSharesBefore"],
                 r["knownFullyDilutedSharesAfter"]) for r in result["rounds"]]
        self.assertEqual(rows, [
            ("recap-equity", True, {"numerator": "1", "denominator": "1"}, "100", "800", "900", "1000", "1100"),
            ("growth", False, {"numerator": "11", "denominator": "6"}, "300", "900", "1200", "1100", "1500"),
        ])
        post = result["postTransaction"]
        self.assertEqual((post["outstandingShares"], post["knownFullyDilutedShares"], post["unallocatedPoolShares"],
                          post["ownershipResidualShares"]), ("1200", "1500", "300", "0"))
        owned = {r["holder"]: Fraction(int(r["outstandingOwnership"]["numerator"]),
                                       int(r["outstandingOwnership"]["denominator"])) for r in post["ownership"]}
        self.assertEqual(owned, {"founder": Fraction(2, 3), "sponsor": Fraction(1, 12), "growth": Fraction(1, 4)})
        self.assertEqual(post["ownership"], cap_table(copy.deepcopy(case["capTable"]))["ownership"])

    def test_no_equity_and_no_rounds(self):
        case = hand_case()
        case["recapitalization"]["equityInjectionMinor"] = "0"
        case["capTable"]["events"] = []
        result = recapitalization_equity_rounds(case)
        self.assertEqual((result["compositionStatus"], result["rounds"], result["postTransaction"]["outstandingShares"]),
                         ("computed", [], "800"))

    def test_blocked_recapitalization_withholds_rounds(self):
        case = hand_case()
        facility = case["recapitalization"]["proposedDebt"]["facilities"][0]
        facility["openingPrincipalMinor"] = facility["commitmentMinor"] = "0"
        case["recapitalization"]["equityInjectionMinor"] = "0"
        case["capTable"]["events"] = case["capTable"]["events"][1:]
        result = recapitalization_equity_rounds(case)
        self.assertTrue(result["recapitalization"]["computationStatus"].startswith("blocked"))
        self.assertEqual((result["compositionStatus"], result["rounds"], result["postTransaction"]),
                         ("blocked_recapitalization", None, None))

    def test_refusals(self):
        def refuse(mutate, code):
            case = hand_case()
            mutate(case)
            with self.assertRaises(NumericalError) as raised:
                recapitalization_equity_rounds(case)
            self.assertEqual(raised.exception.code, code)

        cases = {
            "closing rounds short of the injection": (
                lambda c: c["recapitalization"].update(equityInjectionMinor="90"), "EQUITY_ROUND_RECONCILIATION"),
            "closing round moved off the closing date": (
                lambda c: c["capTable"]["events"][0].update(date="2026-01-02"), "EQUITY_ROUND_RECONCILIATION"),
            "currency mismatch": (lambda c: c["capTable"].update(currency="EUR"), "RECAP_CAP_TABLE_CONTEXT"),
            "ledger starts after closing": (
                lambda c: c["capTable"].update(openingDate="2026-01-02") or c["capTable"]["events"].pop(0),
                "RECAP_CAP_TABLE_CONTEXT"),
            "extra key": (lambda c: c.update(note="x"), "INPUT_FIELDS"),
            "fractional shares": (
                lambda c: c["capTable"]["events"][1]["payload"].update(investmentMinor="551"),
                "FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED"),
        }
        for name, (mutate, code) in cases.items():
            with self.subTest(name=name):
                refuse(mutate, code)


if __name__ == "__main__":
    unittest.main()
