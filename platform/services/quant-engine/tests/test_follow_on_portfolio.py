import copy
from fractions import Fraction
import json
from math import sqrt
from pathlib import Path
import unittest
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant.follow_on_portfolio import portfolio_follow_on
from gefi_quant.follow_on_preferred import preferred_follow_on, record_reserve_decision
from gefi_quant.waterfall import distribute_waterfall
from reference_study import execute

STUDIES = Path(__file__).with_name("reference_studies")


def common(held):
    return {"id": "common", "kind": "common", "seniority": 0, "asConvertedShares": "100", "investedMinor": "0",
            "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None, "conversionRight": "already_common",
            "fundHeldShares": held}


def new_round(multiple, pre_money, right):
    return {"classId": "next", "kind": "non_participating", "seniority": 0, "preferenceMultiplePpm": multiple,
            "participationCapMultiplePpm": None, "conversionRight": "elect_common", "preMoneyMinor": pre_money,
            "roundTotalMinor": "1000", "maxParticipationMinor": right}


def exits(date, low, high):
    return [{"scenarioId": "low", "exitDate": date, "exitProceedsMinor": low},
            {"scenarioId": "high", "exitDate": date, "exitProceedsMinor": high}]


# A: fund holds 10/100 common; 2x non-participating round of 1000 at price 10 (100 new shares);
#    right 100 -> spends 0/50/100 buy 0/5%/10% of the class. Low 1200 < 2000 claim: class takes 1200
#    (convert 600); high 2500: claim 2000 > convert 1250. Incremental proceeds half 60/100, full 120/200.
# B: fund holds 20/100 common; 1x non-participating round of 1000 at price 20 (50 new shares);
#    right 200 -> spends 0/100/200 buy 0/10%/20%. Low 600: class keeps 600 (convert 200); high 9000:
#    converts, 9000*50/150 = 3000 > 1000. Incremental proceeds half 60/300, full 120/600.
# Nets (proceeds - spend) [low, high]: A half [10, 50], full [20, 100]; B half [-40, 200], full [-80, 400].
BASE = {"currency": "USD", "minorDigits": 2, "requestedAssurance": "none", "decisionDate": "2026-01-01",
        "fund": {"reservesMinor": "200", "fundNavMinor": "2000", "maxPositionNavPpm": 500000},
        "scenarios": [{"id": "low", "scenarioWeightPpm": 500000}, {"id": "high", "scenarioWeightPpm": 500000}],
        "preferenceProfiles": [{"id": "downside", "scenarioWeightsPpm": [900000, 100000]}],
        "companies": [
            {"companyId": "A", "currentMarkMinor": "100", "existingCostBasisMinor": "100",
             "existingClasses": [common("10")], "round": new_round(2000000, "1000", "100"),
             "exits": exits("2028-01-01", "1200", "2500")},
            {"companyId": "B", "currentMarkMinor": "200", "existingCostBasisMinor": "200",
             "existingClasses": [common("20")], "round": new_round(1000000, "2000", "200"),
             "exits": exits("2027-01-01", "600", "9000")}]}
IDS = ["A=none|B=none", "A=none|B=half", "A=none|B=full", "A=half|B=none", "A=half|B=half",
       "A=half|B=full", "A=full|B=none", "A=full|B=half", "A=full|B=full"]


def F(r):
    return None if r is None else Fraction(int(r["numerator"]), int(r["denominator"]))


def by_id(result):
    return {a["allocationId"]: a for a in result["allocations"]}


def ranking(result, basis, constraints="reserve_and_concentration"):
    return next(r for r in result["rankings"] if (r["basis"], r["constraints"]) == (basis, constraints))


def failing_at(value):
    """Waterfall stand-in: no unique stable election at one exit value (real engine otherwise)."""
    def run(config):
        if config["proceedsMinor"] == value:
            raise NumericalError("NO_UNIQUE_STABLE_ELECTION_PAYOUT", "classes")
        return distribute_waterfall(config)
    return mock.patch("gefi_quant.follow_on_preferred.distribute_waterfall", run)


class PortfolioFollowOnTests(unittest.TestCase):
    def test_allocations_nets_and_reserve_depletion(self):
        r = portfolio_follow_on(BASE)
        self.assertEqual(r["computationStatus"], "computed_provisional")
        self.assertEqual([a["allocationId"] for a in r["allocations"]], IDS)
        a = by_id(r)
        # Nets add across companies: A half + B half = [10-40, 50+200] = [-30, 250].
        self.assertEqual([F(s["incrementalNetExactMinor"]) for s in a["A=half|B=half"]["scenarios"]], [-30, 250])
        self.assertEqual([a[k]["investedMinor"] for k in IDS], ["0", "100", "200", "50", "150", "250", "100", "200", "300"])
        self.assertEqual(F(a["A=half|B=half"]["reserveDepletion"]), Fraction(3, 4))  # 150 / 200
        self.assertEqual(a["A=half|B=half"]["remainingReservesMinor"], "50")
        # 250 and 300 exceed the 200 reserve: retained with reasons and values, but not ranked.
        for k, shortfall in [("A=half|B=full", "50"), ("A=full|B=full", "100")]:
            self.assertEqual((a[k]["feasibilityStatus"], a[k]["reasons"], a[k]["reserveShortfallMinor"]),
                             ("infeasible_excluded_from_ranking", ["exceeds_reserves"], shortfall))
            self.assertIsNone(a[k]["remainingReservesMinor"])
        self.assertEqual([F(s["incrementalNetExactMinor"]) for s in a["A=full|B=full"]["scenarios"]], [-60, 500])
        self.assertEqual(r["feasibleAllocationCount"], 7)
        self.assertFalse(r["scenarioWeightsAreProbabilities"])

    def test_reference_ranking_and_reserve_constraint_changes_top(self):
        r = portfolio_follow_on(BASE)
        # 0.5/0.5 weighted nets: nn 0, nh 80, nf 160, hn 30, hh 110, hf 190, fn 60, fh 140, ff 220.
        weighted = [F(a["weightedIncrementalNetExactMinor"]["reference"]) for a in r["allocations"]]
        self.assertEqual(weighted, [0, 80, 160, 30, 110, 190, 60, 140, 220])
        ref = r["rankings"][0]
        self.assertEqual(ref["ranks"], dict(zip(IDS, [7, 4, 1, 6, 3, None, 5, 2, None])))
        self.assertEqual(ref["topAllocationIds"], ["A=none|B=full"])
        free = ranking(r, "weighted_incremental_net:reference", "unconstrained")
        self.assertEqual(free["topAllocationIds"], ["A=full|B=full"])  # 220 without the reserve limit
        self.assertEqual((free["sameRanksAsReference"], free["sameTopAsReference"]), (False, False))

    def test_scenario_regret_and_minimax(self):
        r = portfolio_follow_on(BASE)
        # Best feasible per scenario: low fn = 20, high nf = 400. Regret = best - net.
        self.assertEqual([s["regretReferenceAllocationIds"] for s in r["scenarios"]],
                         [["A=full|B=none"], ["A=none|B=full"]])
        a = by_id(r)
        self.assertEqual([F(s["regretExactMinor"]) for s in a["A=full|B=half"]["scenarios"]], [40, 100])
        self.assertEqual([F(s["regretExactMinor"]) for s in a["A=none|B=full"]["scenarios"]], [100, 0])
        # Max regrets: nn 400, nh 200, nf 100, hn 350, hh 150, fn 300, fh 100 -> nf and fh tie.
        self.assertEqual([F(a[k]["maxRegretExactMinor"]) for k in IDS],
                         [400, 200, 100, 350, 150, None, 300, 100, None])
        minimax = ranking(r, "minimax_regret")
        self.assertEqual(minimax["topAllocationIds"], ["A=none|B=full", "A=full|B=half"])
        self.assertFalse(minimax["sameTopAsReference"])

    def test_preference_profile_and_path_sensitivity(self):
        r = portfolio_follow_on(BASE)
        # Downside 0.9/0.1: nn 0, nh -16, nf -32, hn 14, hh -2, fn 28, fh 12 -> fn leads.
        down = ranking(r, "weighted_incremental_net:downside")
        self.assertEqual(down["topAllocationIds"], ["A=full|B=none"])
        # Path (1-t)R + tP from nf (R 160, P -32): fh (R 140, P 12) ties at t = 20/(20+44) = 5/16;
        # fn and hh at 5/8, hn at 65/88, nn and nh at 5/6.
        s = r["preferenceSensitivity"][0]
        self.assertEqual((s["status"], s["referenceTopAllocationIds"], F(s["firstChangePathFraction"]),
                          s["overtakingAllocationIds"]),
                         ("top_changes_along_path", ["A=none|B=full"], Fraction(5, 16), ["A=full|B=half"]))
        c = copy.deepcopy(BASE)
        c["preferenceProfiles"] = [{"id": "upside", "scenarioWeightsPpm": [0, 1000000]}]
        r = portfolio_follow_on(c)
        # High-only nets: nf 400 beats every feasible allocation there too, so it is never overtaken.
        self.assertEqual(r["preferenceSensitivity"][0]["status"], "reference_top_not_overtaken")
        self.assertIsNone(r["preferenceSensitivity"][0]["firstChangePathFraction"])
        self.assertTrue(ranking(r, "weighted_incremental_net:upside")["sameTopAsReference"])

    def test_dated_irr_and_moic_with_mixed_exit_dates(self):
        a = by_id(portfolio_follow_on(BASE))
        irr = lambda k, j: a[k]["scenarios"][j]["incrementalIrr"]["annualRate"]
        # nf: -200 now, +600 / +120 after 365 days (B exits 2027) -> 3x and 0.6x in one year.
        self.assertAlmostEqual(irr("A=none|B=full", 1), 2.0, delta=1e-9)
        self.assertAlmostEqual(irr("A=none|B=full", 0), -0.4, delta=1e-9)
        # fn: -100 now, +200 after 730 days (A exits 2028) -> sqrt(2) - 1.
        self.assertAlmostEqual(irr("A=full|B=none", 1), sqrt(2) - 1, delta=1e-9)
        # fh high: -200 now, +300 at 1y, +200 at 2y; x = 1/(1+r): 2x^2 + 3x - 2 = 0 -> x = 1/2, r = 1.
        self.assertAlmostEqual(irr("A=full|B=half", 1), 1.0, delta=1e-9)
        self.assertEqual(F(a["A=full|B=half"]["scenarios"][1]["incrementalMoic"]), Fraction(5, 2))  # 500/200
        self.assertEqual(a["A=none|B=none"]["scenarios"][0]["incrementalIrr"],
                         {"status": "unavailable_zero_investment", "annualRate": None})
        self.assertIsNone(a["A=none|B=none"]["scenarios"][0]["incrementalMoic"])

    def test_concentration_limit_excludes_one_company(self):
        c = copy.deepcopy(BASE)
        c["fund"]["maxPositionNavPpm"] = 100000
        r = portfolio_follow_on(c)
        # A full (100+100)/2000 = 0.10 passes; B half (200+100)/2000 = 0.15 and full 0.20 fail.
        self.assertEqual([o["concentrationFeasible"] for o in r["companies"][1]["options"]], [True, False, False])
        self.assertEqual(F(r["companies"][0]["options"][2]["concentration"]), Fraction(1, 10))
        a = by_id(r)
        self.assertEqual(a["A=none|B=full"]["reasons"], ["exceeds_concentration_limit:B"])
        self.assertEqual(a["A=full|B=full"]["reasons"], ["exceeds_reserves", "exceeds_concentration_limit:B"])
        self.assertEqual(r["feasibleAllocationCount"], 3)  # nn, hn, fn
        self.assertEqual(r["rankings"][0]["topAllocationIds"], ["A=full|B=none"])  # 60 > 30 > 0

    def test_insufficient_reserves_for_competing_needs(self):
        c = copy.deepcopy(BASE)
        c["fund"]["reservesMinor"] = "120"
        r = portfolio_follow_on(c)
        # Feasible spends <= 120: nn 0, nh 100, hn 50, fn 100 -> reference nets 0, 80, 30, 60.
        self.assertEqual(r["feasibleAllocationCount"], 4)
        self.assertEqual(r["rankings"][0]["topAllocationIds"], ["A=none|B=half"])
        a = by_id(r)
        self.assertEqual((a["A=none|B=half"]["remainingReservesMinor"], F(a["A=none|B=half"]["reserveDepletion"])),
                         ("20", Fraction(5, 6)))
        self.assertEqual(a["A=half|B=half"]["reasons"], ["exceeds_reserves"])

    def test_slice_two_unavailable_waterfall_path(self):
        # Previously untested follow-on-preferred-1.0.0 path. Slice-2 base case (1x NP, fund 10/100,
        # 0/50/100 buys 0/5/10% of the class); the 'up' exit has no unique stable election.
        c = {"currency": "USD", "minorDigits": 2, "requestedAssurance": "none", "decisionDate": "2026-01-01",
             "companyId": "A", "existingClasses": [common("10")],
             "round": {**new_round(1000000, "1000", "100"), "classId": "seriesB"},
             "fund": {"reservesMinor": "100", "fundNavMinor": "1000", "maxPositionNavPpm": 500000,
                      "currentMarkMinor": "100", "existingCostBasisMinor": "100"},
             "scenarios": [{"id": s, "exitDate": "2027-01-01", "exitProceedsMinor": v, "scenarioWeightPpm": w}
                           for s, v, w in [("down", "600", 250000), ("mid", "1500", 250000), ("up", "4000", 500000)]]}
        with failing_at("4000"):
            r = preferred_follow_on(c)
        self.assertEqual(r["computationStatus"], "computed_partial_unavailable_scenarios")
        up = r["scenarios"][2]
        self.assertEqual((up["status"], up["code"], up["newClassElection"], up["regretReferenceOptionIds"],
                          up["preferenceChangesRanking"]),
                         ("unavailable_waterfall", "NO_UNIQUE_STABLE_ELECTION_PAYOUT", None, None, None))
        # down 600 -> class keeps 600: fund 0/30/60; mid 1500 -> class 1000, common 500: 50/100/150.
        self.assertEqual([[F(s["fundProceedsExactMinor"]) for s in o["scenarios"]] for o in r["options"]],
                         [[0, 50, None], [30, 100, None], [60, 150, None]])
        self.assertEqual([F(o["scenarios"][0]["regretExactMinor"]) for o in r["options"]], [0, 20, 40])
        self.assertEqual([o["weightedNetExactMinor"] for o in r["options"]], [None, None, None])
        self.assertEqual([o["rankWeightedNetFeasible"] for o in r["options"]], [None, None, None])
        # Slice 1 (no waterfall) still prices 'up' as common: 10/200, 15/200, 20/200 of 4000.
        self.assertEqual([F(o["scenarios"][2]["commonEquityProceedsExactMinor"]) for o in r["options"]], [200, 300, 400])
        self.assertIsNone(r["options"][2]["scenarios"][2]["preferenceEffectExactMinor"])
        ranks = {x["basis"]: x["ranks"] for x in r["rankings"] if x["constraints"] == "reserve_and_concentration"}
        self.assertEqual(ranks["scenario_net_value:up"], {"none": None, "half": None, "full": None})
        self.assertEqual(ranks["scenario_net_value:down"], {"none": 1, "half": 2, "full": 3})

    def test_unavailable_scenario_is_propagated_not_guessed(self):
        c = copy.deepcopy(BASE)
        c["preferenceProfiles"].append({"id": "low_only", "scenarioWeightsPpm": [1000000, 0]})
        with failing_at("9000"):  # B's high exit
            r = portfolio_follow_on(c)
        self.assertEqual(r["computationStatus"], "computed_partial_unavailable_scenarios")
        self.assertEqual([x["unavailableScenarioIds"] for x in r["companies"]], [[], ["high"]])
        self.assertEqual(r["companies"][1]["analysisStatus"], "computed_partial_unavailable_scenarios")
        high = r["scenarios"][1]
        self.assertEqual((high["status"], high["unavailableCompanyIds"], high["regretReferenceAllocationIds"]),
                         ("unavailable_waterfall", ["B"], None))
        a = by_id(r)
        cell = a["A=full|B=none"]["scenarios"][1]
        self.assertEqual((cell["status"], cell["incrementalNetExactMinor"], cell["incrementalIrr"]),
                         ("unavailable_waterfall", None, None))
        self.assertEqual(F(a["A=none|B=full"]["scenarios"][0]["regretExactMinor"]), 100)  # low still: 20 - (-80)
        self.assertIsNone(a["A=none|B=full"]["maxRegretExactMinor"])
        self.assertIsNone(a["A=full|B=none"]["weightedIncrementalNetExactMinor"]["reference"])
        # A profile with zero weight on the missing scenario stays computable: low nets, fn = 20 leads.
        self.assertEqual(F(a["A=full|B=none"]["weightedIncrementalNetExactMinor"]["low_only"]), 20)
        self.assertEqual(ranking(r, "weighted_incremental_net:low_only")["topAllocationIds"], ["A=full|B=none"])
        self.assertEqual((r["rankings"][0]["topAllocationIds"], r["rankings"][0]["sameTopAsReference"]), ([], None))
        self.assertEqual([s["status"] for s in r["preferenceSensitivity"]], ["unavailable_weighted_values"] * 2)

    def test_consistent_exit_assumptions_and_ledger_handoff(self):
        r = portfolio_follow_on(BASE)
        # A one-company allocation equals slice 2's option minus 'none' proceeds on the same exits.
        solo = preferred_follow_on({
            "currency": "USD", "minorDigits": 2, "requestedAssurance": "none", "decisionDate": "2026-01-01",
            "companyId": "B", "existingClasses": [common("20")], "round": new_round(1000000, "2000", "200"),
            "fund": {"reservesMinor": "200", "fundNavMinor": "2000", "maxPositionNavPpm": 500000,
                     "currentMarkMinor": "200", "existingCostBasisMinor": "200"},
            "scenarios": [{"id": "low", "exitDate": "2027-01-01", "exitProceedsMinor": "600", "scenarioWeightPpm": 500000},
                          {"id": "high", "exitDate": "2027-01-01", "exitProceedsMinor": "9000",
                           "scenarioWeightPpm": 500000}]})
        proceeds = [[F(s["fundProceedsExactMinor"]) for s in o["scenarios"]] for o in solo["options"]]
        self.assertEqual([F(s["incrementalProceedsExactMinor"]) for s in by_id(r)["A=none|B=full"]["scenarios"]],
                         [proceeds[2][j] - proceeds[0][j] for j in range(2)])
        self.assertEqual(r["companies"][1]["analysisConfigurationSha256"], solo["configurationSha256"])
        # The per-company digest feeds the unchanged slice-2 ledger; the team decides, nothing is selected.
        out = record_reserve_decision({
            "currency": "USD", "minorDigits": 2, "requestedAssurance": "none",
            "analysisDigest": r["companies"][1]["decisionDigest"],
            "decision": {"optionId": "half", "decidedBy": "ic-team", "decidedAt": "2026-01-02", "rationale": "Team view."},
            "ledger": {"fundId": "F1", "reservesMinor": "200", "commitments": []}})
        self.assertEqual((out["status"], out["ledger"]["remainingReservesMinor"]), ("recorded_team_decision", "100"))
        self.assertEqual(r["recommendation"], "none_team_records_decisions_with_record_reserve_decision")

    def test_invalid_inputs(self):
        cases = [
            ("SCENARIO_WEIGHTS_SUM", "scenarioWeightPpm", lambda c: c["scenarios"][0].update(scenarioWeightPpm=1)),
            ("PROFILE_WEIGHTS_SUM", "scenarioWeightsPpm",
             lambda c: c["preferenceProfiles"][0].update(scenarioWeightsPpm=[900000, 0])),
            ("PROFILE_ALIGNMENT", "scenarioWeightsPpm",
             lambda c: c["preferenceProfiles"][0].update(scenarioWeightsPpm=[1000000])),
            ("DUPLICATE_PROFILE", "reference", lambda c: c["preferenceProfiles"][0].update(id="reference")),
            ("EXIT_SCENARIO_ALIGNMENT", "B", lambda c: c["companies"][1]["exits"].reverse()),
            ("DUPLICATE_COMPANY", "A", lambda c: c["companies"][1].update(companyId="A")),
            ("COMPANY_LIMIT", "companies", lambda c: c["companies"].extend(copy.deepcopy(c["companies"]) * 2)),
            ("FUND_NAV_CASH_MARK_RECONCILIATION", "fundNavMinor", lambda c: c["fund"].update(fundNavMinor="450")),
            ("SCENARIO_ID_DATE", "A:low", lambda c: c["companies"][0]["exits"][0].update(exitDate="2026-01-01")),
            ("PREFERRED_ROUND_REQUIRED", "B:round.kind", lambda c: c["companies"][1]["round"].update(kind="common")),
            ("INPUT_FIELDS", "portfolioFollowOn", lambda c: c.update(extra=1)),
        ]
        for code, field, mutate in cases:
            c = copy.deepcopy(BASE)
            mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                portfolio_follow_on(c)
            self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_proof_required_and_input_immutability(self):
        c = copy.deepcopy(BASE)
        snapshot = copy.deepcopy(c)
        portfolio_follow_on(c)
        self.assertEqual(c, snapshot)
        out = portfolio_follow_on({**c, "requestedAssurance": "proof_required"})
        self.assertEqual((out["computationStatus"], out["code"], out["experimentStatus"]),
                         ("blocked", "UNSUPPORTED_CAPABILITY", "not_run"))

    def test_reference_study_inputs_execute(self):
        name = "follow-on-portfolio-2026-12-04"
        spec = json.loads((STUDIES / (name + "-inputs.json")).read_text())
        self.assertEqual((spec["profile"], spec["module"], spec["entry"]),
                         (name, "follow_on_portfolio", "portfolio_follow_on"))
        self.assertEqual(len(execute(spec)), 8)


if __name__ == "__main__":
    unittest.main()
