import copy
from decimal import Decimal, localcontext
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.capital_budgeting import capital_budget
from gefi_quant.capital_budgeting_dates import capital_budgeting_dates as run
from reference_study import execute

STUDIES = Path(__file__).with_name("reference_studies")
# Offsets from 2026-01-01: 182 -> 2026-07-02, 365 -> 2027-01-01, 547 -> 2027-07-02,
# 730 -> 2028-01-01, 1095 -> 2028-12-31 (2028 is a leap year).


def proj(i, rows, group=None, cap="1000", requires=(), ref=None):
    return {"id": i, "capitalCommitmentMinor": cap, "requires": list(requires),
            "exclusionGroup": group,
            "datedCashFlows": [{"date": d, "amountMinor": str(a)} for d, a in rows],
            "referenceNpvMinor": None if ref is None
            else {"numerator": str(ref.numerator), "denominator": str(ref.denominator)}}


def config(projects, rate=100000, budget="1000", period=365):
    return {"currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01",
            "periodDays": period, "discountRatePpmPerPeriod": rate,
            "cashFlowBasis": "nominal_after_tax",
            "paybackConvention": "first_nonnegative_observation_after_investment",
            "capitalBudgetMinor": budget, "projects": projects, "requestedAssurance": "none"}


def fr(r):
    return F(int(r["numerator"]), int(r["denominator"]))


def bracket(p):
    a = p["actualDayFractionalCompounding"]
    return fr(a["lowerExactMinor"]), fr(a["upperExactMinor"])


def delayed():
    # Starts at t=1, no explicit t=0 row, unsorted, two rows on 2028-01-01 (500+50).
    return proj("D", [("2028-12-31", 605), ("2028-01-01", 500), ("2027-01-01", -1000),
                      ("2028-01-01", 50)], ref=F(0))


def off_grid(ref=None, i="F", group="m"):
    # -1000 now, +1210 at day 547 = 1.4986 periods: between grid indices 1 and 2.
    return proj(i, [("2027-07-02", 1210), ("2026-01-01", -1000)], group, ref=ref)


class CapitalBudgetingDatesTests(unittest.TestCase):
    def test_delayed_start_netting_on_grid_known_npv(self):
        r = run(config([delayed()]))
        p = r["projects"][0]
        # Grid [0,-1000,550,605]; NPV at 10% = -10000/11 + 5000/11 + 605000/1331 (=5000/11) = 0.
        for conv in ("startOfPeriod", "endOfPeriod"):
            self.assertEqual(p[conv]["gridFlowsMinor"], ["0", "-1000", "550", "605"])
            self.assertEqual(fr(p[conv]["npvExactMinor"]), 0)
            # Cumulative 0, -1000, -450, 155: first recovery at index 3.
            self.assertEqual(p[conv]["payback"], {"status": "observed", "periodIndex": 3})
            self.assertEqual(p[conv]["irrStatus"], "unique")
            self.assertAlmostEqual(p[conv]["irrRatesPerPeriod"][0], 0.1, delta=1e-12)
        self.assertTrue(p["allFlowsOnGrid"])
        self.assertEqual([m["sourceRows"] for m in p["flowMapping"]], [1, 2, 1])
        self.assertEqual(p["actualDayFractionalCompounding"]["status"], "exact")
        self.assertEqual(p["valuation"]["status"], "exact_match")
        self.assertEqual(fr(p["valuation"]["residualExactMinor"]), 0)

    def test_on_grid_mapping_equals_direct_slice1_run(self):
        out = run(config([delayed(), off_grid(group=None)], budget="2000"))
        rows = [("2026-01-01", "0"), ("2027-01-01", "-1000"), ("2028-01-01", "550"),
                ("2028-12-31", "605")]
        direct = config([{"id": "D", "capitalCommitmentMinor": "1000", "requires": [],
                          "exclusionGroup": None,
                          "cashFlows": [{"date": d, "amountMinor": a} for d, a in rows]}])
        del direct["requestedAssurance"]
        d = capital_budget(direct)["projects"][0]
        p = out["projects"][0]["endOfPeriod"]
        self.assertEqual((p["npvExactMinor"], p["profitabilityIndex"], p["payback"]),
                         (d["npvExactMinor"], d["profitabilityIndex"], d["payback"]))
        self.assertEqual(out["slice1ModelVersion"], "capital-budgeting-1.0.0")

    def test_off_grid_bracket_contains_independent_actual_day_npv(self):
        r = run(config([off_grid(ref=F(4894, 100))]))
        p = r["projects"][0]
        m = p["flowMapping"][1]
        self.assertEqual((m["offsetDays"], m["startOfPeriodIndex"], m["endOfPeriodIndex"]), (547, 1, 2))
        self.assertEqual((m["startOfPeriodShiftDays"], m["endOfPeriodShiftDays"]), (-182, 183))
        # Start: -1000 + 1210/1.1 = 100.  End: -1000 + 1210/1.21 = 0.
        self.assertEqual(fr(p["startOfPeriod"]["npvExactMinor"]), 100)
        self.assertEqual(fr(p["endOfPeriod"]["npvExactMinor"]), 0)
        self.assertEqual(bracket(p), (0, 100))
        self.assertEqual(p["actualDayFractionalCompounding"]["status"], "certified_bracket")
        with localcontext() as ctx:
            ctx.prec = 50
            xnpv = Decimal(1210) * Decimal("1.1") ** (Decimal(-547) / Decimal(365)) - 1000
        self.assertTrue(0 < xnpv < 100)  # ~48.94, ACT/365F actual-day value
        self.assertEqual(p["valuation"]["status"], "reference_within_actual_day_bracket")
        self.assertEqual(fr(p["valuation"]["residualToLowerExactMinor"]), F(-4894, 100))
        self.assertEqual(fr(p["valuation"]["residualToUpperExactMinor"]), F(5106, 100))
        self.assertIsNone(p["valuation"]["residualExactMinor"])

    def test_reference_outside_bracket_is_reported_not_dropped(self):
        r = run(config([off_grid(ref=F(150))]))
        v = r["projects"][0]["valuation"]
        self.assertEqual(v["status"], "reference_outside_actual_day_bracket")
        # Bracket [0, 100]: residuals 0-150 and 100-150.
        self.assertEqual((fr(v["residualToLowerExactMinor"]), fr(v["residualToUpperExactMinor"])),
                         (-150, -50))

    def test_convention_flips_ranking_and_selection(self):
        g = proj("G", [("2026-01-01", -1000), ("2027-01-01", 1155)], "m")  # 1155/1.1-1000 = 50
        r = run(config([off_grid(), g], budget="1500"))
        sel = r["selection"]
        # Start: F=100 > G=50 -> F.  End: F=0 < G=50 -> G.  One project fits the exclusion group.
        self.assertEqual(sel["startOfPeriod"]["selectedProjectIds"], ["F"])
        self.assertEqual(sel["endOfPeriod"]["selectedProjectIds"], ["G"])
        self.assertEqual((fr(sel["startOfPeriod"]["selectedNpvExactMinor"]),
                          fr(sel["endOfPeriod"]["selectedNpvExactMinor"])), (100, 50))
        self.assertEqual(sel["endOfPeriod"]["unusedCapitalMinor"], "500")
        cmp = r["conventionComparison"]
        self.assertTrue(cmp["selectedSetChanged"])
        self.assertEqual(cmp["npvRankChanges"], [
            {"id": "F", "startOfPeriodRank": 1, "endOfPeriodRank": 2},
            {"id": "G", "startOfPeriodRank": 2, "endOfPeriodRank": 1}])
        self.assertEqual(bracket(r["projects"][1]), (50, 50))

    def test_mixed_sign_bucket_agreement_does_not_certify_and_no_payback(self):
        h = proj("H", [("2026-07-02", 1100), ("2027-07-02", -1210)], cap="0")
        only_in = proj("I", [("2027-01-01", 10)], cap="0")
        r = run(config([h, only_in]))
        p = r["projects"][0]
        # Start grid [1100,-1210]: 1100-1100 = 0.  End grid [0,1100,-1210]: 1000-1000 = 0.
        self.assertEqual(p["startOfPeriod"]["gridFlowsMinor"], ["1100", "-1210"])
        self.assertEqual(p["endOfPeriod"]["gridFlowsMinor"], ["0", "1100", "-1210"])
        self.assertEqual((fr(p["startOfPeriod"]["npvExactMinor"]), fr(p["endOfPeriod"]["npvExactMinor"])), (0, 0))
        # Per-flow bounds: +1100 in [1000,1100], -1210 in [-1100,-1000] -> [-100, 100].
        self.assertEqual(bracket(p), (-100, 100))
        # Cumulative goes negative (-110) and never recovers: not_reached; no investment: undefined.
        self.assertEqual(p["startOfPeriod"]["payback"], {"status": "not_reached", "periodIndex": None})
        self.assertEqual(p["endOfPeriod"]["payback"]["status"], "not_reached")
        self.assertEqual(r["projects"][1]["startOfPeriod"]["payback"]["status"], "undefined")
        self.assertEqual(r["projects"][1]["startOfPeriod"]["profitabilityIndex"]["status"], "undefined")

    def test_negative_and_zero_rates(self):
        n = proj("N", [("2026-01-01", -150), ("2026-07-02", 100)], cap="0")
        r = run(config([n], rate=-500000))
        # r=-50%: discount factor 2^k. Start -150+100 = -50; end -150+200 = 50.
        self.assertEqual(bracket(r["projects"][0]), (-50, 50))
        with localcontext() as ctx:
            ctx.prec = 50
            actual = 100 * Decimal(2) ** (Decimal(182) / Decimal(365)) - 150  # ~ -8.73
        self.assertTrue(-50 < actual < 50)
        z = run(config([off_grid()], rate=0))["projects"][0]
        self.assertFalse(z["allFlowsOnGrid"])
        self.assertEqual(z["actualDayFractionalCompounding"]["status"], "exact")
        self.assertEqual(bracket(z), (210, 210))  # undiscounted -1000 + 1210

    def test_spreadsheet_first_flow_discounted_reference(self):
        k1 = proj("K1", [("2026-01-01", -1000), ("2027-01-01", 1210)], cap="0", ref=F(1000, 11))
        k2 = proj("K2", [("2026-01-01", -1000), ("2027-01-01", 1210)], cap="0", ref=F(99))
        r = run(config([k1, k2, off_grid(group=None)], budget="1000"))
        # NPV = -1000 + 1100 = 100.  Spreadsheet NPV(10%, -1000, 1210) = 100/1.1 = 1000/11.
        v1, v2 = r["projects"][0]["valuation"], r["projects"][1]["valuation"]
        self.assertEqual(v1["status"], "matches_first_flow_discounted_one_period")
        self.assertEqual(fr(v1["residualExactMinor"]), F(100, 11))
        self.assertEqual((v2["status"], fr(v2["residualExactMinor"])), ("residual_nonzero", 1))
        s = r["valuationResiduals"]
        self.assertEqual(s["projectsWithReference"], 2)
        self.assertEqual(s["statusCounts"], {"matches_first_flow_discounted_one_period": 1,
                                             "no_reference_supplied": 1, "residual_nonzero": 1})
        self.assertEqual(fr(s["maxAbsExactResidualExactMinor"]), F(100, 11))
        self.assertEqual(s["threshold"], "none_assumed")

    def test_invalid_inputs(self):
        ok = lambda: config([delayed()], period=30)
        cases = [
            # 30-day grid: day 361 (2026-12-28) needs end index 13 > 12.
            (lambda c: c["projects"][0]["datedCashFlows"].append(
                {"date": "2026-12-28", "amountMinor": "1"}), "DATED_HORIZON_LIMIT"),
            (lambda c: c["projects"][0]["datedCashFlows"].append(
                {"date": "2025-12-31", "amountMinor": "1"}), "FLOW_BEFORE_VALUATION_DATE"),
            (lambda c: c["projects"][0].update(datedCashFlows=[]), "DATED_FLOW_LIMIT"),
            (lambda c: c["projects"][0].update(referenceNpvMinor={"numerator": "5", "denominator": "0"}),
             "REFERENCE_NPV"),
            (lambda c: c["projects"][0].update(referenceNpvMinor={"numerator": 5, "denominator": "1"}),
             "REFERENCE_NPV"),
            (lambda c: c["projects"][0]["datedCashFlows"].extend(
                [{"date": "2026-01-01", "amountMinor": "9000000000000000000"}] * 2), "AMOUNT_RANGE"),
            (lambda c: c["projects"][0]["datedCashFlows"][0].update(date="2026-02-30"), "INVALID_DATE"),
            (lambda c: c["projects"][0].pop("referenceNpvMinor"), "INPUT_FIELDS"),
            (lambda c: c["projects"][0].update(requires=["missing"]), "PROJECT_DEPENDENCY"),
            (lambda c: c.update(cashFlowBasis="mixed"), "APPRAISAL_POLICY"),
            (lambda c: c.update(projects=[]), "PROJECT_LIMIT"),
            (lambda c: c.update(requestedAssurance="maybe"), "ASSURANCE_POLICY"),
        ]
        c = ok()
        c["projects"][0]["datedCashFlows"] = [{"date": "2026-12-27", "amountMinor": "1"}]
        self.assertEqual(run(c)["projects"][0]["flowMapping"][0]["endOfPeriodIndex"], 12)  # day 360
        for mutate, code in cases:
            c = ok()
            c["projects"][0]["datedCashFlows"] = [{"date": "2026-01-31", "amountMinor": "-5"}]
            mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as ctx:
                run(c)
            self.assertEqual(ctx.exception.code, code)

    def test_proof_required_blocked_and_input_unchanged(self):
        c = config([off_grid(ref=F(1)), delayed()])
        c["requestedAssurance"] = "proof_required"
        out = run(c)
        self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        c["requestedAssurance"] = "none"
        before = copy.deepcopy(c)
        out = run(c)
        self.assertEqual(c, before)
        self.assertEqual((out["experimentStatus"], out["modelVersion"], out["assurance"]),
                         ("not_run", "capital-budgeting-dates-1.0.0", "unsupported_complete_workload"))

    def test_reference_study_spec(self):
        name = "capital-budgeting-dates-2026-12-04"
        spec = json.loads((STUDIES / (name + "-inputs.json")).read_text())
        self.assertEqual(spec["profile"], name)
        self.assertEqual(len(execute(spec)), 8)


if __name__ == "__main__":
    unittest.main()
