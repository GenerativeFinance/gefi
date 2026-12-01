import copy
from decimal import Decimal
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_performance import fund_performance
from record_model_evidence import assert_subset

CASES = json.loads(
    Path(__file__).with_name("fund-performance-fixtures.json").read_text()
)["cases"]


class FundPerformanceTests(unittest.TestCase):
    def test_hand_gross_net_ratios_irregular_dates_and_undefined(self):
        for case in CASES:
            result = fund_performance(case["input"])
            assert_subset(case["expected"], result, 1e-12)
            for name in ["gross", "net"]:
                residual = result[name]["tvpiIdentityResidual"]
                if residual is not None:
                    self.assertEqual(residual["numerator"], "0")
                irr = result[name]["irr"]
                if irr["status"] == "unique":
                    self.assertLessEqual(
                        abs(Decimal(irr["npvResidualMinor"])), Decimal("1e-8")
                    )
                    self.assertLessEqual(
                        Decimal(irr["upperAnnualRate"])
                        - Decimal(irr["lowerAnnualRate"]),
                        Decimal("1e-12"),
                    )

    def test_mark_freshness_cutoff_and_net_lineage(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["gross"]["markDate"] = "2026-12-01"
        with self.assertRaisesRegex(NumericalError, "STALE_MARK"):
            fund_performance(config)
        config["stalePolicy"] = "allow_with_warning"
        result = fund_performance(config)
        self.assertEqual(result["gross"]["markFreshness"]["status"], "stale")
        self.assertNotEqual(
            result["gross"]["paidInMinor"], result["net"]["paidInMinor"]
        )
        self.assertEqual(result["benchmark"]["status"], "unavailable")

    def test_missing_fx_duplicate_and_future_records(self):
        for mutate in [
            lambda c: c.pop("net"),
            lambda c: c["gross"]["flows"][0].update(currency="EUR"),
            lambda c: c["gross"]["flows"][0].update(date="2027-01-02"),
            lambda c: c["net"].update(basis="gross"),
            lambda c: c["net"]["flows"].append(copy.deepcopy(c["net"]["flows"][0])),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                fund_performance(config)


if __name__ == "__main__":
    unittest.main()
