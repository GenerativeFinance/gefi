import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.follow_on_preferred import preferred_follow_on, record_reserve_decision
from reference_study import execute

STUDIES = Path(__file__).with_name("reference_studies")
COMMON = {"id": "common", "kind": "common", "seniority": 0, "asConvertedShares": "100", "investedMinor": "0",
          "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None, "conversionRight": "already_common",
          "fundHeldShares": "10"}
# Fund holds 10 of 100 common; pre-money 1000 -> price 10; round 1000 -> 100 new shares, post 200.
BASE = {"currency": "USD", "minorDigits": 2, "requestedAssurance": "none", "decisionDate": "2026-01-01",
        "companyId": "A", "existingClasses": [COMMON],
        "round": {"classId": "seriesB", "kind": "non_participating", "seniority": 0,
                  "preferenceMultiplePpm": 1000000, "participationCapMultiplePpm": None,
                  "conversionRight": "elect_common", "preMoneyMinor": "1000", "roundTotalMinor": "1000",
                  "maxParticipationMinor": "100"},
        "fund": {"reservesMinor": "100", "fundNavMinor": "1000", "maxPositionNavPpm": 500000,
                 "currentMarkMinor": "100", "existingCostBasisMinor": "100"},
        "scenarios": [{"id": "down", "exitDate": "2027-01-01", "exitProceedsMinor": "600", "scenarioWeightPpm": 250000},
                      {"id": "mid", "exitDate": "2027-01-01", "exitProceedsMinor": "1500", "scenarioWeightPpm": 250000},
                      {"id": "up", "exitDate": "2027-01-01", "exitProceedsMinor": "4000", "scenarioWeightPpm": 500000}]}


def F(r):
    if r is None or isinstance(r, int):
        return r
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def col(result, metric):
    """{optionId: [metric per scenario as Fraction]}"""
    return {o["optionId"]: [F(s[metric]) for s in o["scenarios"]] for o in result["options"]}


def single(c, exit_value):
    c["scenarios"] = [{"id": "base", "exitDate": "2027-01-01", "exitProceedsMinor": exit_value,
                       "scenarioWeightPpm": 1000000}]
    return c


def decision(digest, option, reserves="100", commitments=(), decided_at="2026-01-05"):
    return {"currency": "USD", "minorDigits": 2, "requestedAssurance": "none", "analysisDigest": digest,
            "decision": {"optionId": option, "decidedBy": "ic-team", "decidedAt": decided_at,
                         "rationale": "Team judgement recorded verbatim."},
            "ledger": {"fundId": "F1", "reservesMinor": reserves, "commitments": list(commitments)}}


class PreferredFollowOnTests(unittest.TestCase):
    def test_non_participating_preference_and_conversion(self):
        # 1x non-participating on 1000: down 600 -> pref keeps all 600 (as-converted 300);
        # mid 1500 -> pref 1000, common 500 (as-converted 750 < 1000); up 4000 -> converts, 2000 each.
        r = preferred_follow_on(BASE)
        self.assertEqual(r["computationStatus"], "computed_provisional")
        self.assertEqual([s["newClassElection"] for s in r["scenarios"]], ["preference", "preference", "converted_common"])
        # Fund: 10/100 common + (0,5,10)/100 of the new class.
        self.assertEqual(col(r, "fundProceedsExactMinor"),
                         {"none": [0, 50, 200], "half": [30, 100, 300], "full": [60, 150, 400]})
        self.assertEqual([o["investedMinor"] for o in r["options"]], ["0", "50", "100"])
        self.assertEqual([F(o["ownershipAsConverted"]) for o in r["options"]],
                         [Fraction(10, 200), Fraction(15, 200), Fraction(20, 200)])
        self.assertEqual(r["capitalization"]["waterfallShareScale"], 1)

    def test_regret_weighted_moic_and_ranks(self):
        r = preferred_follow_on(BASE)
        # Net of new cash: none 0,50,200; half -20,50,250; full -40,50,300. Best per scenario 0, 50, 300.
        self.assertEqual(col(r, "regretExactMinor"),
                         {"none": [0, 0, 100], "half": [20, 0, 50], "full": [40, 0, 0]})
        # Weighted net: none .25*0+.25*50+.5*200=112.5; half -5+12.5+125=132.5; full -10+12.5+150=152.5.
        self.assertEqual([F(o["weightedNetExactMinor"]) for o in r["options"]],
                         [Fraction(225, 2), Fraction(265, 2), Fraction(305, 2)])
        # Position MOIC = proceeds/(100 basis + spend): none 0,.5,2; half .2,2/3,2; full .3,.75,2.
        self.assertEqual([F(o["weightedPositionMoic"]) for o in r["options"]],
                         [Fraction(9, 8), Fraction(73, 60), Fraction(101, 80)])
        # Incremental MOIC (proceeds - none)/spend: .6, 1, 2 for both -> weighted 1.4; none unavailable.
        self.assertEqual([F(o["weightedIncrementalMoic"]) for o in r["options"]], [None, Fraction(7, 5), Fraction(7, 5)])
        self.assertEqual(col(r, "rankFeasible"), {"none": [1, 1, 3], "half": [2, 1, 2], "full": [3, 1, 1]})
        self.assertEqual([o["rankWeightedNetFeasible"] for o in r["options"]], [3, 2, 1])
        same = {(x["basis"], x["constraints"]): x["sameRanksAsReference"] for x in r["rankings"]}
        self.assertFalse(same[("scenario_net_value:down", "reserve_and_concentration")])
        self.assertTrue(same[("scenario_net_value:up", "reserve_and_concentration")])
        self.assertEqual(r["scenarios"][1]["regretReferenceOptionIds"], ["none", "half", "full"])
        self.assertFalse(r["scenarioWeightsAreProbabilities"])

    def test_common_equity_comparison_from_slice_one(self):
        r = preferred_follow_on(BASE)
        # Common equity (follow-on-1.0.0): ownership 10/200, 15/200, 20/200 of 600, 1500, 4000.
        self.assertEqual(col(r, "commonEquityProceedsExactMinor"),
                         {"none": [30, 75, 200], "half": [45, Fraction(225, 2), 300], "full": [60, 150, 400]})
        self.assertEqual(col(r, "preferenceEffectExactMinor"),
                         {"none": [-30, -25, 0], "half": [-15, Fraction(-25, 2), 0], "full": [0, 0, 0]})
        # Mid: common nets 75 > 62.5 > 50 but preferred nets tie at 50 -> ranking changed.
        self.assertEqual([s["preferenceChangesRanking"] for s in r["scenarios"]], [False, True, False])
        self.assertEqual(r["commonEquityComparison"],
                         {"status": "computed_by_follow_on-1.0.0", "constraintAgreement": True})

    def test_participating_capped_hand_values(self):
        c = copy.deepcopy(BASE)
        c["round"].update(kind="participating", participationCapMultiplePpm=2000000)
        c["scenarios"] = [{"id": s, "exitDate": "2027-01-01", "exitProceedsMinor": v, "scenarioWeightPpm": w}
                          for s, v, w in [("a", "2000", 300000), ("b", "3500", 300000), ("c", "5000", 400000)]]
        r = preferred_follow_on(c)
        # 2000: pref 1000 + 1000/2 = 1500 < cap 2000, common 500 (convert would give 1000).
        # 3500: pref 1000 + min(1250, 1000) = 2000 capped, common 1500 (convert gives 1750 < 2000).
        # 5000: capped 2000 < converted 2500 -> converts, 2500 each.
        self.assertEqual([s["newClassElection"] for s in r["scenarios"]], ["preference", "preference", "converted_common"])
        self.assertEqual(col(r, "fundProceedsExactMinor"),
                         {"none": [50, 150, 250], "half": [125, 250, 375], "full": [200, 350, 500]})
        self.assertEqual(col(r, "incrementalMoic")["full"], [Fraction(3, 2), 2, Fraction(5, 2)])

    def test_seniority_changes_outcome(self):
        c = single(copy.deepcopy(BASE), "1200")
        c["existingClasses"] = [
            {**COMMON, "asConvertedShares": "50", "fundHeldShares": "0"},
            {"id": "seed", "kind": "non_participating", "seniority": 1, "asConvertedShares": "50",
             "investedMinor": "500", "preferenceMultiplePpm": 1000000, "participationCapMultiplePpm": None,
             "conversionRight": "elect_common", "fundHeldShares": "20"}]
        # New senior: new 1000, seed 200, common 0 -> fund 20/50*200=80 (+0/50/100) -> all nets 80.
        self.assertEqual(col(preferred_follow_on(c), "netOfInvestmentExactMinor"),
                         {"none": [80], "half": [80], "full": [80]})
        # Seed senior: seed 500, new 700 -> fund 200, 200+35, 200+70 -> nets 200, 185, 170.
        c["existingClasses"][1]["seniority"], c["round"]["seniority"] = 0, 1
        self.assertEqual(col(preferred_follow_on(c), "netOfInvestmentExactMinor"),
                         {"none": [200], "half": [185], "full": [170]})
        # Pari passu: claims 1000:500 share 1200 -> new 800, seed 400 -> fund 160, 200, 240.
        c["round"]["seniority"] = 0
        self.assertEqual(col(preferred_follow_on(c), "fundProceedsExactMinor"),
                         {"none": [160], "half": [200], "full": [240]})

    def test_concentration_and_reserve_exclusions_are_retained(self):
        c = copy.deepcopy(BASE)
        c["fund"]["maxPositionNavPpm"] = 150000  # full (100+100)/1000 = 0.2 > 0.15; half 0.15 passes
        r = preferred_follow_on(c)
        full = r["options"][2]
        self.assertEqual((full["feasibilityStatus"], full["reasons"]),
                         ("infeasible_excluded_from_ranking", ["exceeds_concentration_limit"]))
        self.assertEqual(F(full["concentration"]), Fraction(1, 5))
        self.assertEqual(col(r, "regretExactMinor")["full"], [None, None, None])
        self.assertEqual(col(r, "regretExactMinor")["half"], [20, 0, 0])  # up: best feasible is half 250
        self.assertEqual(col(r, "fundProceedsExactMinor")["full"], [60, 150, 400])  # still reported
        self.assertEqual(r["rankings"][0]["ranks"], {"none": 2, "half": 1, "full": None})
        self.assertEqual(r["rankings"][1]["ranks"], {"none": 3, "half": 2, "full": 1})
        self.assertFalse(r["rankings"][1]["sameRanksAsReference"])
        c = copy.deepcopy(BASE)
        c["fund"]["reservesMinor"] = "60"
        self.assertEqual(preferred_follow_on(c)["options"][2]["reasons"], ["exceeds_reserves"])

    def test_fractional_round_shares_are_scaled_exactly(self):
        c = single(copy.deepcopy(BASE), "600")
        c["round"]["preMoneyMinor"] = "3000"  # price 30 -> 1000/30 = 100/3 new shares; scale 3
        r = preferred_follow_on(c)
        self.assertEqual(r["capitalization"]["waterfallShareScale"], 3)
        self.assertEqual(F(r["capitalization"]["newClassShares"]), Fraction(100, 3))
        # Full: 10 + 10/3 of 400/3 shares = 1/10; pref keeps 600 (as-converted 150) -> fund 60.
        self.assertEqual(F(r["options"][2]["ownershipAsConverted"]), Fraction(1, 10))
        self.assertEqual(col(r, "fundProceedsExactMinor")["full"], [60])

    def test_unavailable_slice_one_comparison_is_explicit(self):
        c = single(copy.deepcopy(BASE), "1500")
        c["scenarios"][0]["id"] = "mid.v1"  # accepted here, rejected by follow-on-1.0.0 ids
        r = preferred_follow_on(c)
        self.assertEqual(r["commonEquityComparison"]["status"], "unavailable_follow_on_rejected_input")
        self.assertEqual(col(r, "commonEquityProceedsExactMinor")["full"], [None])
        self.assertEqual(col(r, "fundProceedsExactMinor")["full"], [150])
        self.assertIsNone(r["scenarios"][0]["preferenceChangesRanking"])

    def test_invalid_inputs(self):
        cases = [
            ("SCENARIO_WEIGHTS_SUM", lambda c: c["scenarios"][0].update(scenarioWeightPpm=1)),
            ("SCENARIO_ID_DATE", lambda c: c["scenarios"][0].update(exitDate="2026-01-01")),
            ("PREFERRED_ROUND_REQUIRED", lambda c: c["round"].update(kind="common")),
            ("UNSUPPORTED_PREFERENCE_KIND", lambda c: c["round"].update(kind="exotic")),
            ("UNRESOLVED_PREFERENCE_CLAUSE", lambda c: c["round"].update(participationCapMultiplePpm=2000000)),
            ("FUND_HOLDING_EXCEEDS_CLASS", lambda c: c["existingClasses"][0].update(fundHeldShares="101")),
            ("FUND_NAV_CASH_MARK_RECONCILIATION", lambda c: c["fund"].update(fundNavMinor="150")),
            ("ROUND_TERMS", lambda c: c["round"].update(maxParticipationMinor="1001")),
            ("INPUT_FIELDS", lambda c: c.update(extra=1)),
            ("ASSURANCE_POLICY", lambda c: c.update(requestedAssurance="maybe")),
        ]
        for code, mutate in cases:
            c = copy.deepcopy(BASE)
            mutate(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                preferred_follow_on(c)
            self.assertEqual(raised.exception.code, code)

    def test_record_decision_and_insufficient_reserves_retained(self):
        digest = preferred_follow_on(BASE)["decisionDigest"]
        first = record_reserve_decision(decision(digest, "half"))
        self.assertEqual((first["status"], first["recommendation"]),
                         ("recorded_team_decision", "none_team_decision_recorded"))
        self.assertEqual(first["ledger"]["remainingReservesMinor"], "50")  # 100 - 50
        self.assertEqual(F(first["entry"]["concentration"]), Fraction(3, 20))  # (100+50)/1000
        second = record_reserve_decision(decision(digest, "full", commitments=first["ledger"]["commitments"]))
        self.assertEqual(second["status"], "rejected_insufficient_reserves")  # 100 > 50 remaining
        self.assertEqual([e["status"] for e in second["ledger"]["commitments"]],
                         ["recorded_team_decision", "rejected_insufficient_reserves"])
        self.assertEqual((second["ledger"]["committedMinor"], second["ledger"]["remainingReservesMinor"]), ("50", "50"))
        self.assertEqual(second["entry"]["sequence"], 2)

    def test_record_decision_concentration_includes_prior_commitments(self):
        c = copy.deepcopy(BASE)
        c["fund"]["maxPositionNavPpm"] = 200000
        digest = preferred_follow_on(c)["decisionDigest"]
        ledger = []
        for option, expected in [("half", "recorded_team_decision"), ("half", "recorded_team_decision"),
                                 ("full", "rejected_concentration_limit")]:
            # (100 mark + prior 0/50/100 + spend 50/50/100)/1000 = 0.15, 0.2, 0.3 against 0.2.
            out = record_reserve_decision(decision(digest, option, reserves="300", commitments=ledger))
            self.assertEqual(out["status"], expected)
            ledger = out["ledger"]["commitments"]
        self.assertEqual(out["entry"]["reasons"], ["exceeds_concentration_limit"])
        self.assertEqual(out["ledger"]["remainingReservesMinor"], "200")

    def test_record_decision_invalid_inputs(self):
        digest = preferred_follow_on(BASE)["decisionDigest"]
        tampered = {**digest, "options": [{**digest["options"][0], "investedMinor": "1"}] + digest["options"][1:]}
        overcommitted = record_reserve_decision(decision(digest, "full"))["ledger"]["commitments"]
        cases = [
            ("UNKNOWN_OPTION", decision(digest, "double")),
            ("DIGEST_INTEGRITY", decision(tampered, "none")),
            ("DECISION_BEFORE_ANALYSIS", decision(digest, "none", decided_at="2025-12-31")),
            ("LEDGER_OVERCOMMITTED", decision(digest, "none", reserves="50", commitments=overcommitted)),
        ]
        blank = decision(digest, "none")
        blank["decision"]["rationale"] = "   "
        cases.append(("RATIONALE_REQUIRED", blank))
        for code, config in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                record_reserve_decision(config)
            self.assertEqual(raised.exception.code, code)

    def test_proof_required_and_input_immutability(self):
        c = copy.deepcopy(BASE)
        snapshot = copy.deepcopy(c)
        digest = preferred_follow_on(c)["decisionDigest"]
        self.assertEqual(c, snapshot)
        config = decision(digest, "half")
        snapshot = copy.deepcopy(config)
        record_reserve_decision(config)
        self.assertEqual(config, snapshot)
        for fn, cfg in [(preferred_follow_on, {**c, "requestedAssurance": "proof_required"}),
                        (record_reserve_decision, {**config, "requestedAssurance": "proof_required"})]:
            out = fn(cfg)
            self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_reference_study_inputs_execute(self):
        for name, count in [("follow-on-s04-2026-12-04", 7), ("follow-on-preferred-2026-12-04", 8)]:
            spec = json.loads((STUDIES / (name + "-inputs.json")).read_text())
            self.assertEqual(spec["profile"], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == "__main__":
    unittest.main()
