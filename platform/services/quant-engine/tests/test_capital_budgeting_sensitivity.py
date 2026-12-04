import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.capital_budgeting import capital_budget
from gefi_quant.capital_budgeting_sensitivity import capital_budgeting_sensitivity as run
from reference_study import execute

DAYS = ["2026-01-01", "2027-01-01", "2028-01-01"]
STUDIES = Path(__file__).with_name("reference_studies")


def proj(i, flows, group=None, cap="100", requires=()):
    return {"id": i, "capitalCommitmentMinor": cap, "requires": list(requires),
            "exclusionGroup": group,
            "cashFlows": [{"date": DAYS[t], "amountMinor": str(a)} for t, a in enumerate(flows)]}


def config(projects, grid, rate=100000, infl=None, basis="nominal_after_tax", budget="100"):
    return {"currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01", "periodDays": 365,
            "discountRatePpmPerPeriod": rate, "cashFlowBasis": basis,
            "paybackConvention": "first_nonnegative_observation_after_investment",
            "capitalBudgetMinor": budget, "projects": projects, "rateGridPpm": grid,
            "inflation": infl or {"basis": "nominal", "inflationPpm": 0, "convertTo": None},
            "requestedAssurance": "none"}


def fr(r):
    return F(int(r["numerator"]), int(r["denominator"]))


def ab():
    # A: invest 100, receive 150 at t=2.  B: invest 100, receive 125 at t=1. Mutually exclusive.
    return [proj("A", [-100, 0, 150], "m"), proj("B", [-100, 125, 0], "m")]


class CapitalBudgetingSensitivityTests(unittest.TestCase):
    def test_hand_ranking_flip_across_crossover(self):
        r = run(config(ab(), [0, 100000, 210000]))
        npv = [{p["id"]: fr(p["npvExactMinor"]) for p in row["projects"]} for row in r["grid"]]
        # 0%: A=50, B=25.  10%: A=150/1.21-100=2900/121, B=125/1.1-100=150/11.
        # 21%: A=150/1.4641-100=35900/14641~2.45, B=125/1.21-100=400/121~3.31.
        self.assertEqual(npv[0], {"A": 50, "B": 25})
        self.assertEqual(npv[1], {"A": F(2900, 121), "B": F(150, 11)})
        self.assertEqual(npv[2], {"A": F(35900, 14641), "B": F(400, 121)})
        self.assertEqual([p["npvRank"] for p in r["grid"][2]["projects"]], [2, 1])
        step = r["consecutiveRateChanges"]
        self.assertEqual(step[0]["npvRankChanges"], [])
        self.assertEqual(step[1]["npvRankChanges"], [{"id": "A", "fromRank": 1, "toRank": 2},
                                                     {"id": "B", "fromRank": 2, "toRank": 1}])

    def test_selected_set_change_objective_and_unused_capital(self):
        r = run(config(ab(), [0, 100000, 210000]))
        self.assertEqual([row["selectedProjectIds"] for row in r["grid"]], [["A"], ["A"], ["B"]])
        self.assertEqual(fr(r["grid"][2]["selectedNpvExactMinor"]), F(400, 121))
        self.assertEqual(r["grid"][2]["unusedCapitalMinor"], "0")
        self.assertEqual(r["selectedSetChanges"], [{
            "fromRatePpm": 100000, "toRatePpm": 210000,
            "fromSelectedProjectIds": ["A"], "toSelectedProjectIds": ["B"]}])

    def test_grid_row_equals_direct_slice1_run(self):
        c = config(ab(), [210000])
        row = run(c)["grid"][0]
        direct = {k: c[k] for k in c if k not in ("rateGridPpm", "inflation", "requestedAssurance")}
        direct["discountRatePpmPerPeriod"] = 210000
        out = capital_budget(direct)
        self.assertEqual([p["npvExactMinor"] for p in row["projects"]],
                         [p["npvExactMinor"] for p in out["projects"]])
        self.assertEqual(row["selectedProjectIds"], out["selectedProjectIds"])
        self.assertEqual(row["unusedCapitalMinor"], out["unusedCapitalMinor"])

    def test_unique_crossover_at_hand_rate(self):
        x = run(config(ab(), [0]))["crossovers"][0]
        # A-B = [0,-125,150]: -125/(1+r)+150/(1+r)^2 = 0 -> 1+r = 6/5, r = 1/5.
        self.assertEqual((x["projectIds"], x["status"], x["alignment"]), (["A", "B"], "unique", "equal_length"))
        root = x["rootsOnFlowBasis"][0]
        lo, hi = fr(root["lowerRate"]), fr(root["upperRate"])
        self.assertTrue(lo <= F(1, 5) <= hi and hi - lo <= F(1, 10**12))
        # Independent check: both NPV profiles equal 25/6 at exactly 20%.
        self.assertEqual(F(-100) + F(150) / F(6, 5) ** 2, F(-100) + F(125) / F(6, 5))

    def test_multiple_none_and_undefined_crossovers(self):
        # X-Y = [-100,230,-132] = -2(11x-10)(6x-5) in x=1/(1+r): roots 10% and 20%.
        projects = [proj("X", [-100, 230, -100], "m"), proj("Y", [0, 0, 32], "m"),
                    proj("Z", [-100, 230, -100], "z")]
        r = run(config(projects, [50000, 150000, 250000], budget="200"))
        by = {tuple(x["projectIds"]): x for x in r["crossovers"]}
        self.assertEqual(by[("X", "Y")]["status"], "multiple")
        for root, known in zip(by[("X", "Y")]["rootsOnFlowBasis"], [0.1, 0.2]):
            self.assertAlmostEqual(root["ratePerPeriod"], known, delta=1e-12)
        self.assertEqual(by[("X", "Z")]["status"], "undefined")  # identical flows
        none = run(config([proj("P", [-100, 110]), proj("Q", [-100, 120])], [0]))["crossovers"][0]
        self.assertEqual((none["status"], none["rootsOnFlowBasis"]), ("none", []))  # diff [0,-10]
        # 5%: Y=32/1.1025 > X; 15%: X=100-100/1.3225 > Y=32/1.3225; 25%: X=20 < Y=512/25.
        self.assertEqual([row["selectedProjectIds"] for row in r["grid"]], [["Y", "Z"], ["X", "Z"], ["Y", "Z"]])
        self.assertEqual(len(r["selectedSetChanges"]), 2)
        y = r["grid"][2]["projects"][1]
        self.assertEqual((y["profitabilityIndex"]["status"], y["piRank"]), ("undefined", None))

    def test_pi_rank_differs_from_npv_rank_by_scale(self):
        r = run(config([proj("A", [-100, 0, 150]), proj("C", [-10, 0, 20], cap="10")], [0], budget="110"))
        row = r["grid"][0]["projects"]
        # 0%: A NPV 50, PI 150/100=3/2; C NPV 10, PI 20/10=2.
        self.assertEqual([(p["npvRank"], p["piRank"]) for p in row], [(1, 2), (2, 1)])
        self.assertEqual(fr(row[1]["profitabilityIndex"]), 2)
        self.assertEqual(r["grid"][0]["selectedProjectIds"], ["A", "C"])

    def test_unequal_length_pairs_use_declared_grid(self):
        r = run(config([proj("S", [-100, 121]), proj("L", [-100, 0, 144])], [0], budget="200"))
        x = r["crossovers"][0]
        # S-L = [0,121,-144] -> 1+r = 144/121, r = 23/121.
        self.assertEqual(x["differenceFlowsMinor"], ["0", "121", "-144"])
        self.assertEqual(x["alignment"], "declared_grid_trailing_absent_observations_contribute_zero")
        self.assertAlmostEqual(x["rootsOnFlowBasis"][0]["ratePerPeriod"], 23 / 121, delta=1e-12)

    def test_nominal_to_real_fisher_identity_residual_zero(self):
        infl = {"basis": "nominal", "inflationPpm": 100000, "convertTo": "real"}
        r = run(config([proj("N", [-1000, 1100, 1210], cap="0")], [150000, 210000], rate=210000, infl=infl))
        # Real flows: 1100/1.1=1000, 1210/1.21=1000. Real rate: 1.21/1.1-1 = 1/10.
        self.assertEqual([fr(v) for v in r["projectFlows"][0]["realFlowsExactMinor"]], [-1000, 1000, 1000])
        self.assertEqual(fr(r["discountRate"]["real"]), F(1, 10))
        ident = r["fisherIdentity"][0]
        # -1000+1000/1.1+1000/1.21 = (-121000+110000+100000)/121 = 89000/121.
        self.assertEqual(fr(ident["realNpvAtRealRateExactMinor"]), F(89000, 121))
        self.assertEqual(fr(ident["residualExactMinor"]), 0)
        self.assertEqual(ident["status"], "exact_identity")
        self.assertEqual(fr(r["fisherIdentityMaxAbsResidualExactMinor"]), 0)
        self.assertEqual(fr(r["grid"][0]["rateOnAnalysisBasis"]), F(1, 22))  # 1.15/1.1-1
        self.assertTrue(all(fr(g["fisherIdentityMaxAbsResidualExactMinor"]) == 0 for g in r["grid"]))
        self.assertEqual(r["basis"]["analysisBasis"], "real")

    def test_basis_mismatch_and_explicit_conversion(self):
        real = [proj("N", [-1000, 1000, 1000], cap="0")]
        infl = {"basis": "real", "inflationPpm": 100000, "convertTo": None}
        with self.assertRaises(NumericalError) as ctx:
            run(config(copy.deepcopy(real), [210000], rate=210000, infl=infl))
        self.assertEqual(ctx.exception.code, "BASIS_MISMATCH")
        infl["convertTo"] = "real"
        r = run(config(copy.deepcopy(real), [150000, 210000], rate=210000, infl=infl))
        # Nominal 15% -> real 1/22 (not integer ppm): retained, not rounded.
        self.assertEqual(r["grid"][0]["status"], "unavailable_converted_rate_not_integer_ppm")
        self.assertEqual(fr(r["grid"][0]["rateOnFlowBasis"]), F(1, 22))
        self.assertEqual(r["grid"][1]["slice1RatePpm"], 100000)
        self.assertEqual(fr(r["grid"][1]["projects"][0]["npvExactMinor"]), F(89000, 121))
        self.assertEqual(r["consecutiveRateChanges"][0]["status"], "unavailable_row")
        # Real rate basis with nominal flows: real 10% -> nominal 1.1*1.1-1 = 21%.
        infl = {"basis": "nominal", "inflationPpm": 100000, "convertTo": "nominal"}
        r = run(config([proj("N", [-1000, 1100, 1210], cap="0")], [100000], rate=100000,
                       infl=infl, basis="real_after_tax"))
        self.assertEqual(r["grid"][0]["slice1RatePpm"], 210000)
        self.assertEqual(fr(r["grid"][0]["projects"][0]["npvExactMinor"]), F(89000, 121))

    def test_invalid_inputs(self):
        many = [proj("p%d" % i, [-1, 2], cap="0") for i in range(16)]
        cases = [
            (lambda c: c.update(rateGridPpm=[]), "RATE_GRID_LIMIT"),
            (lambda c: c.update(rateGridPpm=[100000, 100000]), "RATE_GRID_ORDER"),
            (lambda c: c.update(rateGridPpm=[0.1]), "INVALID_INTEGER"),
            (lambda c: c.update(rateGridPpm=[-1000000]), "INVALID_INTEGER"),
            (lambda c: c["inflation"].update(basis="mixed"), "INFLATION_BASIS"),
            (lambda c: c["inflation"].update(convertTo="ppp"), "INFLATION_BASIS"),
            (lambda c: c["inflation"].update(inflationPpm=-1000000), "INVALID_INTEGER"),
            (lambda c: c.pop("inflation"), "INPUT_FIELDS"),
            (lambda c: c.update(requestedAssurance="maybe"), "ASSURANCE_POLICY"),
            (lambda c: c.update(discountRatePpmPerPeriod=-1000000), "INVALID_INTEGER"),
            (lambda c: c.update(projects=many, rateGridPpm=list(range(0, 50000, 1000))),
             "SENSITIVITY_WORK_LIMIT"),  # 50 rates x 2^16 subsets > 2^21
        ]
        for mutate, code in cases:
            c = config(ab(), [0, 100000])
            mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as ctx:
                run(c)
            self.assertEqual(ctx.exception.code, code)

    def test_proof_required_blocked_and_input_unchanged(self):
        c = config(ab(), [0, 210000])
        c["requestedAssurance"] = "proof_required"
        out = run(c)
        self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        c = config(ab(), [0, 210000], infl={"basis": "nominal", "inflationPpm": 20000, "convertTo": "real"})
        before = copy.deepcopy(c)
        out = run(c)
        self.assertEqual(c, before)
        self.assertEqual((out["experimentStatus"], out["modelVersion"]),
                         ("not_run", "capital-budgeting-sensitivity-1.0.0"))

    def test_reference_study_specs(self):
        for name, count in [("capital-budgeting-s04-2026-12-04", 7),
                            ("capital-budgeting-sensitivity-2026-12-04", 8)]:
            spec = json.loads((STUDIES / (name + "-inputs.json")).read_text())
            self.assertEqual(spec["profile"], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == "__main__":
    unittest.main()
