"""Independent hand tables and forged-result gates for existing IPO mechanics."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.ipo import ipo
from gefi_quant.ipo_result_validation import validate_ipo_result
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset

ROOT = Path(__file__).resolve().parents[4]
FOLDER = Path(__file__).parent / "reference_studies"
POPULATION = FOLDER / "ipo-result-validation-v1-inputs.json"
PLAN = FOLDER / "ipo-result-validation-v1-plan.json"
CASES = json.loads(POPULATION.read_bytes())["cases"]


def mutation_cases(outputs):
    """Fixed corruption controls. No expected values are inferred from corruption."""
    source = outputs["mixed-conversion-endpoints"]
    cases = []
    def add(name, mutate, key="mixed-conversion-endpoints"):
        out = deepcopy(outputs[key]); mutate(out)
        cases.append((name, key, out))
    def redistribute(out):
        out["convertedSecurities"][0]["postSplitCommonShares"] = "59"
        out["convertedSecurities"][1]["postSplitCommonShares"] = "41"
    add("conversion-redistributed-total-unchanged", redistribute)
    add("security-identity-substituted", lambda out: out["convertedSecurities"][0].update(id="other-security"))
    add("low-endpoint-mislabelled", lambda out: out["priceSensitivity"][0].update(priceMinorPerShare="11"))
    add("high-endpoint-mislabelled", lambda out: out["priceSensitivity"][1].update(priceMinorPerShare="21"))
    add("missing-high-endpoint", lambda out: out["priceSensitivity"].pop())
    add("duplicated-low-endpoint", lambda out: out["priceSensitivity"].__setitem__(1, deepcopy(out["priceSensitivity"][0])))
    def move_cash(out):
        row = out["priceSensitivity"][0]
        row.update(issuerNetProceedsMinor="219", sellerNetProceedsMinor="100", issuerClosingCashMinor="219")
    add("seller-cash-redistributed-residual-still-zero", move_cash)
    def move_fees(out):
        row = out["priceSensitivity"][0]
        row.update(issuerUnderwritingMinor="15", sellerUnderwritingMinor="9", issuerNetProceedsMinor="210", sellerNetProceedsMinor="109", issuerClosingCashMinor="210")
    add("fee-redistribution-residual-still-zero", move_fees)
    add("secondary-only-cash-added-to-issuer", lambda out: out["priceSensitivity"][0].update(issuerClosingCashMinor="115"), "secondary-only")
    add("false-post-offer-shares", lambda out: out.update(postOfferingCommonShares="135"))
    add("false-share-residual", lambda out: out.update(shareResidual="1"))
    add("false-proceeds-residual", lambda out: out["priceSensitivity"][0].update(proceedsResidualMinor="1"))
    add("wrong-ownership", lambda out: out["publicOwnership"].update(numerator="36"))
    add("wrong-primary-dilution", lambda out: out["primaryDilutionFraction"].update(numerator="24"))
    add("earlier-lockup", lambda out: out["lockup"].update(expiryDate="2026-01-01"))
    add("wrong-lockup-retained", lambda out: out["lockup"].update(retainedShares="100"))
    add("suppressed-fee-block", lambda out: out["priceSensitivity"][0].update(computationStatus="computed"), "separate-issuer-and-seller-fee-gaps")
    add("issuer-gap-erased", lambda out: out["priceSensitivity"][1].update(issuerFundingGapMinor="0"), "separate-issuer-and-seller-fee-gaps")
    add("seller-gap-erased", lambda out: out["priceSensitivity"][0].update(sellerFeeGapMinor="0"), "separate-issuer-and-seller-fee-gaps")
    add("currency-swapped", lambda out: out.update(currency="EUR"))
    add("precision-swapped", lambda out: out.update(minorDigits=0))
    add("producer-version-substituted", lambda out: out.update(modelVersion="ipo-comparables-1.0.0"))
    add("wrong-price-interpretation", lambda out: out.update(pricingStatus="actual_pricing"))
    add("unknown-authority-flag", lambda out: out.update(approved=True))
    add("numeric-instead-of-exact-cash", lambda out: out["priceSensitivity"][0].update(issuerNetProceedsMinor=209))
    add("noncanonical-cash", lambda out: out["priceSensitivity"][0].update(issuerNetProceedsMinor="0209"))
    add("zero-ratio-denominator", lambda out: out["publicOwnership"].update(denominator="0"))
    assert source["shareResidual"] == "0"
    return cases


class IPOResultValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.outputs = {case["id"]: ipo(deepcopy(case["input"])) for case in CASES}
        cls.inputs = {case["id"]: case["input"] for case in CASES}

    def test_seven_frozen_hand_tables_and_genuine_complete_results(self):
        self.assertEqual(len(CASES), 7)
        for case in CASES:
            with self.subTest(case=case["id"]):
                out = self.outputs[case["id"]]
                assert_subset(case["expected"], out, 0)
                report = validate_ipo_result(case["input"], out)
                self.assertEqual(report["status"], "passed", report["failedPaths"])
                self.assertGreater(len(report["checks"]), 50)

    def test_split_adjusts_each_security_and_both_price_endpoints(self):
        before, after = self.outputs["mixed-conversion-endpoints"], self.outputs["two-for-one-price-adjustment"]
        self.assertEqual(after["preOfferingCommonShares"], "200")
        self.assertEqual(after["postOfferingCommonShares"], "246")
        self.assertEqual(after["convertedSecurities"], [{"id": "common", "postSplitCommonShares": "120"}, {"id": "preferred", "postSplitCommonShares": "80"}])
        self.assertEqual(before["publicOwnership"], after["publicOwnership"])
        self.assertEqual(before["primaryDilutionFraction"], after["primaryDilutionFraction"])
        for a, b in zip(before["priceSensitivity"], after["priceSensitivity"]):
            self.assertEqual(a, {**b, "priceMinorPerShare": str(2*int(b["priceMinorPerShare"]))})

    def test_nonidentity_conversion_and_split_have_exact_named_entitlements(self):
        out = self.outputs["conversion-and-three-for-two-split"]
        self.assertEqual(out["convertedSecurities"], [{"id": "common", "postSplitCommonShares": "90"}, {"id": "preferred", "postSplitCommonShares": "45"}])
        self.assertEqual(out["publicOwnership"], {"numerator": "6", "denominator": "49"})
        self.assertEqual(out["primaryDilutionFraction"], {"numerator": "4", "denominator": "49"})

    def test_all_27_fixed_corruptions_are_rejected(self):
        mutations = mutation_cases(self.outputs)
        self.assertEqual(len(mutations), 27)
        for name, case, out in mutations:
            with self.subTest(mutation=name):
                result = validate_ipo_result(self.inputs[case], out)
                self.assertEqual(result["status"], "failed")
                self.assertTrue(result["failedPaths"])

    def test_aggregate_share_total_does_not_hide_per_security_substitution(self):
        out = deepcopy(self.outputs["mixed-conversion-endpoints"])
        out["convertedSecurities"][0]["postSplitCommonShares"] = "59"
        out["convertedSecurities"][1]["postSplitCommonShares"] = "41"
        self.assertEqual(sum(int(r["postSplitCommonShares"]) for r in out["convertedSecurities"]), int(out["preOfferingCommonShares"]))
        self.assertEqual(out["shareResidual"], "0")
        result = validate_ipo_result(self.inputs["mixed-conversion-endpoints"], out)
        self.assertIn("$.convertedSecurities.0.postSplitCommonShares", result["failedPaths"])

    def test_half_even_posts_issuer_and_seller_independently(self):
        out = self.outputs["separate-half-even-fee-ties"]
        self.assertEqual([(r["issuerUnderwritingMinor"], r["sellerUnderwritingMinor"]) for r in out["priceSensitivity"]], [("2", "0"), ("4", "2")])
        # A producer rounding regression remains self-consistent but must fail
        # independent Decimal posting, rather than being reexecuted as an oracle.
        with patch("gefi_quant.ipo.round_even", lambda n, d: (n+d//2)//d):
            wrong = ipo(deepcopy(self.inputs["separate-half-even-fee-ties"]))
        self.assertEqual(validate_ipo_result(self.inputs["separate-half-even-fee-ties"], wrong)["status"], "failed")

    def test_shareholder_sale_never_funds_the_issuer(self):
        out = self.outputs["secondary-only"]
        self.assertEqual((out["preOfferingCommonShares"], out["postOfferingCommonShares"]), ("100", "100"))
        self.assertEqual([r["issuerClosingCashMinor"] for r in out["priceSensitivity"]], ["5", "5"])
        self.assertEqual([r["sellerNetProceedsMinor"] for r in out["priceSensitivity"]], ["110", "221"])
        self.assertEqual([r["issuerNetProceedsMinor"] for r in out["priceSensitivity"]], ["-5", "-5"])

    def test_fee_deficits_and_block_states_are_preserved_at_each_endpoint(self):
        low, high = self.outputs["separate-issuer-and-seller-fee-gaps"]["priceSensitivity"]
        self.assertEqual((low["issuerFundingGapMinor"], low["sellerFeeGapMinor"]), ("5", "88"))
        self.assertEqual((high["issuerFundingGapMinor"], high["sellerFeeGapMinor"]), ("5", "0"))
        self.assertEqual((low["computationStatus"], high["computationStatus"]), ("blocked_fee_funding", "blocked_fee_funding"))

    def test_missing_malformed_oversized_and_nonfinite_results_fail_closed(self):
        c = self.inputs["mixed-conversion-endpoints"]
        for value in (None, [], {}, {"priceSensitivity": float("nan")}, {"payload": "x"*1_048_577}):
            with self.subTest(kind=type(value).__name__):
                self.assertEqual(validate_ipo_result(c, value)["status"], "failed")

    def test_input_domains_do_not_accept_unresolved_or_incompatible_terms(self):
        for mutate in [lambda c: c["securities"][0].update(conversionStatus="unknown"),
                       lambda c: c["securities"][0].update(commonDenominator=7),
                       lambda c: c.update(overAllotmentPolicy="borrowed_greenshoe"),
                       lambda c: c.update(secondaryShares="101"), lambda c: c.update(pricePointsMinor=["20", "10"]),
                       lambda c: c.update(splitNumerator=True), lambda c: c.update(undocumented=True)]:
            c = deepcopy(self.inputs["mixed-conversion-endpoints"]); mutate(c)
            with self.assertRaises(NumericalError):
                validate_ipo_result(c, self.outputs["mixed-conversion-endpoints"])

    def test_no_producer_call_and_no_input_or_result_mutation(self):
        c, out = deepcopy(self.inputs["mixed-conversion-endpoints"]), deepcopy(self.outputs["mixed-conversion-endpoints"])
        before_c, before_out = deepcopy(c), deepcopy(out)
        with patch("gefi_quant.ipo.ipo", side_effect=AssertionError("validator must not execute producer")):
            self.assertEqual(validate_ipo_result(c, out)["status"], "passed")
        self.assertEqual((c, out), (before_c, before_out))

    def test_original_sources_receipts_and_frozen_validation_population_unchanged(self):
        plan = json.loads(PLAN.read_bytes())
        self.assertEqual(hashlib.sha256(POPULATION.read_bytes()).hexdigest(), plan["population"]["sha256"])
        for path, expected in plan["sourcePins"].items():
            self.assertEqual(hashlib.sha256((ROOT/path).read_bytes()).hexdigest(), expected, path)


if __name__ == "__main__":
    unittest.main()
