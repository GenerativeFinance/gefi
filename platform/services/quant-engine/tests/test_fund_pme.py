import copy
from decimal import Decimal
from fractions import Fraction
import json
import math
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_performance import fund_performance
from gefi_quant.fund_pme import fund_pme
from reference_study import execute

STUDIES = Path(__file__).with_name("reference_studies")


def flow(i, d, c, dist):
    return {"id": i, "date": d, "contributionMinor": str(c),
            "distributionMinor": str(dist), "currency": "USD"}


def series(basis, nav, flows, mark="2027-01-01"):
    return {"basis": basis, "residualValueMinor": str(nav), "markDate": mark, "flows": flows}


def config(gross_flows, gross_nav, net_flows, net_nav, levels, asof="2027-01-01"):
    return {
        "performance": {
            "currency": "USD", "minorDigits": 2, "asOfDate": asof, "maxMarkAgeDays": 0,
            "stalePolicy": "block", "markPolicy": "carry_mark_to_asof_with_age",
            "gross": series("portfolio_before_fund_fees_expenses_carry", gross_nav, gross_flows, asof),
            "net": series("investor_after_all_fees_expenses_carry", net_nav, net_flows, asof),
        },
        "index": {"indexId": "idx-1", "sourceId": "caller-src-1", "returnBasis": "total_return",
                  "levels": [{"date": d, "level": l} for d, l in levels]},
        "requestedAssurance": "none",
    }


KS_LEVELS = [("2026-01-01", "100"), ("2026-07-01", "125"),
             ("2026-10-01", "150"), ("2027-01-01", "200")]


def ks_config():
    """Two contributions, one distribution and NAV; gross and net differ."""
    return config(
        [flow("c1", "2026-01-01", 100, 0), flow("c2", "2026-07-01", 100, 0),
         flow("d1", "2026-10-01", 0, 60)], 180,
        [flow("c1", "2026-01-01", 110, 0), flow("c2", "2026-07-01", 110, 0),
         flow("d1", "2026-10-01", 0, 50)], 160,
        KS_LEVELS)


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class FundPmeTests(unittest.TestCase):
    def test_ks_pme_two_contributions_one_distribution_and_nav(self):
        # Gross: FV contributions = 100*200/100 + 100*200/125 = 200 + 160 = 360;
        # FV distribution = 60*200/150 = 80; PME = (80 + 180) / 360 = 13/18.
        # Net: (50*200/150 + 160) / (110*2 + 110*1.6) = (680/3) / 396 = 170/297.
        result = fund_pme(ks_config())
        self.assertEqual(result["computationStatus"], "computed_provisional")
        gross, net = result["gross"]["ksPme"], result["net"]["ksPme"]
        self.assertEqual(gross["status"], "computed_provisional")
        self.assertEqual(frac(gross["value"]), Fraction(13, 18))
        self.assertEqual(frac(gross["futureValuedContributionsMinor"]), 360)
        self.assertEqual(frac(gross["futureValuedDistributionsMinor"]), 80)
        self.assertEqual(frac(net["value"]), Fraction(170, 297))

    def test_flat_index_pme_equals_tvpi_and_direct_alpha_equals_irr(self):
        # Flat index: every I_T/I_t = 1, so PME = (30 + 90)/100 = 6/5 = TVPI and
        # direct alpha = fund IRR = 120/100 - 1 = 0.2 over 365 days; net 100/110, -1/11.
        c = config([flow("call", "2026-01-01", 100, 0), flow("exit", "2027-01-01", 0, 30)], 90,
                   [flow("call", "2026-01-01", 110, 0), flow("exit", "2027-01-01", 0, 20)], 80,
                   [("2026-01-01", "1000"), ("2027-01-01", "1000")])
        result = fund_pme(c)
        for name, tvpi, irr in [("gross", Fraction(6, 5), 0.2), ("net", Fraction(10, 11), -1 / 11)]:
            self.assertEqual(frac(result[name]["ksPme"]["value"]), tvpi)
            self.assertEqual(frac(result[name]["tvpi"]), tvpi)
            alpha = result[name]["directAlpha"]
            self.assertEqual(alpha["status"], "computed_provisional")
            self.assertAlmostEqual(alpha["directAlphaAnnual"], irr, delta=1e-12)
            self.assertAlmostEqual(alpha["directAlphaAnnual"], result[name]["fundIrr"]["annualRate"],
                                   delta=1e-12)

    def test_direct_alpha_one_and_two_year_closed_forms(self):
        # One year (365 days): contribution 100 at index 100 compounds to 120 at T;
        # NAV 132 gives alpha = 132/120 - 1 = 0.1, continuous ln(1.1).
        c = config([flow("call", "2026-01-01", 100, 0)], 132,
                   [flow("call", "2026-01-01", 100, 0)], 120,
                   [("2026-01-01", "100"), ("2027-01-01", "120")])
        alpha = fund_pme(c)["gross"]["directAlpha"]
        self.assertAlmostEqual(alpha["directAlphaAnnual"], 0.1, delta=1e-12)
        self.assertAlmostEqual(alpha["directAlphaContinuous"], math.log(1.1), delta=1e-12)
        self.assertLessEqual(abs(Decimal(alpha["irr"]["npvResidualMinor"])), Decimal("1e-8"))
        # Two years (730 days = 2.0): 100 at index 100 -> 110 at T, NAV 121:
        # (1 + a)^2 = 1.1, a = sqrt(1.1) - 1; while the fund IRR is 0.1.
        c = config([flow("call", "2026-01-01", 100, 0)], 121,
                   [flow("call", "2026-01-01", 100, 0)], 121,
                   [("2026-01-01", "100"), ("2028-01-01", "110")], asof="2028-01-01")
        gross = fund_pme(c)["gross"]
        self.assertAlmostEqual(gross["directAlpha"]["directAlphaAnnual"], math.sqrt(1.1) - 1, delta=1e-12)
        self.assertAlmostEqual(gross["fundIrr"]["annualRate"], 0.1, delta=1e-12)
        self.assertEqual(frac(gross["ksPme"]["value"]), Fraction(11, 10))

    def test_missing_index_level_is_unavailable_not_interpolated(self):
        c = ks_config()
        del c["index"]["levels"][1]  # remove 2026-07-01, a contribution date
        result = fund_pme(c)
        for name in ("gross", "net"):
            self.assertEqual(result[name]["ksPme"]["status"], "unavailable_missing_index_level")
            self.assertIsNone(result[name]["ksPme"]["value"])
            self.assertEqual(result[name]["directAlpha"]["status"], "unavailable_missing_index_level")
            coverage = result[name]["indexCoverage"]
            self.assertEqual(coverage["missingDates"], ["2026-07-01"])
            self.assertEqual((coverage["coveredDates"], coverage["requiredDateCount"]), (3, 4))
            self.assertEqual(coverage["status"], "incomplete")
        # Missing valuation-date level also blocks (no carry of the last level).
        c = ks_config()
        c["index"]["levels"].pop()
        gross = fund_pme(c)["gross"]
        self.assertEqual(gross["indexCoverage"]["missingDates"], ["2027-01-01"])
        self.assertFalse(gross["periodAlignment"]["valuationDateCovered"])

    def test_period_alignment_and_index_after_asof_ignored(self):
        c = ks_config()
        c["index"]["levels"].append({"date": "2027-06-01", "level": "999"})
        result = fund_pme(c)
        self.assertEqual(result["index"]["ignoredAfterAsOfDates"], ["2027-06-01"])
        self.assertEqual(result["index"]["levelsThroughAsOf"], 4)
        self.assertEqual(frac(result["gross"]["ksPme"]["value"]), Fraction(13, 18))
        c = ks_config()
        c["index"]["levels"][0]["date"] = "2026-02-01"  # index starts after first flow
        gross = fund_pme(c)["gross"]
        self.assertEqual(gross["periodAlignment"]["status"], "index_starts_after_first_flow")
        self.assertEqual(gross["periodAlignment"]["firstFlowDate"], "2026-01-01")
        self.assertEqual(gross["ksPme"]["status"], "unavailable_missing_index_level")

    def test_multiple_sign_changes_are_not_a_unique_direct_alpha(self):
        # Flat index leaves -100, +230, -132 (roots 0.1 and 0.2); PME = 230/232.
        flows = [flow("c1", "2026-01-01", 100, 0), flow("d1", "2027-01-01", 0, 230),
                 flow("c2", "2028-01-01", 132, 0)]
        c = config(flows, 0, copy.deepcopy(flows), 0,
                   [("2026-01-01", "50"), ("2027-01-01", "50"), ("2028-01-01", "50")], asof="2028-01-01")
        gross = fund_pme(c)["gross"]
        self.assertEqual(gross["directAlpha"]["status"], "unavailable_multiple_roots")
        self.assertIsNone(gross["directAlpha"]["directAlphaAnnual"])
        self.assertEqual(gross["directAlpha"]["irr"]["signChanges"], 2)
        self.assertEqual(frac(gross["ksPme"]["value"]), Fraction(115, 116))

    def test_zero_contributions_unavailable(self):
        c = config([flow("d", "2026-06-01", 0, 70)], 30, [flow("d", "2026-06-01", 0, 60)], 30,
                   [("2026-06-01", "10"), ("2027-01-01", "11")])
        gross = fund_pme(c)["gross"]
        self.assertEqual(gross["ksPme"]["status"], "unavailable_zero_contributions")
        self.assertIsNone(gross["ksPme"]["value"])
        self.assertEqual(gross["directAlpha"]["status"], "undefined")
        self.assertEqual(gross["tvpi"]["status"], "undefined")

    def test_slice1_output_embedded_and_coverage_metadata(self):
        c = ks_config()
        c["index"]["returnBasis"] = "price_return"
        result = fund_pme(c)
        self.assertEqual(result["fundPerformance"], fund_performance(c["performance"]))
        self.assertEqual(result["benchmarkScope"], "caller_supplied_single_index")
        self.assertEqual(result["index"]["returnBasis"], "price_return")
        self.assertEqual(result["gross"]["markFreshness"],
                         result["fundPerformance"]["gross"]["markFreshness"])
        self.assertEqual((result["model"], result["modelVersion"]), ("GF-M40", "fund-pme-1.0.0"))
        self.assertEqual(result["experimentStatus"], "not_run")
        self.assertIn("ksPme", result["units"])

    def test_invalid_inputs(self):
        cases = [
            ("INPUT_FIELDS", lambda c: c.update(extra=1)),
            ("INDEX_RETURN_BASIS", lambda c: c["index"].update(returnBasis="net_return")),
            ("NONPOSITIVE_INDEX_LEVEL", lambda c: c["index"]["levels"][0].update(level="0")),
            ("INVALID_DECIMAL", lambda c: c["index"]["levels"][0].update(level=100)),
            ("INDEX_DATE_ORDER", lambda c: c["index"]["levels"][1].update(date="2026-01-01")),
            ("INDEX_LEVEL_LIMIT", lambda c: c["index"].update(levels=[])),
            ("INVALID_ID", lambda c: c["index"].update(sourceId="bad id")),
            ("FX_REQUIRED", lambda c: c["performance"]["net"]["flows"][0].update(currency="EUR")),
            ("ASSURANCE_POLICY", lambda c: c.update(requestedAssurance="maybe")),
        ]
        for code, mutate in cases:
            c = ks_config()
            mutate(c)
            with self.assertRaises(NumericalError) as caught:
                fund_pme(c)
            self.assertEqual(caught.exception.code, code)

    def test_proof_required_blocked_and_input_unchanged(self):
        c = ks_config()
        before = copy.deepcopy(c)
        fund_pme(c)
        self.assertEqual(c, before)
        c["requestedAssurance"] = "proof_required"
        result = fund_pme(c)
        self.assertEqual(result["computationStatus"], "blocked")
        self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("gross", result)

    def test_reference_studies_execute(self):
        for name, count in [("fund-performance-s04-2026-12-04", 6), ("fund-pme-2026-12-04", 8)]:
            spec = json.loads((STUDIES / (name + "-inputs.json")).read_text())
            self.assertEqual(spec["profile"], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == "__main__":
    unittest.main()
