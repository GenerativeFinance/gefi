"""GF-M44 PPA/CfD settlement: hand-calculated balances, negative prices, shape risk, envelope."""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.ppa_settlement import ppa_settlement
from reference_study import execute


def base(kind="financial_cfd_two_way", rule="settle_normally", volume=("pay_as_produced_share", 1_000_000, None)):
    return {"currency": "EUR", "minorDigits": 2, "capacityMilliMw": 1000,
            "contract": {"id": "ppa-1", "sourceId": "signed-ppa-v1", "type": kind, "strikeMinorPerMwh": "40",
                         "volumeType": volume[0], "sharePpm": volume[1], "baseloadMw": volume[2]},
            "negativePriceRule": rule,
            "periods": [{"id": "p1", "blocks": [{"hours": 10, "generationMwh": "5", "referencePriceMinorPerMwh": "50"},
                                                {"hours": 10, "generationMwh": "8", "referencePriceMinorPerMwh": "-20"}]}],
            "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("two-way-cfd-full-hedge", base(), "Market 5*50 + 8*(-20) = 90; difference (40-50)*5 + (40+20)*8 = 430; total 520 = 13 MWh * strike 40.",
        ("periods.0.totalRevenueMinor", "520"), ("periods.0.marketRevenueMinorExact", {"numerator": "90", "denominator": "1"}),
        ("periods.0.negativePriceBlocks", 1))
    add("negative-price-suspension", base(rule="suspend_when_reference_negative"),
        "Block 2 (R=-20) has no contract volume: difference -50 only; total 90-50 = 40; 8 MWh suspended.",
        ("periods.0.totalRevenueMinor", "40"), ("periods.0.suspendedContractMwh.numerator", "8"))
    add("one-way-floor", base("one_way_floor"), "Floor pays max(40-50,0)*5 + 60*8 = 480; total 570.", ("periods.0.totalRevenueMinor", "570"))
    add("physical-half-share", base("fixed_price_physical", volume=("pay_as_produced_share", 500_000, None)),
        "Contract 40*(2.5+4) = 260; merchant 50*2.5 - 20*4 = 45; total 305.", ("periods.0.totalRevenueMinor", "305"))
    add("physical-baseload-shape-risk", base("fixed_price_physical", volume=("baseload_mw", None, "0.6")),
        "Baseload 6 MWh per block: block1 G5 short 1 bought at 50 (merchant -50); block2 surplus 2 sold at -20 (-40); contract 480; total 390.",
        ("periods.0.totalRevenueMinor", "390"), ("periods.0.baseloadShortfallMwh.numerator", "1"),
        ("periods.0.baseloadShortfallPurchaseMinorExact", {"numerator": "50", "denominator": "1"}))
    c = base("fixed_price_physical"); c["contract"]["strikeMinorPerMwh"] = "3"; c["periods"][0]["blocks"] = [{"hours": 2, "generationMwh": "1.5", "referencePriceMinorPerMwh": "0"}]
    add("half-even-once", c, "1.5 MWh * 3 = 4.5 -> 4 (half-even), adjustment -1/2.", ("periods.0.totalRevenueMinor", "4"),
        ("periods.0.roundingAdjustmentMinor", {"numerator": "-1", "denominator": "2"}))
    c = base(); c["periods"][0]["blocks"][0]["generationMwh"] = "10.000000000001"
    add("physical-envelope", c, "1 MW x 10 h = 10 MWh maximum.", ("errorCode", "GENERATION_ABOVE_ENVELOPE"))
    return rows


class PpaSettlementTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "ppa_settlement", "entry": "ppa_settlement", "cases": cases()})), 7)

    def test_matches_renewable_blended_price_identity(self):
        # renewable-1.0.0 revenue = G * (s*K + (1-s)*R); a one-block two-way CfD with share s must agree before rounding.
        for s, g, r in [(500_000, "3942", "-2"), (250_000, "100.5", "37"), (1_000_000, "7", "0")]:
            c = base(volume=("pay_as_produced_share", s, None)); c["contract"]["strikeMinorPerMwh"] = "10"
            c["periods"][0]["blocks"] = [{"hours": 8784, "generationMwh": g, "referencePriceMinorPerMwh": r}]
            row = ppa_settlement(c)["periods"][0]
            exact = F(int(row["contractSettlementMinorExact"]["numerator"]), int(row["contractSettlementMinorExact"]["denominator"])) + \
                F(int(row["marketRevenueMinorExact"]["numerator"]), int(row["marketRevenueMinorExact"]["denominator"]))
            share = F(s, 1_000_000)
            self.assertEqual(exact, F(g) * (share * 10 + (1 - share) * int(r)))

    def test_validation(self):
        for mutate, code in [(lambda c: c["contract"].update(type="swap"), "CONTRACT_TYPE"),
                             (lambda c: c["contract"].update(volumeType="baseload_mw", sharePpm=None, baseloadMw="1.5"), "BASELOAD_ABOVE_CAPACITY"),
                             (lambda c: c["contract"].update(baseloadMw="0.5"), "VOLUME_TERMS"),
                             (lambda c: c["periods"][0]["blocks"][0].update(generationMwh="-1"), "NEGATIVE_GENERATION")]:
            c = deepcopy(base()); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                ppa_settlement(c)
            self.assertEqual(ctx.exception.code, code)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(ppa_settlement(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
