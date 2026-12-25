"""Synthetic studies for each model class (#1548): refusal before compute, attempts, counts and class rules."""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction as F
from pathlib import Path
import random
import re
import unittest

from evaluation_study import MODEL_CLASSES, VERSION, Refused, dispatch, resolve

PIN = {name: str(i) * 64 for i, name in enumerate(("model", "baseline", "environment", "observed", "unlabelled", "rec", "pred", "gen", "strat"), 1)}
CATALOGUE = {"modelClasses": list(MODEL_CLASSES), "models": {PIN["model"]}, "baselines": {PIN["baseline"], PIN["model"]}, "environments": {PIN["environment"]}, "remainingBudgetUnits": 10_000,
             "protocols": dict(zip((PIN["rec"], PIN["pred"], PIN["gen"], PIN["strat"]), MODEL_CLASSES)),
             "snapshots": {PIN["observed"]: {"revoked": False, "purposes": ["research"], "labels": True}, PIN["unlabelled"]: {"revoked": False, "purposes": ["research"], "labels": False}}}


def request(kind, planned, **change):
    protocol = dict(zip(MODEL_CLASSES, (PIN["rec"], PIN["pred"], PIN["gen"], PIN["strat"])))[kind]
    return {"version": VERSION, "modelClass": kind, "model": {"id": "m", "version": "1", "sha256": PIN["model"]}, "snapshots": [{"id": "s", "sha256": PIN["observed"]}], "purpose": "research",
            "protocol": {"id": "p", "version": "1", "sha256": protocol}, "baseline": {"id": "reference", "sha256": PIN["baseline"]}, "environmentSha256": PIN["environment"],
            "seeds": [] if kind == "financial_reconciliation" else [7], "plannedUnits": planned, "budgetUnits": 1000, "unit": "USD", "horizon": "1 month",
            "targetVintage": "first-release" if kind == "predictive_evaluation" else None, "executionMode": "simulation"} | change


def day(n):
    return (date(2024, 1, 1) + timedelta(days=n - 1)).isoformat() + "T00:00:00Z"


def forecast_case(vintage="first-release", shift=0.0, days=40):
    rng = random.Random(1548)
    samples = [{"id": f"d{n}", "asset": "syn", "prediction_at": day(n), "feature_available_at": day(n), "label_end": day(n + 1), "vintage_id": vintage, "features": (float(n),), "actual": rng.gauss(0, 1) + shift}
               for n in range(1, days + 1)]
    folds = {"id": "f", "version": "1", "firstOrigin": day(11), "endOrigins": day(days + 1), "stepSeconds": 5 * 86400, "window": "expanding", "windowSeconds": None, "horizonSeconds": 86400, "embargoSeconds": 86400, "minTrain": 5}
    made = {row["id"]: {"forecast": row["actual"] - shift + rng.gauss(0, .2), "baseline": 2.0, "regime": "all", "interval": None, "quantiles": None} for row in samples[10:]}
    return {"samples": samples, "vintages": {vintage: day(1)}, "folds": folds, "forecasts": made,
            "comparison": {"loss": "squared", "intervalLevel": .9, "blockLength": 3, "bootstrapReps": 200, "dmLags": 2, "tailLevel": .9, "worstK": 3}}


BARS = [{"date": f"2024-03-{n:02d}", "mid": str(100 + n), "volume": "1000"} for n in range(1, 21)]
COSTS = {"id": "c", "feeBps": "10", "halfSpreadBps": "5", "impactBpsPerParticipation": "0", "latencyBars": 1, "fundingBpsAnnual": "0", "borrowBpsAnnual": "0"}


def strategy_case(**change):
    trades = [{"id": f"t{i}", "asset": "A", "direction": "long", "quantity": "10", "entrySignal": 3 * i, "exitSignal": 3 * i + 2} for i in range(5)]
    return {"trades": trades, "bars": {"A": BARS}, "costs": COSTS, "universe": {"A": ["2024-01-01", "2024-12-31"]}, "openingCash": "1500", "maxParticipation": "0.05",
            "baselineNet": {f"t{i}": "0" for i in range(5)}, "blockLength": 2} | change


class Study(unittest.TestCase):
    def once(self, asked, delivered):
        return dispatch(asked, lambda: CATALOGUE, [], "a1", lambda: delivered)

    def completed(self, asked, delivered):
        attempt = self.once(asked, delivered)
        self.assertEqual((attempt["outcome"], attempt["reason"]), ("completed", None))
        return attempt["result"]


class Dispatch(Study):
    def test_class_names_match_the_schema_and_the_web_index(self):
        root = Path(__file__).resolve().parents[2]
        schema = re.search(r"export const ModelClass = z\.enum\(\[(.*?)\]\)", (root / "packages/schemas/src/domain/research-protocol.ts").read_text(encoding="utf-8")).group(1)
        index = (root / "apps/web/src/lib/m8/model-class-index.ts").read_text(encoding="utf-8").split("MODEL_CLASSES = [")[1].split("] as const")[0]
        self.assertEqual(set(re.findall(r'"(\w+)"', schema)), set(MODEL_CLASSES))
        self.assertEqual(set(re.findall(r'id: "(\w+)"', index)), set(MODEL_CLASSES))

    def test_refusals_come_before_any_compute(self):
        def compute():
            self.fail("compute must not run")
        base = request("financial_reconciliation", 2)
        revoked, unsupported, budget = deepcopy(CATALOGUE), deepcopy(CATALOGUE), deepcopy(CATALOGUE)
        revoked["snapshots"][PIN["observed"]]["revoked"] = True
        unsupported["modelClasses"].remove("financial_reconciliation")
        budget["remainingBudgetUnits"] = 999
        unknown = {"id": "x", "version": "1", "sha256": "f" * 64}
        cases = [("MODEL_CLASS_UNSUPPORTED", base | {"modelClass": "other"}, CATALOGUE), ("MODEL_CLASS_UNSUPPORTED", base, unsupported), ("SNAPSHOT_REVOKED", base, revoked), ("BUDGET_UNAVAILABLE", base, budget),
                 ("REQUEST_INVALID", base | {"extra": 1}, CATALOGUE), ("REQUEST_INVALID", base | {"unit": ""}, CATALOGUE), ("PIN_MISSING", base | {"model": {"id": "m"}}, CATALOGUE), ("PIN_MISSING", base | {"snapshots": []}, CATALOGUE),
                 ("PIN_UNKNOWN", base | {"model": unknown}, CATALOGUE), ("PIN_UNKNOWN", base | {"protocol": unknown}, CATALOGUE), ("PIN_UNKNOWN", base | {"environmentSha256": "f" * 64}, CATALOGUE),
                 ("PIN_UNKNOWN", base | {"snapshots": [{"id": "s", "sha256": "f" * 64}]}, CATALOGUE), ("PURPOSE_NOT_PERMITTED", base | {"purpose": "marketing"}, CATALOGUE), ("BUDGET_EXCEEDED", base | {"plannedUnits": 1001}, CATALOGUE),
                 ("PROTOCOL_OF_ANOTHER_CLASS", base | {"protocol": request("strategy_backtesting", 1)["protocol"]}, CATALOGUE), ("REFERENCE_NOT_INDEPENDENT", base | {"baseline": {"id": "self", "sha256": PIN["model"]}}, CATALOGUE),
                 ("EXECUTION_DISABLED", base | {"executionMode": "live"}, CATALOGUE), ("SEED_REQUIRED", request("generative_diagnostics", 1, seeds=[]), CATALOGUE), ("SEED_REQUIRED", request("generative_diagnostics", 1, seeds=[1, 1]), CATALOGUE),
                 ("BUDGET_EXCEEDED", request("generative_diagnostics", 501, seeds=[1, 2]), CATALOGUE), ("TARGET_VINTAGE", request("predictive_evaluation", 1, targetVintage=None), CATALOGUE), ("TARGET_VINTAGE", base | {"targetVintage": "x"}, CATALOGUE),
                 ("LABELS_MISSING", request("predictive_evaluation", 1, snapshots=[{"id": "s", "sha256": PIN["unlabelled"]}]), CATALOGUE)]
        for code, asked, catalogue in cases:
            attempts = []
            with self.subTest(code=code), self.assertRaises(Refused) as caught:
                dispatch(asked, lambda: catalogue, attempts, "a1", compute)
            self.assertEqual((caught.exception.code, attempts), (code, []))

    def test_a_retry_resumes_one_study_and_keeps_each_attempt(self):
        asked, attempts, calls = request("financial_reconciliation", 1), [], []
        good = {"tolerance": "0", "rows": [{"id": "a", "unit": "USD", "computed": "1.10", "reference": "1.1"}]}

        def crash():
            calls.append("crash")
            raise TimeoutError
        first = dispatch(asked, lambda: CATALOGUE, attempts, "a1", crash)
        with self.assertRaises(Refused):
            dispatch(asked, lambda: CATALOGUE, attempts, "a1", lambda: good)
        second = dispatch(asked, lambda: CATALOGUE, attempts, "a2", lambda: calls.append("ran") or good)
        third = dispatch(asked, lambda: CATALOGUE, attempts, "a3", crash)
        self.assertIs(third, second)
        self.assertEqual([(row["attemptId"], row["number"], row["outcome"], row["reason"]) for row in attempts], [("a1", 1, "failed", "TimeoutError"), ("a2", 2, "completed", None)])
        self.assertEqual((first["studyId"], calls), (second["studyId"], ["crash", "ran"]))

    def test_an_input_revoked_while_running_withholds_the_result(self):
        catalogue, attempts = deepcopy(CATALOGUE), []

        def compute():
            catalogue["snapshots"][PIN["observed"]]["revoked"] = True
            return {"tolerance": "0", "rows": [{"id": "a", "unit": "USD", "computed": "1", "reference": "1"}]}
        attempt = dispatch(request("financial_reconciliation", 1), lambda: catalogue, attempts, "a1", compute)
        self.assertEqual((attempt["outcome"], attempt["reason"], attempt["result"]), ("withheld", "SNAPSHOT_REVOKED", None))


class Reconciliation(Study):
    ROWS = [{"id": "a", "unit": "USD", "computed": "0.3", "reference": "0.30"}, {"id": "b", "unit": "USD", "computed": "100", "reference": "100.01"}]

    def test_exact_tolerance_and_units(self):
        asked = request("financial_reconciliation", 2)
        result = self.completed(asked, {"tolerance": "0.01", "rows": self.ROWS})
        self.assertEqual((result["status"], result["measures"]["largestDifference"], result["promotesModel"], result["scoredAgainstOutcomes"]), ("passed", "1/100", False, False))
        result = self.completed(asked, {"tolerance": "0.009", "rows": self.ROWS})
        self.assertEqual((result["status"], result["measures"]["outsideTolerance"]), ("failed", ["b"]))
        self.assertEqual(self.once(asked, {"tolerance": "1", "rows": [self.ROWS[0], self.ROWS[1] | {"unit": "EUR"}]})["reason"], "UNIT_MISMATCH")
        self.assertEqual(self.once(asked, {"tolerance": "1", "rows": [self.ROWS[0]] * 2})["reason"], "POPULATION_INVALID")

    def test_missing_units_cannot_pass(self):
        result = self.completed(request("financial_reconciliation", 3), {"tolerance": "0.01", "rows": self.ROWS})
        self.assertEqual((result["status"], result["counts"]), ("incomplete", {"planned": 3, "distinct": 2, "observed": 2, "excluded": 0, "missing": 1}))


class Generated(Study):
    def case(self, scale=1.0, violations=0, seeds=(1, 2, 3)):
        paths = {s: [{"id": f"p{i}", "value": random.Random(s * 10_000 + i).gauss(0, scale), "violations": violations if i == 0 else 0} for i in range(300)] for s in seeds}
        return {"seeds": paths, "reference": [random.Random(-i - 1).gauss(0, 1) for i in range(2000)], "tail": {"level": .05, "tolerance": .05}, "distanceLimit": .15}

    def test_distribution_tail_and_constraints_across_registered_seeds(self):
        asked = request("generative_diagnostics", 300, seeds=[1, 2, 3])
        result = self.completed(asked, self.case())
        self.assertEqual((result["status"], result["scoredAgainstOutcomes"], len(result["measures"]["bySeed"])), ("passed", False, 3))
        self.assertEqual(self.completed(asked, self.case(violations=1))["status"], "failed")
        self.assertEqual(self.completed(asked, self.case(scale=3.0))["status"], "failed")
        missing = self.completed(asked, self.case(seeds=(1, 2)))
        self.assertEqual((missing["status"], missing["counts"]["observed"]), ("incomplete", 0))
        self.assertEqual(self.once(asked, self.case(seeds=(1, 2, 4)))["reason"], "SEED_NOT_REGISTERED")


class Forecasts(Study):
    def test_scores_only_test_windows_against_the_baseline(self):
        result = self.completed(request("predictive_evaluation", 30), forecast_case())
        self.assertEqual((result["status"], result["scoredAgainstOutcomes"], result["counts"]["observed"]), ("passed", True, 30))
        self.assertLess(result["uncertainty"]["interval"]["upper"], 0)
        self.assertGreater(result["measures"]["purged"], 0)

    def test_another_target_is_another_study_and_keeps_the_first(self):
        attempts, first, revised = [], request("predictive_evaluation", 30), request("predictive_evaluation", 30, targetVintage="revised")
        one = dispatch(first, lambda: CATALOGUE, attempts, "a1", forecast_case)
        kept = deepcopy(one)
        # The same forecasts, scored against a target revised up by 2, now lose to the constant baseline of 2.
        two = dispatch(revised, lambda: CATALOGUE, attempts, "a2", lambda: forecast_case("revised", shift=2.0))
        self.assertEqual([one["result"]["status"], two["result"]["status"]], ["passed", "failed"])
        self.assertNotEqual(one["studyId"], two["studyId"])
        self.assertEqual((attempts[0], [row["number"] for row in attempts]), (kept, [1, 1]))
        self.assertEqual(self.once(first, forecast_case("revised"))["reason"], "TARGET_VINTAGE")

    def test_leakage_gaps_and_strays(self):
        asked = request("predictive_evaluation", 30)
        late = forecast_case()
        late["samples"][20]["feature_available_at"] = day(30)
        self.assertEqual(self.once(asked, late)["reason"], "LEAKAGE_OR_FOLD_ERROR")
        early = forecast_case()
        early["forecasts"]["d1"] = early["forecasts"]["d12"]
        self.assertEqual(self.once(asked, early)["reason"], "POPULATION_INVALID")
        gap = forecast_case()
        gap["forecasts"]["d12"]["forecast"] = None
        result = self.completed(asked, gap)
        self.assertEqual((result["status"], result["exclusions"]), ("incomplete", [{"id": "d12", "reason": "no_forecast"}]))
        thin = forecast_case()
        thin["folds"]["minTrain"] = 12
        result = self.completed(asked, thin)
        self.assertEqual((result["status"], result["counts"]["excluded"], result["exclusions"][0]["reason"]), ("incomplete", 5, "insufficient_training"))
        absent = forecast_case()
        del absent["forecasts"]["d12"]
        self.assertEqual(self.completed(asked, absent)["counts"]["missing"], 1)


class Strategy(Study):
    def test_net_result_matches_a_hand_count(self):
        result = self.completed(request("strategy_backtesting", 5), strategy_case())
        # Signal at bar 0 fills at bar 1 (102) and leaves at bar 3 (104): 20 gross, 0.15% of 1,020 + 1,040 in costs.
        first = result["measures"]["trades"][0]
        self.assertEqual((F(first["grossAtSignal"]), F(first["net"])), (20, 20 - F(2060 * 15, 10000)))
        net = sum(F(20) - F((102 + 3 * i + 104 + 3 * i) * 10 * 15, 10000) for i in range(5))
        self.assertEqual((F(result["measures"]["net"]), F(result["measures"]["closingCash"])), (net, 1500 + net))
        self.assertEqual((result["status"], result["measures"]["execution"], result["counts"]["observed"]), ("passed", "simulated", 5))

    def test_ineligible_trades_keep_their_reason_and_cost_nothing(self):
        def reasons(planned=5, **change):
            return {row["id"]: row["reason"] for row in self.completed(request("strategy_backtesting", planned), strategy_case(**change))["exclusions"]}
        self.assertEqual(reasons(universe={"A": ["2024-01-01", "2024-03-10"]}), {"t3": "not_in_universe_at_entry", "t4": "not_in_universe_at_entry"})
        self.assertEqual(reasons(universe={}), {f"t{i}": "not_in_universe_at_entry" for i in range(5)})
        self.assertEqual(set(reasons(maxParticipation="0.009").values()), {"over_capacity"})
        self.assertEqual(reasons(openingCash="1019"), {f"t{i}": "not_funded" for i in range(5)})
        trades = strategy_case()["trades"]
        self.assertEqual(reasons(trades=trades[:4] + [trades[4] | {"entrySignal": 17, "exitSignal": 19}]), {"t4": "no_eligible_price"})
        # A second trade while the first holds the cash is not funded, and cash is not reused on the closing date.
        self.assertEqual(reasons(2, trades=[trades[0], trades[1] | {"entrySignal": 2, "exitSignal": 4}]), {"t1": "not_funded"})
        self.assertEqual(reasons(2, trades=[trades[0], trades[1] | {"entrySignal": 3, "exitSignal": 5}]), {})

    def test_no_same_bar_fill_and_a_baseline_for_every_trade(self):
        asked = request("strategy_backtesting", 5)
        self.assertEqual(self.once(asked, strategy_case(costs=COSTS | {"latencyBars": 0}))["reason"], "SAME_BAR_FILL")
        self.assertEqual(self.once(asked, strategy_case(baselineNet={}))["reason"], "BASELINE_MISSING")
        self.assertEqual(self.completed(asked, strategy_case(baselineNet={f"t{i}": "50" for i in range(5)}))["status"], "failed")
        self.assertEqual(self.completed(request("strategy_backtesting", 1), strategy_case(trades=strategy_case()["trades"][:1]))["status"], "inconclusive")


if __name__ == "__main__":
    unittest.main()
