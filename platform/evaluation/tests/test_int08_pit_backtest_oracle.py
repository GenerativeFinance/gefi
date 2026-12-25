"""GEFI-INT-08.06 (#1644): independent point-in-time backtest verification.

Producers under test (unchanged): ``ranking_walk_forward.momentum_walk_forward`` /
``multifactor_walk_forward``, ``momentum_screener``, ``multifactor_ranking`` and
``momentum_point_in_time.prepare``. The oracle is ``int08_pit_backtest_oracle``.

Scope split with neighbouring work: momentum window and universe boundaries are
pinned by #1498; split/tie/cost reference cases by #1397; single leakage cases by
``test_leakage_conformance``. This file adds (a) exact-arithmetic agreement of
the walk-forward evaluator over seeded fixtures, with scores recomputed
independently from the raw input (``momentum_reference`` here and the exact
GF-M67 reference), (b) the future-mutation
invariance property over many mutation kinds and seeds, at screen level and at
walk-forward level, (c) vintage/as-of selection boundaries, (d) costs, split
effective dates, date forms, and (e) negative controls.

Mathematical correctness only. Fixtures are synthetic; nothing here measures
empirical model performance.

Tolerances: counts, bucket sizes, turnover, dates and flags are compared
exactly. Bucket means, spreads, net spreads, active sector shares and rank IC
are compared to the exact ``Fraction`` value with absolute tolerance 1e-12
(the producer sums floats). Price momentum is compared exactly (the producer
publishes numerator/denominator). Invariance is byte equality of canonical JSON
after removing only the input echo and input digests, each at its exact path.

Lines marked "observation" pin current behaviour; they are not requirements.
"""
from datetime import timedelta
from decimal import Decimal
from fractions import Fraction as F
from pathlib import Path
import random
import sys
import unittest

HERE = Path(__file__).resolve().parents[1]
for path in (HERE, HERE.parent / "services/quant-engine"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import gfm67_ranking_reference as mf_reference  # noqa: E402
import int08_pit_backtest_oracle as o  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.momentum_point_in_time import prepare  # noqa: E402
from gefi_quant.momentum_screener import momentum_screener  # noqa: E402
from gefi_quant.multifactor_ranking import multifactor_ranking  # noqa: E402
from gefi_quant.ranking_walk_forward import momentum_walk_forward, multifactor_walk_forward  # noqa: E402

SEEDS = (11, 23, 37, 41)
MOMENTUM_AS_OF = ("2026-12-15", "2027-02-26", "2027-05-03")
MULTIFACTOR_AS_OF = ("2027-01-10", "2027-03-01", "2027-06-01")
WF_AS_OF = ("2026-12-15", "2027-01-29", "2027-03-15", "2027-04-30", "2027-06-14")
TOL = F(1, 10**12)
KEYS = {"priceOnly": "pricePercentile", "surpriseOnly": "surprisePercentile", "combined": "combinedPercentile"}

# Observed classification of every future-row mutation kind (rows dated strictly after the decision date).
#   identical       - every output byte except the input echo/digest is unchanged
#   refused:<code>  - the run fails: a LIVENESS leak (a bad future row blocks a past decision)
#   changed:<path>  - a VALUE leak: a future row changes a published output field
MOMENTUM_EXPECTED = {
    "price_value": "identical", "price_add": "identical", "price_delete_all": "identical",
    "price_duplicate": "identical",                       # observation: duplicate check runs after the as-of filter
    "price_corrupt": "refused:PRICE_DOMAIN",              # liveness leak: non-positive future close refuses
    "split_add": "identical", "split_delete": "identical",
    "split_corrupt": "refused:SPLIT_DOMAIN",              # liveness leak: zero future split ratio refuses
    "earnings_value": "identical", "earnings_add": "identical",
    "earnings_bad_eps": "identical",                      # observation: actualEps parsed only for the selected announcement
    "expectation_value": "identical", "expectation_add_unrelated": "identical",
    # value leak (diagnostic count only): snapshots dated after asOf for an announced fiscal period are counted
    "expectation_add_current_period": "changed:coverage.postAnnouncementSnapshotsExcluded",
    "expectation_corrupt": "refused:DISPERSION_DOMAIN",   # liveness leak: negative future dispersion refuses
    "market_value": "identical", "market_delete": "identical",
    "market_bad_close": "identical",                      # observation: future index closes are not parsed (asymmetric with prices)
    "listed_after": "changed:excluded",                   # value leak: a security first listed after asOf appears in `excluded`
    "delist_after": "identical",
}
MULTIFACTOR_EXPECTED = {
    "obs_value": "identical",
    "obs_add": "changed:coverage.lookAheadObservationsExcluded",        # value leak (diagnostic count)
    "obs_delete_all": "changed:coverage.lookAheadObservationsExcluded",  # value leak (diagnostic count)
    "obs_duplicate_stamp": "changed:coverage.lookAheadObservationsExcluded",
    "obs_bad_value": "refused:INVALID_DECIMAL",                         # liveness leak
    "obs_published_before_period": "refused:PUBLISHED_BEFORE_PERIOD_END",  # liveness leak
    "obs_unknown_factor": "refused:UNKNOWN_FACTOR",                     # liveness leak
    "universe_eligible_after": "changed:excluded",                      # value leak: future constituent revealed
    "universe_eligible_to_after": "identical",
}
# Walk-forward outcomes per mutation kind: some seed/cutoff pairs reach a later period that
# refuses, others do not, so a kind can have both.
# Kinds that never refuse are listed by omission.
MOMENTUM_WF_OUTCOMES = {**{kind: {"ok"} for kind in MOMENTUM_EXPECTED},
                        "price_add": {"refused:DUPLICATE_PRICE"}, "price_duplicate": {"ok", "refused:DUPLICATE_PRICE"},
                        "price_delete_all": {"refused:INSUFFICIENT_OUTCOMES"}, "price_corrupt": {"refused:PRICE_DOMAIN"},
                        "split_corrupt": {"refused:SPLIT_DOMAIN"}, "earnings_bad_eps": {"ok", "refused:INVALID_DECIMAL"},
                        "expectation_corrupt": {"refused:DISPERSION_DOMAIN"}, "market_bad_close": {"refused:INVALID_DECIMAL"}}
MULTIFACTOR_WF_OUTCOMES = {**{kind: {"ok"} for kind in MULTIFACTOR_EXPECTED},
                           "obs_duplicate_stamp": {"ok", "refused:AMBIGUOUS_OBSERVATION"},
                           "obs_bad_value": {"refused:INVALID_DECIMAL"}, "obs_unknown_factor": {"refused:UNKNOWN_FACTOR"},
                           "obs_published_before_period": {"refused:PUBLISHED_BEFORE_PERIOD_END"}}
# Sensitivity: kinds whose mutated rows did reach, and change, a later period's row.
MOMENTUM_WF_LATER = {"split_add", "split_delete", "earnings_value", "earnings_add", "market_value", "market_delete", "delist_after"}
MULTIFACTOR_WF_LATER = {"obs_value", "obs_delete_all", "universe_eligible_to_after"}
# The decision core must never change, whatever the classification above says.
MOMENTUM_CORE = ("securities", "rankings", "topBucket", "crashRegime", "window", "evaluation")
MULTIFACTOR_CORE = ("ranking", "rankedOrder", "tieGroups", "normalisation", "meanFactorContribution", "sectorMeanScore")


# Producer-specific walk-forward row fields, checked by the tests that use them.
MOMENTUM_EXTRA, MULTIFACTOR_EXTRA = ("crashRegimeFlag",), ("ranked",)


def oracle_series(request, scores_of):
    """Independently computed scores per period, paired with that period's outcomes."""
    return [{"id": p["id"], "asOf": p["config"]["asOfDate"], "outcomeEnd": p["outcomeEndDate"],
             "scored": scores_of(p["config"]), "outcomes": p["forwardReturns"]} for p in request["periods"]]


def momentum_scores(name):
    return lambda config: o.momentum_reference(config)[name]


def multifactor_scores(config):
    """Exact GF-M67 reference scores (80-digit values of exact surds)."""
    ref, sector = mf_reference.reference(config), {u["id"]: u["sector"] for u in config["universe"]}
    return {s: (row["value"], sector[s]) for s, row in ref["rows"].items()}


def outcome_of(run, request):
    """("ok", output) or ("refused:<code>", None)."""
    try:
        return "ok", run(request)
    except NumericalError as error:
        return f"refused:{error.code}", None


def wf_momentum(seed, cost="0.0015", horizon=50, as_ofs=WF_AS_OF):
    return o.walk_forward_fixture(o.momentum_fixture(seed), list(as_ofs), horizon, seed, cost)


def wf_multifactor(seed, cost="0.0015", horizon=50):
    return o.walk_forward_fixture(o.multifactor_fixture(seed), list(MULTIFACTOR_AS_OF), horizon, seed, cost)


def row_bytes(row, drop=("producerConfigurationSha256",)):
    return o.decision_bytes(row, drop)


# =========================================================================== splits
class SplitAgreement(unittest.TestCase):
    def test_producer_splits_match_independent_schedule(self):
        """Decision dates, outcome-end dates and the overlap flag agree exactly with the
        oracle schedule for several step/horizon combinations; producer has no purge or
        embargo, so overlapping labels are flagged, never removed."""
        master = o.momentum_fixture(11)
        for step, gap, horizon in ((30, 1, 20), (30, 1, 30), (30, 1, 31), (21, 3, 45), (45, 1, 10)):
            sched = o.walk_forward_schedule("2026-12-15", 4, step, gap, horizon)
            req = o.walk_forward_fixture(master, [s["asOf"] for s in sched], horizon, 5)
            for p, s in zip(req["periods"], sched):
                p["outcomeStartDate"], p["outcomeEndDate"] = s["outcomeStart"], s["outcomeEnd"]
            self.assertIsNone(o.schedule_violation(sched))
            diag = o.split_diagnostics(sched)
            out = momentum_walk_forward(req)
            for name in KEYS:
                rows = out["rankings"][name]["periods"]
                self.assertEqual([r["asOfDate"] for r in rows], [d["asOf"] for d in diag])
                self.assertEqual([r["outcomeEndDate"] for r in rows], [d["outcomeEnd"] for d in diag])
                self.assertEqual([r["outcomeOverlapsNextRebalance"] for r in rows], [d["endsAfterNextDecision"] for d in diag],
                                 (step, gap, horizon))
            # boundary: a label ending exactly on the next decision date is not flagged (end > next asOf is strict)
            if horizon + gap - 1 == step:
                self.assertEqual(diag[0]["gapToNextDecisionDays"], 0)
                self.assertFalse(out["rankings"]["combined"]["periods"][0]["outcomeOverlapsNextRebalance"])

    def test_overlap_flag_is_decision_overlap_not_label_intersection(self):
        """Observation: the flag means 'label still accruing at the next decision'. With a
        3-day gap, a label can end after the next decision and still not share a day with
        the next label; the producer flags it anyway (conservative)."""
        sched = o.walk_forward_schedule("2026-12-15", 3, 21, 3, 20)
        diag = o.split_diagnostics(sched)
        self.assertTrue(diag[0]["endsAfterNextDecision"])
        self.assertFalse(diag[0]["intersectsNextOutcome"])
        req = o.walk_forward_fixture(o.momentum_fixture(11), [s["asOf"] for s in sched], 20, 5)
        for p, s in zip(req["periods"], sched):
            p["outcomeStartDate"], p["outcomeEndDate"] = s["outcomeStart"], s["outcomeEnd"]
        self.assertTrue(momentum_walk_forward(req)["rankings"]["combined"]["periods"][0]["outcomeOverlapsNextRebalance"])

    def test_schedule_violations_match_producer_refusals(self):
        base = o.walk_forward_schedule("2026-12-15", 3, 30, 1, 20)
        broken = []
        s = o.clone(base); s[1]["asOf"] = s[0]["asOf"]; broken.append(s)                        # equal decision dates
        s = o.clone(base); s[1]["asOf"] = "2026-12-01"; broken.append(s)                         # decreasing
        s = o.clone(base); s[2]["outcomeStart"] = s[2]["asOf"]; broken.append(s)                 # label starts on decision day
        s = o.clone(base); s[0]["outcomeEnd"] = "2026-12-15"; broken.append(s)                   # end before start
        master = o.momentum_fixture(11)
        for sched in broken:
            req = o.walk_forward_fixture(master, [x["asOf"] for x in sched], 20, 5)
            for p, x in zip(req["periods"], sched):
                p["outcomeStartDate"], p["outcomeEndDate"] = x["outcomeStart"], x["outcomeEnd"]
            want = o.schedule_violation(sched)
            self.assertIsNotNone(want)
            with self.assertRaises(NumericalError) as ctx:
                momentum_walk_forward(req)
            self.assertEqual(ctx.exception.code, want)


# =========================================================================== exact evaluator agreement
class EvaluatorAgreement(unittest.TestCase):
    def test_momentum_walk_forward_matches_exact_oracle(self):
        for seed in SEEDS:
            req = wf_momentum(seed)
            out = momentum_walk_forward(req)
            self.assertEqual(set(out["rankings"]), set(KEYS))
            flags = [o.momentum_reference(p["config"])["crashRegimeFlag"] for p in req["periods"]]
            for name in KEYS:
                rows = o.evaluate_series(oracle_series(req, momentum_scores(name)), req["buckets"], req["roundTripCost"])
                self.assertEqual(len(rows), len(WF_AS_OF))
                got = out["rankings"][name]["periods"]
                self.assertEqual(o.compare_series(got, rows, MOMENTUM_EXTRA, TOL), [], (seed, name))
                self.assertEqual([g["crashRegimeFlag"] for g in got], flags, (seed, name))

    def test_multifactor_walk_forward_matches_exact_oracle(self):
        for seed in SEEDS:
            req = wf_multifactor(seed)
            got = multifactor_walk_forward(req)["periods"]
            rows = o.evaluate_series(oracle_series(req, multifactor_scores), req["buckets"], req["roundTripCost"])
            self.assertEqual(len(rows), len(MULTIFACTOR_AS_OF))
            self.assertEqual(o.compare_series(got, rows, MULTIFACTOR_EXTRA, TOL), [], seed)
            self.assertEqual([g["ranked"] for g in got], [w["scored"] for w in rows], seed)

    def test_momentum_scores_match_independent_reference(self):
        """Price, earnings-surprise and combined percentiles are recomputed from the raw
        input and compared as exact fractions, under both surprise conventions."""
        compared = 0
        for seed in SEEDS:
            master = o.momentum_fixture(seed)
            for a in MOMENTUM_AS_OF:
                for convention in ("standardised_by_dispersion", "percent_of_abs_consensus"):
                    c = dict(o.momentum_config(master, a), surpriseConvention=convention)
                    out, want = momentum_screener(o.clone(c)), o.momentum_reference(c)
                    for name, key in KEYS.items():
                        got = {r["id"]: (F(int(r[key]["exact"]["numerator"]), int(r[key]["exact"]["denominator"])), r["sector"])
                               for r in out["securities"] if r[key] is not None}
                        self.assertEqual(got, want[name], (seed, a, convention, name))
                        compared += len(got)
        self.assertGreater(compared, 400)  # up to 4 seeds x 3 dates x 2 conventions x 3 rankings x 7 names

    def test_reference_refuses_an_undocumented_tie(self):
        c = o.momentum_config(o.momentum_fixture(11), "2027-02-26")
        c["earnings"] = c["earnings"] + [dict(e, sourceId=e["sourceId"] + "-b") for e in c["earnings"]]
        with self.assertRaises(ValueError):
            o.momentum_reference(c)

    def test_disjoint_tops_and_full_turnover(self):
        """Hand-checkable: 6 names, k=3, scores reversed between periods: top and bottom swap,
        both turnovers are 1 in period 2, cost 0.01 deducts exactly 0.02 each period."""
        scored1 = {n: (s, "x" if n < "D" else "y") for n, s in zip("ABCDEF", (6, 5, 4, 3, 2, 1))}
        scored2 = {n: (7 - s, sec) for n, (s, sec) in scored1.items()}
        out = dict(zip("ABCDEF", ("0.06", "0.05", "0.04", "0.03", "0.02", "0.01")))
        rows = o.evaluate_series([{"id": "a", "asOf": "2027-01-01", "outcomeEnd": "2027-01-31", "scored": scored1, "outcomes": out},
                                  {"id": "b", "asOf": "2027-02-01", "outcomeEnd": "2027-02-28", "scored": scored2, "outcomes": out}], 3, "0.01")
        self.assertEqual(rows[0]["top"], {"A", "B"}); self.assertEqual(rows[1]["top"], {"E", "F"})
        self.assertEqual(rows[0]["topMinusBottom"], F(4, 100)); self.assertEqual(rows[1]["topMinusBottom"], F(-4, 100))
        self.assertEqual((rows[1]["topTurnover"], rows[1]["bottomTurnover"]), (1, 1))
        self.assertEqual([r["topMinusBottomNet"] for r in rows], [F(2, 100), F(-6, 100)])
        self.assertEqual(rows[0]["activeSectorShare"], {"x": F(1, 2), "y": F(-1, 2)})


# =========================================================================== costs
class Costs(unittest.TestCase):
    def test_zero_cost_net_equals_gross_exactly(self):
        for seed in SEEDS[:2]:
            out = momentum_walk_forward(wf_momentum(seed, cost="0"))
            for name in KEYS:
                for r in out["rankings"][name]["periods"]:
                    self.assertEqual(r["topMinusBottomNet"], r["topMinusBottom"])

    def test_linear_cost_deduction_is_exact(self):
        """net(c) - net(0) == -c * (topTurnover + bottomTurnover) (exact value, 1e-12 tolerance
        on the float difference); first period deducts 2c (full build)."""
        for seed in SEEDS[:2]:
            zero = momentum_walk_forward(wf_momentum(seed, cost="0"))
            for cost in ("0.0015", "0.25", "1"):
                paid = momentum_walk_forward(wf_momentum(seed, cost=cost))
                for name in KEYS:
                    for a, b in zip(zero["rankings"][name]["periods"], paid["rankings"][name]["periods"]):
                        want = -F(cost) * (F(b["topTurnover"]) + F(b["bottomTurnover"]))
                        self.assertLessEqual(abs(F(b["topMinusBottomNet"]) - F(a["topMinusBottomNet"]) - want), TOL)
                    first = paid["rankings"][name]["periods"][0]
                    self.assertLessEqual(abs(F(first["topMinusBottom"]) - F(first["topMinusBottomNet"]) - 2 * F(cost)), TOL)

    def test_negative_cost_is_refused_and_negative_zero_is_accepted(self):
        """observation: '-0.0001' refused with COST_DOMAIN; '-0' parses to zero and is accepted."""
        with self.assertRaises(NumericalError) as ctx:
            momentum_walk_forward(wf_momentum(11, cost="-0.0001"))
        self.assertEqual(ctx.exception.code, "COST_DOMAIN")
        a, b = momentum_walk_forward(wf_momentum(11, cost="-0")), momentum_walk_forward(wf_momentum(11, cost="0"))
        self.assertEqual(o.decision_bytes(a["rankings"]), o.decision_bytes(b["rankings"]))

    def test_cost_is_not_a_float_or_number(self):
        """observation: cost must be a decimal string; a JSON number is refused."""
        req = wf_momentum(11); req["roundTripCost"] = 0.001
        with self.assertRaises(NumericalError) as ctx:
            momentum_walk_forward(req)
        self.assertEqual(ctx.exception.code, "INVALID_DECIMAL")


# =========================================================================== future-mutation invariance
class FutureMutationInvariance(unittest.TestCase):
    def _screen(self, run, fixture, dates, mutations, expected, core, optional=()):
        """Every kind is applied for every seed and date. Each mutation must change the
        config, must leave everything known on the decision date alone, and must be
        classified as expected. Kinds in ``optional`` may have no future row to act on."""
        applied = {}
        for seed in SEEDS:
            for a in dates:
                c = dict(fixture(seed), asOfDate=a)
                known, base = o.visible_rows(c), o.strip(run(o.clone(c)))
                kinds = []
                for kind, mutated in mutations(c, random.Random(seed * 7 + len(a))):
                    kinds.append(kind)
                    self.assertNotEqual(mutated, c, (seed, a, kind))
                    self.assertEqual(o.visible_rows(mutated), known, (seed, a, kind))
                    sink = []
                    got = o.classify(run, c, mutated, base_view=base, sink=sink)
                    self.assertEqual(got, expected[kind], (seed, a, kind))
                    if not got.startswith("refused"):
                        for k in core:
                            self.assertEqual(o.decision_bytes(sink[0][k]), o.decision_bytes(base[k]), (seed, a, kind, k))
                self.assertEqual(len(kinds), len(set(kinds)))
                self.assertLessEqual(set(expected) - set(kinds), set(optional), (seed, a))
                for kind in kinds:
                    applied[kind] = applied.get(kind, 0) + 1
        return applied

    def test_momentum_screen_future_rows(self):
        """Core property at screen level: 4 seeds x 3 decision dates x 20 mutation kinds."""
        applied = self._screen(momentum_screener, o.momentum_fixture, MOMENTUM_AS_OF, o.momentum_future_mutations,
                               MOMENTUM_EXPECTED, MOMENTUM_CORE, optional=("split_delete",))
        # split_delete needs a split after the decision date; half of the 12 cases have one
        self.assertEqual(applied, {kind: 6 if kind == "split_delete" else 12 for kind in MOMENTUM_EXPECTED})

    def test_multifactor_screen_future_rows(self):
        applied = self._screen(multifactor_ranking, o.multifactor_fixture, MULTIFACTOR_AS_OF, o.multifactor_future_mutations,
                               MULTIFACTOR_EXPECTED, MULTIFACTOR_CORE)
        self.assertEqual(applied, {kind: 12 for kind in MULTIFACTOR_EXPECTED})

    def test_past_mutation_controls_are_used(self):
        """Sensitivity: the invariance above is not vacuous. Changing the close the
        oracle identifies as the window-end price (dated <= asOf) changes the ranking
        input; deleting a visible observation changes the multifactor output."""
        for seed in SEEDS:
            master = o.momentum_fixture(seed)
            for a in MOMENTUM_AS_OF:
                c = o.momentum_config(master, a)
                sid = c["securities"][0]["id"]
                own = [p for p in c["prices"] if p["securityId"] == sid]
                mom = o.split_adjusted_momentum(own, [s for s in c["corporateActions"] if s["securityId"] == sid], a, 63, 7, 4)
                mutated = o.clone(c)
                for p in mutated["prices"]:
                    if p["securityId"] == sid and p["date"] == o.iso(mom[2]):
                        p["close"] = str(Decimal(p["close"]) * 3)
                self.assertTrue(o.classify(momentum_screener, c, mutated).startswith("changed:"), (seed, a))
            mf = dict(o.multifactor_fixture(seed), asOfDate="2027-03-01")
            gone = o.clone(mf)
            gone["observations"] = [x for x in gone["observations"] if x["securityId"] != "M0" or x["publishedDate"] > "2027-03-01"]
            self.assertTrue(o.classify(multifactor_ranking, mf, gone).startswith("changed:"))

    def _wf_prefix(self, run, rows_of, fixture, request, dates, mutations, cases):
        """Mutate master rows dated after decision i in every period's config. Rows 0..i of
        a run that succeeds must be byte-identical (except the producer config digest).
        Returns ({kind: set of outcomes}, kinds that changed some later row)."""
        outcomes, later = {}, set()
        for seed, i in cases:
            clean = request(seed)
            base = rows_of(run(o.clone(clean)))
            c = dict(fixture(seed), asOfDate=dates[i])
            for kind, mutated in mutations(c, random.Random(seed + i)):
                self.assertNotEqual(mutated, c, (seed, i, kind))
                self.assertEqual(o.visible_rows(mutated), o.visible_rows(c), (seed, i, kind))
                req = o.clone(clean)  # same outcomes as the unmutated run
                for p in req["periods"]:
                    p["config"] = dict(mutated, asOfDate=p["config"]["asOfDate"])
                status, out = outcome_of(run, req)
                outcomes.setdefault(kind, set()).add(status)
                if out is None:
                    continue
                got = rows_of(out)
                self.assertEqual({k: len(v) for k, v in got.items()}, {k: len(dates) for k in base}, (seed, i, kind))
                for name, rows in got.items():
                    for j, row in enumerate(rows):
                        same = row_bytes(row) == row_bytes(base[name][j])
                        if j <= i:
                            self.assertTrue(same, (seed, i, kind, name, j))
                        elif not same:
                            later.add(kind)
        return outcomes, later

    def test_walk_forward_rows_up_to_d_are_byte_identical(self):
        """Core property at walk-forward level. Refusals are liveness leaks: no surviving run
        ever changed rows 0..i, but a bad row dated after d_i fails the whole walk-forward,
        so rows 0..i are lost. Two causes, both observed:
         * the row is invalid even though it is future to every period that refuses
           (screen-level validation of future rows): price_corrupt, split_corrupt,
           expectation_corrupt;
         * the row becomes visible to a LATER period, which legitimately refuses (duplicate
           close, unparsable EPS or index close, no prices left at all), and the run is
           all-or-nothing."""
        outcomes, later = self._wf_prefix(
            momentum_walk_forward, lambda out: {k: v["periods"] for k, v in out["rankings"].items()}, o.momentum_fixture,
            wf_momentum, WF_AS_OF, o.momentum_future_mutations, zip(SEEDS, (0, 2, 1, 3)))
        self.assertEqual(outcomes, MOMENTUM_WF_OUTCOMES)
        self.assertEqual(later, MOMENTUM_WF_LATER)

    def test_multifactor_walk_forward_rows_up_to_d_are_byte_identical(self):
        outcomes, later = self._wf_prefix(
            multifactor_walk_forward, lambda out: {"all": out["periods"]}, o.multifactor_fixture,
            wf_multifactor, MULTIFACTOR_AS_OF, o.multifactor_future_mutations, [(s, i) for s in SEEDS for i in (0, 1)])
        self.assertEqual(outcomes, MULTIFACTOR_WF_OUTCOMES)
        self.assertEqual(later, MULTIFACTOR_WF_LATER)

    def test_later_period_mutations(self):
        for seed in SEEDS[:3]:
            req = wf_momentum(seed)
            base = momentum_walk_forward(req)
            n = len(req["periods"])
            # later forward returns (values, deletions) leave earlier rows identical
            for i in range(n - 1):
                for how in ("values", "delete_name"):
                    m = o.clone(req)
                    for p in m["periods"][i + 1:]:
                        if how == "values":  # reverse the cross-section of returns and shift one name
                            names = sorted(p["forwardReturns"])
                            p["forwardReturns"] = dict(zip(names, [p["forwardReturns"][k] for k in reversed(names)]))
                            p["forwardReturns"][names[0]] = "0.4321"
                        else:
                            p["forwardReturns"].pop(sorted(p["forwardReturns"])[0])
                    out = momentum_walk_forward(m)
                    for name in KEYS:
                        for j in range(i + 1):
                            self.assertEqual(row_bytes(out["rankings"][name]["periods"][j]), row_bytes(base["rankings"][name]["periods"][j]))
            # prefix run: periods[:k] reproduces rows[:k-1] exactly; the last prefix row differs at most in the overlap flag
            for k in range(2, n):
                m = o.clone(req); m["periods"] = m["periods"][:k]
                out = momentum_walk_forward(m)
                for name in KEYS:
                    rows, full = out["rankings"][name]["periods"], base["rankings"][name]["periods"]
                    for j in range(k - 1):
                        self.assertEqual(row_bytes(rows[j]), row_bytes(full[j]))
                    last = dict(rows[k - 1]); ref = dict(full[k - 1])
                    self.assertFalse(last.pop("outcomeOverlapsNextRebalance"))
                    ref.pop("outcomeOverlapsNextRebalance")
                    self.assertEqual(row_bytes(last), row_bytes(ref))

    def test_finding_next_decision_date_changes_earlier_row(self):
        """VALUE LEAK (metadata): moving period i+1's decision date, a fact about the
        future, flips period i's outcomeOverlapsNextRebalance flag."""
        req = wf_momentum(11, horizon=50)
        base = momentum_walk_forward(req)["rankings"]["combined"]["periods"][0]
        self.assertTrue(base["outcomeOverlapsNextRebalance"])  # 2026-12-15 + 50d > 2027-01-29
        m = o.clone(req); m["periods"][1]["config"]["asOfDate"] = "2027-02-10"
        m["periods"][1]["outcomeStartDate"] = "2027-02-11"; m["periods"][1]["outcomeEndDate"] = "2027-03-14"
        moved = momentum_walk_forward(m)["rankings"]["combined"]["periods"][0]
        self.assertEqual(o.changed_paths(o.strip(base, ("producerConfigurationSha256",)), o.strip(moved, ("producerConfigurationSha256",))),
                         ["outcomeOverlapsNextRebalance"])

    def test_finding_later_period_validation_fails_earlier_periods(self):
        """LIVENESS LEAK: errors confined to later periods refuse the whole run, and a
        single period cannot be evaluated alone (>= 2 periods required)."""
        req = wf_momentum(11)
        for breaker, code in ((lambda p: p["forwardReturns"].update({"S0": "x"}), "INVALID_DECIMAL"),
                              (lambda p: p.update(forwardReturns={"S0": "0.1", "S1": "0.2"}), "INSUFFICIENT_OUTCOMES"),
                              (lambda p: p["config"].update(topFraction="2"), "TOP_FRACTION")):
            m = o.clone(req); breaker(m["periods"][-1])
            with self.assertRaises(NumericalError) as ctx:
                momentum_walk_forward(m)
            self.assertEqual(ctx.exception.code, code)
        m = o.clone(req); m["periods"] = m["periods"][:1]
        with self.assertRaises(NumericalError) as ctx:
            momentum_walk_forward(m)
        self.assertEqual(ctx.exception.code, "PERIOD_LIMIT")

    def test_finding_outcome_availability_selects_evaluation_universe(self):
        """observation: the evaluated universe of period t is (ranked names) & (names with a
        forward return). Deleting a period-t outcome (a fact dated after t) changes period t's
        bucket membership and therefore period t+1's turnover. Outcome VALUES never change
        membership or turnover."""
        req = wf_momentum(11)
        base = momentum_walk_forward(req)["rankings"]["priceOnly"]["periods"]
        vals = o.clone(req)
        vals["periods"][0]["forwardReturns"] = {k: "0.0100" for k in vals["periods"][0]["forwardReturns"]}
        out = momentum_walk_forward(vals)["rankings"]["priceOnly"]["periods"]
        for key in ("topTurnover", "bottomTurnover", "topBucketActiveSectorShare", "evaluated", "bucketSizes"):
            self.assertEqual(out[0][key], base[0][key]); self.assertEqual(out[1][key], base[1][key])
        scored = [momentum_scores("priceOnly")(p["config"]) for p in req["periods"][:2]]
        frozen0 = o.evaluate_period_frozen(scored[0], req["periods"][0]["forwardReturns"], 3)
        frozen1 = o.evaluate_period_frozen(scored[1], req["periods"][1]["forwardReturns"], 3, (frozen0["top"], frozen0["bottom"]))
        # With every outcome present the two rules agree.
        self.assertEqual(base[0]["bucketSizes"], [len(g) for g in frozen0["groups"]])
        self.assertLess(abs(F(base[0]["topMinusBottom"]) - frozen0["topMinusBottom"]), TOL)
        self.assertEqual(base[1]["topTurnover"], float(frozen1["topTurnover"]))

        top_name = frozen0["groups"][0][0]
        drop = o.clone(req); drop["periods"][0]["forwardReturns"].pop(top_name)
        out = momentum_walk_forward(drop)["rankings"]["priceOnly"]["periods"]
        exact = o.evaluate_series(oracle_series(drop, momentum_scores("priceOnly")), 3, "0.0015")
        self.assertEqual(o.compare_series(out, exact, MOMENTUM_EXTRA, TOL), [])
        # Each effect of the missing return is asserted separately.
        self.assertEqual((base[0]["evaluated"], out[0]["evaluated"]), (7, 6))
        self.assertEqual(o.changed_paths(base[0], out[0]), [
            "bucketMeans.0", "bucketSizes.0", "evaluated", "maxAbsActiveSectorShare", "rankInformationCoefficient",
            "topBucketActiveSectorShare.energy", "topBucketActiveSectorShare.health", "topBucketActiveSectorShare.tech",
            "topMinusBottom", "topMinusBottomNet"])
        self.assertEqual((round(base[0]["topMinusBottom"], 5), round(out[0]["topMinusBottom"], 5)), (0.05162, 0.07605))
        self.assertEqual((base[1]["topTurnover"], out[1]["topTurnover"]), (1 / 3, 2 / 3))
        self.assertEqual(o.changed_paths(base[1], out[1]), ["topMinusBottomNet", "topTurnover"])
        # SELECTION BIAS: membership fixed at the decision date keeps the missing name in its
        # bucket, reports it as missing, and leaves period 1's turnover alone.
        kept = o.evaluate_period_frozen(scored[0], drop["periods"][0]["forwardReturns"], 3)
        self.assertEqual(kept["groups"], frozen0["groups"])
        self.assertEqual(kept["missing"], [[top_name], [], []])
        self.assertNotEqual(exact[0]["top"], kept["top"])


# =========================================================================== vintages / as-of
def _rec(rid, published, payload, available=None):
    return {"recordId": rid, "publishedAt": published, "availableAt": available or published, "payload": payload}


ENGINE = {"lookbackDays": 63, "skipDays": 7, "priceToleranceDays": 4, "announcementLagDays": 1, "maxAnnouncementAgeDays": 120,
          "surpriseConvention": "standardised_by_dispersion", "topFraction": "0.5", "marketBearThreshold": "-0.05"}


def _collections(prices=(), actions=()):
    c = {k: [] for k in ("securities", "prices", "marketPrices", "corporateActions", "earnings", "expectations", "delistings")}
    c["securities"] = [_rec("sec-A", "2020-01-01T00:00:00Z", {"id": "A", "sector": "x", "listedFrom": "2020-01-01", "delistDate": None})]
    c["prices"], c["corporateActions"] = list(prices), list(actions)
    return c


class VintageSelection(unittest.TestCase):
    CUT = "2027-03-01T16:00:00Z"

    def test_revision_after_cutoff_unused_and_at_cutoff_used(self):
        orig = _rec("px-A-0201-v1", "2027-02-01T21:00:00Z", {"securityId": "A", "date": "2027-02-01", "close": "100"})
        late = _rec("px-A-0201-v2", "2027-03-01T16:00:01Z", {"securityId": "A", "date": "2027-02-01", "close": "90"})
        on = _rec("px-A-0201-v3", "2027-03-01T16:00:00Z", {"securityId": "A", "date": "2027-02-01", "close": "95"})
        config, audit = prepare(_collections([orig, late]), self.CUT, ENGINE)
        self.assertEqual(config["prices"], [orig["payload"]])
        self.assertIn({"recordId": "px-A-0201-v2", "reason": "unavailable_at_cutoff"}, audit["excluded"])
        config, audit = prepare(_collections([orig, late, on]), self.CUT, ENGINE)
        self.assertEqual(config["prices"], [on["payload"]])  # inclusive at the cutoff instant
        self.assertIn({"recordId": "px-A-0201-v1", "reason": "superseded_available_revision"}, audit["excluded"])

    def test_available_after_cutoff_is_unused_even_if_published_before(self):
        rec = _rec("px-A", "2027-02-01T21:00:00Z", {"securityId": "A", "date": "2027-02-01", "close": "100"}, "2027-03-01T16:00:01Z")
        config, audit = prepare(_collections([rec]), self.CUT, ENGINE)
        self.assertEqual(config["prices"], [])

    def test_random_vintages_match_oracle_selector(self):
        cut = o.parse_instant(self.CUT)
        for seed in range(12):
            rng = random.Random(seed)
            recs = []
            for j in range(40):
                d = f"2027-02-{rng.randint(1, 27):02d}"
                pub = o.parse_instant(f"{d}T20:00:00Z") + timedelta(hours=rng.randint(0, 24 * 40))
                avail = pub + timedelta(seconds=rng.choice((0, 0, 1, 3600)))
                if rng.random() < 0.2:
                    pub = avail = cut  # exact-boundary records
                recs.append(_rec(f"r{j:02d}", pub.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                 {"securityId": rng.choice("AB"), "date": d, "close": str(rng.randint(1, 99))},
                                 avail.strftime("%Y-%m-%dT%H:%M:%SZ")))
            want = o.select_as_of(recs, self.CUT, lambda p: (p["securityId"], p["date"]))
            _, audit = prepare(_collections(recs), self.CUT, ENGINE)
            got = set(audit["includedRecordIds"]) - {"sec-A"}
            self.assertEqual(got, {r["recordId"] for r in want.values()}, seed)

    def test_corporate_action_announced_after_cutoff_is_unused(self):
        act = {"securityId": "A", "exDate": "2027-02-15", "splitRatio": "2", "sourceId": "split-A"}
        config, _ = prepare(_collections(actions=[_rec("split-A", "2027-03-01T16:00:01Z", act)]), self.CUT, ENGINE)
        self.assertEqual(config["corporateActions"], [])
        config, _ = prepare(_collections(actions=[_rec("split-A", self.CUT, act)]), self.CUT, ENGINE)
        self.assertEqual(config["corporateActions"], [act])

    def test_multifactor_publication_boundary_and_oracle_vintage(self):
        """publishedDate == asOf is used; asOf + 1 is not (day-level, inclusive). Selected
        source per (security, factor) matches the oracle for every seed and decision date."""
        for seed in SEEDS:
            master = o.multifactor_fixture(seed)
            for a in MULTIFACTOR_AS_OF:
                c = dict(o.clone(master), asOfDate=a)
                want, ambiguous = o.latest_observation(c["observations"], a, 200)
                self.assertFalse(ambiguous)
                got = {(r["id"], f): s for r in multifactor_ranking(c)["ranking"] for f, s in r["sources"].items()}
                self.assertEqual(got, {k: v["sourceId"] for k, v in want.items()}, (seed, a))
        c = dict(o.multifactor_fixture(11), asOfDate="2027-03-01")
        for published, used in (("2027-03-01", True), ("2027-03-02", False)):
            m = o.clone(c)
            m["observations"].append({"securityId": "M0", "factor": "value", "value": "4.99", "periodEnd": "2027-02-28",
                                      "publishedDate": published, "sourceId": "restated-M0"})
            row = next(r for r in multifactor_ranking(m)["ranking"] if r["id"] == "M0")
            self.assertEqual(row["sources"]["value"] == "restated-M0", used, published)


# =========================================================================== corporate actions
class CorporateActions(unittest.TestCase):
    def test_split_adjusted_momentum_matches_oracle_exactly(self):
        for seed in SEEDS:
            master = o.momentum_fixture(seed)
            for a in MOMENTUM_AS_OF + ("2027-07-30",):
                out = momentum_screener(o.momentum_config(master, a))
                for row in out["securities"]:
                    sid = row["id"]
                    want = o.split_adjusted_momentum([p for p in master["prices"] if p["securityId"] == sid],
                                                     [s for s in master["corporateActions"] if s["securityId"] == sid], a, 63, 7, 4)
                    got = row["priceMomentum"]
                    self.assertEqual(F(int(got["exact"]["numerator"]), int(got["exact"]["denominator"])), want[0], (seed, a, sid))

    def _two_price(self, ex, as_of="2027-03-01", skip=0):
        c = {"asOfDate": as_of, **{k: v for k, v in o.momentum_fixture(1).items() if k not in ("prices", "corporateActions", "securities")}}
        c.update(skipDays=skip, lookbackDays=28, earnings=[], expectations=[], market=None,
                 securities=[{"id": s, "sector": "x", "listedFrom": "2020-01-01", "delistDate": None} for s in "AB"],
                 prices=[{"securityId": s, "date": d, "close": v} for s in "AB" for d, v in (("2027-02-01", "100"), ("2027-03-01", "60"))],
                 corporateActions=[{"securityId": "A", "exDate": ex, "splitRatio": "2", "sourceId": "split-A"}])
        return {r["id"]: F(int(r["priceMomentum"]["exact"]["numerator"]), int(r["priceMomentum"]["exact"]["denominator"]))
                for r in momentum_screener(c)["securities"]}

    def test_split_applies_only_from_its_effective_date(self):
        """A 2:1 split: closes dated before exDate are halved. exDate == asOf (end-boundary
        close is post-split): A = 60/50 - 1 = 1/5. exDate == window start: both closes are
        on/after exDate, no adjustment: -2/5. exDate after asOf: unknown, no adjustment: -2/5."""
        self.assertEqual(self._two_price("2027-03-01")["A"], F(1, 5))
        self.assertEqual(self._two_price("2027-02-01")["A"], F(-2, 5))
        self.assertEqual(self._two_price("2027-03-02")["A"], F(-2, 5))
        self.assertEqual(self._two_price("2027-02-15")["A"], F(1, 5))
        self.assertEqual(self._two_price("2027-02-15")["B"], F(-2, 5))

    def test_future_split_is_neutral_by_construction(self):
        """Observation: a split dated after the window end would halve both window closes,
        so ignoring it and applying it give the same return (oracle check)."""
        prices = [{"date": "2027-02-01", "close": "100"}, {"date": "2027-02-22", "close": "60"}]
        a = o.split_adjusted_momentum(prices, [], "2027-03-01", 28, 7, 4)[0]
        b = o.split_adjusted_momentum(prices, [{"exDate": "2027-02-27", "splitRatio": "2"}], "2027-03-01", 28, 7, 4)[0]
        self.assertEqual(a, b)

    def test_split_after_the_window_end_is_neutral_in_the_producer(self):
        """The same neutrality through the producer, for a split it does apply: the window
        ends 2027-02-22 and both splits are effective by the 2027-03-01 decision date."""
        c = o.momentum_config(o.momentum_fixture(11), "2027-03-01")
        c["corporateActions"] = []
        plain = momentum_screener(o.clone(c))
        self.assertEqual(plain["window"]["endInclusive"], "2027-02-22")
        for ex in ("2027-02-23", "2027-03-01"):
            m = dict(c, corporateActions=[{"securityId": "S0", "exDate": ex, "splitRatio": "3", "sourceId": "late"}])
            self.assertEqual(o.decision_bytes(momentum_screener(m)), o.decision_bytes(plain), ex)

    def test_dividends_are_not_supported(self):
        """observation: corporate actions carry splitRatio only; a dividend field is refused."""
        c = o.momentum_config(o.momentum_fixture(11), "2027-02-26")
        c["corporateActions"].append({"securityId": "S0", "exDate": "2027-02-01", "splitRatio": "1", "sourceId": "div", "dividend": "0.5"})
        with self.assertRaises(NumericalError) as ctx:
            momentum_screener(c)
        self.assertEqual(ctx.exception.code, "INPUT_FIELDS")


# =========================================================================== date forms
class DateForms(unittest.TestCase):
    def test_producer_days_are_strict_iso_dates(self):
        for bad in ("2027-02-26T00:00:00Z", "2027-2-26", "20270226", "2027-02-30", "26/02/2027"):
            c = o.momentum_config(o.momentum_fixture(11), bad)
            with self.assertRaises(NumericalError) as ctx:
                momentum_screener(c)
            self.assertEqual(ctx.exception.code, "INVALID_DATE", bad)

    def test_prepare_requires_utc_z_instants(self):
        """observation: offsets, fractional seconds and bare dates are refused even when they
        denote the same instant as an accepted Z form."""
        for bad in ("2027-03-01T11:00:00-05:00", "2027-03-01T16:00:00+00:00", "2027-03-01T16:00:00.000Z", "2027-03-01"):
            with self.assertRaises(ValueError, msg=bad):
                prepare(_collections(), bad, ENGINE)
        rec = _rec("px", "2027-02-01T21:00:00+00:00", {"securityId": "A", "date": "2027-02-01", "close": "1"})
        with self.assertRaises(ValueError):
            prepare(_collections([rec]), "2027-03-01T16:00:00Z", ENGINE)

    def test_cutoff_date_is_utc_calendar_day(self):
        """A record published 23:59:59Z on the decision day is visible to a 23:59:59Z cutoff
        and the decision date is that UTC day; one second later moves the decision date."""
        rec = _rec("px", "2027-03-01T23:59:59Z", {"securityId": "A", "date": "2027-03-01", "close": "1"})
        config, _ = prepare(_collections([rec]), "2027-03-01T23:59:59Z", ENGINE)
        self.assertEqual((config["asOfDate"], len(config["prices"])), ("2027-03-01", 1))
        config, _ = prepare(_collections([rec]), "2027-03-02T00:00:00Z", ENGINE)
        self.assertEqual(config["asOfDate"], "2027-03-02")
        config, _ = prepare(_collections([rec]), "2027-03-01T23:59:58Z", ENGINE)
        self.assertEqual((config["asOfDate"], config["prices"]), ("2027-03-01", []))


# =========================================================================== negative controls
class NegativeControls(unittest.TestCase):
    def setUp(self):
        self.req = wf_momentum(23)
        self.out = momentum_walk_forward(self.req)["rankings"]["combined"]["periods"]
        self.oracle = o.evaluate_series(oracle_series(self.req, momentum_scores("combined")), 3, "0.0015")

    def test_comparator_flags_corrupted_outputs(self):
        self.assertEqual(o.compare_row(self.out[1], self.oracle[1]), [])
        for field, corrupt in (("topMinusBottomNet", lambda v: v + 1e-9), ("topMinusBottom", lambda v: v - 1e-9),
                               ("topTurnover", lambda v: v + 2 ** -52), ("bucketSizes", lambda v: v[::-1] if v[0] != v[-1] else v + [0]),
                               ("outcomeOverlapsNextRebalance", lambda v: not v), ("evaluated", lambda v: v + 1),
                               ("bucketMeans", lambda v: [v[0] + 1e-9] + v[1:]), ("rankInformationCoefficient", lambda v: -v)):
            row = o.clone(self.out[1]); row[field] = corrupt(row[field])
            self.assertTrue(o.compare_row(row, self.oracle[1]), field)

    def test_comparator_flags_shape_errors(self):
        """Every list, field set, period id and period count is part of the comparison."""
        rows = lambda: o.clone(self.out)  # noqa: E731
        self.assertEqual(o.compare_series(rows(), self.oracle, MOMENTUM_EXTRA), [])
        for name, change in (("truncated", lambda v: v[:-1]), ("empty", lambda v: []), ("extra", lambda v: v + [0.0])):
            bad = rows(); bad[1]["bucketMeans"] = change(bad[1]["bucketMeans"])
            self.assertTrue(o.compare_row(bad[1], self.oracle[1]), name)
            self.assertTrue(o.compare_series(bad, self.oracle, MOMENTUM_EXTRA), name)
        renamed = rows(); renamed[2]["periodId"] = "p9"
        self.assertEqual(o.compare_row(renamed[2], self.oracle[2]), ["periodId"])
        no_field = rows(); no_field[0].pop("bottomTurnover")
        new_field = rows(); new_field[0]["surprise"] = 1
        for bad in ([], rows()[:-1], rows()[1:], rows() + rows()[-1:], rows()[::-1], renamed, no_field, new_field):
            self.assertTrue(o.compare_series(bad, self.oracle, MOMENTUM_EXTRA))
        self.assertTrue(o.compare_series([], []))  # nothing compared is not agreement

    def test_visible_rows_flag_a_mutation_of_the_past(self):
        c = o.momentum_config(o.momentum_fixture(11), "2027-02-26")
        known = o.visible_rows(c)
        for key, field in (("prices", "close"), ("earnings", "actualEps"), ("expectations", "consensusEps")):
            m = o.clone(c); m[key][0][field] = "55.5"
            self.assertNotEqual(o.visible_rows(m), known, key)
        m = o.clone(c); m["market"]["prices"][0]["close"] = "1"
        self.assertNotEqual(o.visible_rows(m), known)
        for day, seen in (("2027-02-26", True), ("2027-02-27", False)):  # delisting is known only once it has happened
            m = o.clone(c); m["securities"][0]["delistDate"] = day
            self.assertEqual(o.visible_rows(m) != known, seen, day)

    def test_comparator_flags_cost_omission(self):
        """A producer that forgot to deduct cost is caught (deduction here is >= 1e-12)."""
        row = o.clone(self.out[0]); row["topMinusBottomNet"] = row["topMinusBottom"]
        self.assertIn("topMinusBottomNet", o.compare_row(row, self.oracle[0])[0])

    def test_classifier_flags_planted_lookahead(self):
        """A wrapper that reads the latest close in the input (lookahead) is classified as
        changed for a future-price mutation; a wrapper that raises is classified as refused."""
        def leaky(c):
            r = momentum_screener(c)
            r["latestClose"] = max(c["prices"], key=lambda p: p["date"])["close"]
            return r
        c = o.momentum_config(o.momentum_fixture(11), "2027-02-26")
        mutated = dict(next(m for k, m in o.momentum_future_mutations(c, random.Random(1)) if k == "price_delete_all"))
        self.assertEqual(o.classify(leaky, c, mutated), "changed:latestClose")
        self.assertEqual(o.classify(momentum_screener, c, mutated), "identical")

        def refuse_on_future(cfg):  # planted liveness leak: refuses when any future row differs
            if len(cfg["prices"]) != len(c["prices"]):
                raise NumericalError("PLANTED", "prices")
            return momentum_screener(cfg)
        self.assertEqual(o.classify(refuse_on_future, c, dict(c, prices=c["prices"][:-1])), "refused:PLANTED")

    def test_decision_bytes_detect_single_field_change(self):
        a = momentum_walk_forward(self.req)
        b = o.clone(a); b["rankings"]["combined"]["periods"][0]["topTurnover"] = 0.9999999999999999
        self.assertNotEqual(o.decision_bytes(a), o.decision_bytes(b))
        b = o.clone(a); b["input"]["buckets"] = 9; b["configurationSha256"] = "0" * 64
        self.assertEqual(o.decision_bytes(a), o.decision_bytes(b))

    def test_only_the_exact_echo_paths_are_ignored(self):
        a = momentum_walk_forward(self.req)
        for change in (lambda x: x["rankings"]["combined"].update(input="leak"),
                       lambda x: x["rankings"]["combined"]["summary"].update(configurationSha256="leak"),
                       lambda x: x.update(producerConfigurationSha256="leak")):
            b = o.clone(a); change(b)
            self.assertNotEqual(o.decision_bytes(a), o.decision_bytes(b))
        with self.assertRaises(ValueError):  # NaN is not a comparable output
            o.classify(lambda c: {"x": float("nan")}, {}, {})


class PlainCopy(unittest.TestCase):
    def test_clone_is_an_independent_equal_copy(self):
        for value in (o.momentum_fixture(SEEDS[0]), o.multifactor_fixture(SEEDS[0])):
            copied = o.clone(value)
            self.assertEqual(o.decision_bytes(copied), o.decision_bytes(value))
            rows = next(k for k, v in value.items() if isinstance(v, list))
            copied[rows][0].clear()
            self.assertTrue(value[rows][0])

    def test_clone_refuses_anything_else(self):
        for value in ((1,), {1}, Decimal("1"), F(1, 2)):
            with self.assertRaises(TypeError):
                o.clone({"rows": [value]})


if __name__ == "__main__":
    unittest.main()
