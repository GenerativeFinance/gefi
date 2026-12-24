"""GF-M19 regressions for recorded faults that the existing liquidation tests missed (#1236, #1243).

The faults are recorded in platform/ci/financial-faults/gfm19-liquidation.json. Expected values are derived by hand
below, never taken from the producer.
"""
import unittest

from gefi_quant.liquidation import liquidation


def config(opening="0", assets=(), claims=()):
    return {
        "currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01", "distributionDate": "2026-12-31",
        "openingCashMinor": opening, "estateCostsMinor": "0",
        "priorityPolicy": "supplied_rank_contested_reserved_at_rank",
        "assets": [{"id": key, "bookMinor": str(book), "recoveryPpm": ppm, "saleCostsMinor": "0",
                    "realisationDate": "2026-06-01"} for key, book, ppm in assets],
        "claims": [{"id": key, "priority": rank, "allowedClaimMinor": str(allowed), "contested": contested}
                   for key, rank, allowed, contested in claims],
    }


class LiquidationFaultRegressions(unittest.TestCase):
    def test_recovery_is_exact_above_binary64_precision(self):
        # Book 2^53 + 1 at 100% recovers 2^53 + 1. Binary64 has no such integer and gives 2^53.
        result = liquidation(config(assets=[("plant", 2**53 + 1, 1_000_000)]))
        self.assertEqual(result["assets"][0]["grossRecoveryMinor"], "9007199254740993")
        self.assertEqual(result["netEstateCashMinor"], "9007199254740993")

    def test_contested_and_uncontested_claims_share_one_rank_pro_rata(self):
        # 40 of cash against 30 + 30 at rank 0: each share is 20. The uncontested 20 is paid and the contested 20 is
        # reserved. Rank 1 gets nothing. Paying the uncontested claim first would give 30 and 10.
        result = liquidation(config("40", claims=[("open", 0, 30, False), ("disputed", 0, 30, True),
                                                  ("junior", 1, 5, False)]))
        rows = {r["id"]: (r["paidMinor"], r["reservedMinor"], r["unpaidUnreservedMinor"]) for r in result["claims"]}
        self.assertEqual(rows, {"open": ("20", "0", "10"), "disputed": ("0", "20", "10"), "junior": ("0", "0", "5")})
        self.assertEqual(result["retainedResidualMinor"], "0")


if __name__ == "__main__":
    unittest.main()
