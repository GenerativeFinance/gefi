"""GF-M81 (#193): hand-derived IFRS 9 staging exactly at the SICR ratio and the days-past-due backstop.

The frozen ecl-2026-12-04 study and test_ecl.py stage exposures with lifetime-PD ratios of 37/20 and 37/15
against a threshold of 2, and with 0 or 31 days past due against a backstop of 30. Neither pins what
happens exactly on a threshold. ecl-1.0.0 transfers when `ratio >= sicrLifetimePdRatio` or
`daysPastDue >= dpdBackstop`. These fixtures pin both equalities, and the day below the backstop, against
hand arithmetic, together with the scenario weights, the allowance bridge and the posting residual.

The input is the frozen `dpd-backstop-transfer` case, changed only on loan-b. Authored synthetic exposures
only. There is no registry admission, readback, runtime dispatch, study attempt or accounting-policy claim.
"""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.ecl import ecl

PLATFORM = Path(__file__).resolve().parents[2]
STUDY = PLATFORM / "services/quant-engine/tests/reference_studies/ecl-2026-12-04-inputs.json"

# Weights 0.6 base / 0.4 down; base PD 0.02, 0.03 with LGD 0.4; down PD 0.05, 0.06 with LGD 0.5;
# EAD 1,000,000 then 500,000; EIR 10% on an annual grid, so DF1 = 10/11 and DF2 = 100/121.
LIFETIME_PD = F(6, 10) * (F(2, 100) + F(3, 100)) + F(4, 10) * (F(5, 100) + F(6, 100))  # 37/500 = 0.074
TWELVE_MONTH = (F(6, 10) * F(2, 100) * F(4, 10) + F(4, 10) * F(5, 100) * F(5, 10)) * 1_000_000 * F(10, 11)
LIFETIME = TWELVE_MONTH + (F(6, 10) * F(3, 100) * F(4, 10) + F(4, 10) * F(6, 100) * F(5, 10)) * 500_000 * F(100, 121)
IMPAIRED = (F(6, 10) * F(4, 10) + F(4, 10) * F(5, 10)) * 1_000_000  # stage 3: LGD x EAD, undiscounted


def q(value):
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def posted(value):
    return int(value.numerator * 2 + value.denominator) // (2 * value.denominator)  # no exact halves here


class EclThresholdBoundaryReference(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cases = json.loads(STUDY.read_text())["cases"]
        cls.base = next(c for c in cases if c["id"] == "dpd-backstop-transfer")["input"]

    def run_b(self, origination, dpd):
        config = deepcopy(self.base)
        config["exposures"][1].update(originationLifetimePd=origination, daysPastDue=dpd)
        out = ecl(config)
        return out, {e["id"]: e for e in out["exposures"]}

    def test_hand_constants(self):
        self.assertEqual(LIFETIME_PD, F(37, 500))
        self.assertEqual((TWELVE_MONTH, LIFETIME, IMPAIRED), (F(148000, 11), F(2588000, 121), 440000))
        self.assertEqual((posted(TWELVE_MONTH), posted(LIFETIME)), (13455, 21388))
        # The frozen input is the one described: loan-b differs from loan-a only in origination PD and arrears.
        a, b = self.base["exposures"][:2]
        self.assertEqual({k: v for k, v in a.items() if k not in ("id", "originationLifetimePd", "daysPastDue")},
                         {k: v for k, v in b.items() if k not in ("id", "originationLifetimePd", "daysPastDue")})
        self.assertEqual(self.base["policy"], {"stageAssignment": "lifetime_pd_ratio_rule", "sicrLifetimePdRatio": "2",
                                               "dpdBackstop": 30})

    def test_exact_threshold_equalities_transfer_and_the_day_below_does_not(self):
        # 0.074 / 0.037 = 2 exactly; 0.074 / 0.0371 < 2. Backstop 30: 30 transfers, 29 does not.
        self.assertEqual(LIFETIME_PD / F("0.037"), 2)
        self.assertLess(LIFETIME_PD / F("0.0371"), 2)
        for origination, dpd, stage, reasons in (
                ("0.037", 0, 2, ["lifetime_pd_ratio"]),
                ("0.037", 30, 2, ["lifetime_pd_ratio", "days_past_due_backstop"]),
                ("0.0371", 30, 2, ["days_past_due_backstop"]),
                ("0.0371", 29, 1, ["no_significant_increase"]),
                ("0.0371", 0, 1, ["no_significant_increase"])):
            with self.subTest(origination=origination, dpd=dpd):
                _, rows = self.run_b(origination, dpd)
                b = rows["loan-b"]
                self.assertEqual((b["stage"], b["stageReasons"]), (stage, reasons))
                expected = LIFETIME if stage == 2 else TWELVE_MONTH
                self.assertEqual((b["measurement"], b["horizonPeriods"], b["allowanceMinor"]),
                                 ("lifetime" if stage == 2 else "twelve_month", stage, str(posted(expected))))

    def test_threshold_inputs_at_the_edges_of_their_ranges(self):
        # Origination PD 0 with lifetime PD 0.074 > 0: the ratio is unbounded, so the rule transfers
        # (ecl-1.0.0 states `origin == 0 and lifetime_pd > 0` explicitly rather than dividing by zero).
        for origination, dpd, stage, reasons in (
                ("0", 0, 2, ["lifetime_pd_ratio"]),
                ("0.03700", 0, 2, ["lifetime_pd_ratio"]),  # exact decimal: trailing zeros are the same threshold
                ("0.0741", 0, 1, ["no_significant_increase"])):
            with self.subTest(origination=origination, dpd=dpd):
                _, rows = self.run_b(origination, dpd)
                self.assertEqual((rows["loan-b"]["stage"], rows["loan-b"]["stageReasons"]), (stage, reasons))
        from gefi_quant.cash import NumericalError
        for origination, dpd, code, field in (("-0.01", 0, "PROBABILITY_RANGE", "loan-b.originationLifetimePd"),
                                              ("1.01", 0, "PROBABILITY_RANGE", "loan-b.originationLifetimePd"),
                                              ("0.037", -1, "INVALID_INTEGER", "loan-b.daysPastDue")):
            with self.subTest(origination=origination, dpd=dpd), self.assertRaises(NumericalError) as raised:
                self.run_b(origination, dpd)
            self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_boundary_outputs_reconcile_scenario_by_scenario(self):
        # The same identities the API readback checks (#1132, ecl-readback.ts): each exposure's weighted ECL is the
        # weight-sum of its scenario ECLs and posts half-even to allowanceMinor; scenario-only totals and the exact
        # weighted total add up; the residual is closing minus the exact total. Checked here on both sides of both
        # thresholds, model-locally, without reading or changing the API reader.
        def ratio(value):
            return F(int(value["numerator"]), int(value["denominator"]))

        def half_even(value):
            return round(value)  # Fraction.__round__ rounds half to even

        weights = {s["id"]: F(s["weight"]) for s in self.base["scenarios"]}
        self.assertEqual(sum(weights.values()), 1)
        for origination, dpd in (("0.037", 0), ("0.037", 30), ("0.0371", 30), ("0.0371", 29)):
            with self.subTest(origination=origination, dpd=dpd):
                out, rows = self.run_b(origination, dpd)
                exact, by_scenario = F(0), {k: F(0) for k in weights}
                for row in rows.values():
                    self.assertEqual(sorted(row["scenarioEcl"]), sorted(weights))
                    weighted = sum(weights[k] * ratio(v) for k, v in row["scenarioEcl"].items())
                    self.assertEqual((ratio(row["weightedEcl"]), str(half_even(weighted))), (weighted, row["allowanceMinor"]))
                    for k, v in row["scenarioEcl"].items():
                        by_scenario[k] += ratio(v)
                    exact += weighted
                self.assertEqual({k: ratio(v) for k, v in out["scenarioOnlyEcl"].items()}, by_scenario)
                self.assertEqual(ratio(out["exactWeightedEcl"]), exact)
                closing = sum(int(r["allowanceMinor"]) for r in rows.values())
                self.assertEqual(ratio(out["postingRoundingResidual"]), closing - exact)

    def test_bridge_and_posting_residual_on_each_side_of_the_boundary(self):
        # Prior allowances: loan-a 12,000 (stage 1), loan-b 13,000 (stage 1), loan-d 5,000 (derecognised).
        # loan-a is stage 2 by backstop (31 days) and loan-c stage 3 (credit-impaired, new) in every run.
        for origination, b_stage in (("0.037", 2), ("0.0371", 1)):
            with self.subTest(origination=origination):
                out, _ = self.run_b(origination, 0)
                b_exact = LIFETIME if b_stage == 2 else TWELVE_MONTH
                movements = {"derecognised": "-5000", "new_exposures": str(IMPAIRED)}
                if b_stage == 2:  # (21388 - 12000) + (21388 - 13000)
                    movements["transfer_stage_1_to_2"] = str((posted(LIFETIME) - 12000) + (posted(LIFETIME) - 13000))
                else:  # loan-a transfers; loan-b stays in stage 1 and is remeasured 13455 - 13000
                    movements["transfer_stage_1_to_2"] = str(posted(LIFETIME) - 12000)
                    movements["remeasurement"] = str(posted(TWELVE_MONTH) - 13000)
                closing = posted(LIFETIME) + posted(b_exact) + IMPAIRED
                self.assertEqual(out["bridge"], {"openingMinor": "30000", "movements": movements,
                                                 "closingMinor": str(closing), "residualMinor": "0"})
                self.assertEqual(out["allowanceMinor"], str(closing))
                self.assertEqual(out["stageAllowancesMinor"],
                                 {"1": str(posted(b_exact) if b_stage == 1 else 0),
                                  "2": str(posted(LIFETIME) * (2 if b_stage == 2 else 1)), "3": str(IMPAIRED)})
                # Rows are posted half-even and then summed: -104/121 on one side, +3/121 on the other.
                residual = closing - (LIFETIME + b_exact + IMPAIRED)
                self.assertEqual(out["postingRoundingResidual"], q(residual))
                self.assertEqual(residual, F(-104, 121) if b_stage == 2 else F(3, 121))


if __name__ == "__main__":
    unittest.main()
