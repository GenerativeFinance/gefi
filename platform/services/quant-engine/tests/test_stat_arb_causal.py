"""Synthetic causality/accounting references; no final market experiment or profitability claim."""
import copy
from fractions import Fraction as F
import json
import unittest
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.stat_arb_causal import VERSION, stat_arb_causal, simulate_causal, diagnostics
from test_stat_arb import config as legacy_config


def config(**kw):
    c = legacy_config(**kw)
    c.update(currency="USD", priceConvention="caller_supplied_adjusted_prices_same_currency", fillDelayBars=1,
             maxAbsWeight="0.6", maxAbsBetaExposure="10", annualizationPeriods=252, fundingPerBar="0")
    for a in c["assets"]:
        a["borrowAvailable"] = [True] * len(c["market"])
    return c


def hand_replay(**changes):
    fits = {k: {"alpha": 0., "beta": 0., "residualStd": 1.} for k in "abc"}
    # Hand-supplied dimensionless returns; a is sold short and c bought.
    rets = {"a": [None, .2, .2, .1, .1], "b": [None, 0., 0., 0., 0.], "c": [None, -.2, -.2, .2, .2]}
    args = dict(fits=fits, rets=rets, market=[None, 0., 0., 0., 0.], delist={k: None for k in "abc"},
                borrow_available={k: [True]*5 for k in "abc"}, start=1, end=5, window=1,
                threshold=0., delay=1, cost=.01, borrow=.002, max_weight=1., max_beta=10.)
    args.update(changes)
    return args, simulate_causal(**args)


class CausalStatArbTests(unittest.TestCase):
    def test_first_heldout_delisting_cannot_change_training_or_threshold_scores(self):
        c = config(); c["folds"] = c["folds"][:1]
        d = copy.deepcopy(c)
        d["assets"][0]["prices"][120:] = [None] * 120
        d["assets"][0]["delistingReturn"] = "-0.3"
        a, b = stat_arb_causal(c)["folds"][0], stat_arb_causal(d)["folds"][0]
        for key in ("innerFormationNames", "outerFormationNames", "innerFits", "fits", "candidateScores", "selectedThreshold"):
            self.assertEqual(a[key], b[key], key)
        self.assertEqual(len(b["fits"]), 6)

    def test_inner_formation_does_not_select_on_validation_survival(self):
        c = config(); c["folds"] = c["folds"][:1]
        d = copy.deepcopy(c)
        d["assets"][0]["prices"][90:] = [None] * 150
        d["assets"][0]["delistingReturn"] = "-0.3"
        a, b = stat_arb_causal(c)["folds"][0], stat_arb_causal(d)["folds"][0]
        self.assertEqual(a["innerFormationNames"], b["innerFormationNames"])
        self.assertEqual(a["innerFits"], b["innerFits"])
        self.assertNotIn("a0", b["outerFormationNames"])

    def test_future_prices_cannot_change_an_earlier_signal_fill_or_pnl(self):
        c = config(); c["folds"] = c["folds"][:1]
        d = copy.deepcopy(c)
        for a in d["assets"]:
            a["prices"][140:] = [f"{float(p)*1.5:.6f}" for p in a["prices"][140:]]
        a, b = stat_arb_causal(c)["folds"][0], stat_arb_causal(d)["folds"][0]
        self.assertEqual([r for r in a["rows"] if r["returnEndBar"] < 140],
                         [r for r in b["rows"] if r["returnEndBar"] < 140])
        self.assertTrue(all(r["decisionBar"] is None or r["decisionBar"] <= r["fillBar"]-1 for r in b["rows"]))

    def test_independent_rational_notional_cost_and_terminal_unwind_reference(self):
        _, rows = hand_replay()
        self.assertEqual(rows[0]["weights"], {})
        # Entry gross1; after +10%/-20%-direction asset returns exposures are -.55,+.60.
        # Rebalance |-.50-(-.55)|+|.50-.60|=.15; terminal unwind=.55+.60=1.15.
        expected = [(F(0),F(0),F(0),F(0)), (F(1,20),F(1),F(0),F(39,1000)),
                    (F(1,20),F(3,20),F(23,20),F(36,1000))]
        for row, (gross, rebalance, terminal, net) in zip(rows, expected):
            for key, value in [("grossPnl",gross),("rebalanceTurnover",rebalance),("terminalTurnover",terminal),("netPnl",net)]:
                self.assertAlmostEqual(row[key], float(value), delta=1e-14, msg=key)
        self.assertAlmostEqual(sum(r["netPnl"] for r in rows), float(F(3,40)), delta=1e-14)
        _, funded = hand_replay(funding=.004)
        self.assertAlmostEqual(sum(r["fundingCost"] for r in funded), float(F(1,250)), delta=1e-14)
        self.assertAlmostEqual(sum(r["netPnl"] for r in funded), float(F(71,1000)), delta=1e-14)

    def test_borrow_refusal_and_delayed_fill_use_actual_fill_bar(self):
        args, _ = hand_replay()
        args["borrow_available"]["a"][2] = False
        rows = simulate_causal(**args)
        self.assertEqual(rows[1]["reason"], "short_borrow_unavailable")
        self.assertEqual(rows[1]["weights"], {})
        self.assertAlmostEqual(rows[2]["netPnl"], float(F(11,400)), delta=1e-14)
        _, delayed = hand_replay(delay=2)
        self.assertEqual([r["weights"] for r in delayed[:2]], [{},{}])
        self.assertEqual(delayed[2]["decisionBar"], 1)
        self.assertAlmostEqual(delayed[2]["netPnl"], float(F(11,400)), delta=1e-14)

    def test_exposure_limits_abstain_without_fabricating_a_neutrality_plug(self):
        _, rows = hand_replay(max_weight=.49)
        self.assertTrue(all(not r["weights"] for r in rows))
        self.assertEqual(rows[1]["reason"], "name_exposure_limit")
        args, _ = hand_replay(max_beta=.4)
        args["fits"]["a"]["beta"] = 1.
        # Keep score residuals unchanged so only the declared exposure check is different.
        rows = simulate_causal(**args)
        self.assertEqual(rows[1]["reason"], "beta_exposure_limit")
        self.assertEqual(rows[1]["netPnl"], 0.)

    def test_delisting_settles_once_and_later_missing_price_refuses_the_basket(self):
        args, _ = hand_replay()
        args["rets"]["a"][3:] = [None,None]
        args["delist"]["a"] = -1.
        rows = simulate_causal(**args)
        self.assertEqual(rows[1]["delistedIds"], ["a"])
        self.assertNotIn("a", rows[1]["closingExposuresBeforeUnwind"])
        self.assertEqual(rows[2]["reason"], "fill_price_unavailable")
        self.assertAlmostEqual(sum(r["netPnl"] for r in rows), float(F(583,1000)), delta=1e-14)

    def test_full_replay_exposure_and_pnl_identities_and_input_immutability(self):
        c = config(); before = copy.deepcopy(c)
        out = stat_arb_causal(c)
        self.assertEqual(c,before)
        self.assertEqual(out["modelVersion"],VERSION)
        self.assertEqual(out["experimentStatus"],"not_run")
        for fold in out["folds"]:
            self.assertEqual(set(fold["multipleTestingSensitivity"]), {"none","bonferroni","benjamini_hochberg"})
            for r in fold["rows"]:
                self.assertAlmostEqual(r["netExposure"],0.,delta=1e-12)
                self.assertAlmostEqual(r["grossExposure"],1. if r["weights"] else 0.,delta=1e-12)
                self.assertAlmostEqual(r["netPnl"],r["grossPnl"]-r["transactionCost"]-r["borrowCost"]-r["fundingCost"],delta=1e-14)
        s=out["summary"]
        self.assertAlmostEqual(s["netPnlFractionOfInitialCapital"],s["grossPnl"]-s["transactionCost"]-s["borrowCost"]-s["fundingCost"],delta=1e-12)

    def test_zero_unavailable_metrics_and_proof_required_remain_explicit(self):
        d=diagnostics([0.,0.],252)
        self.assertEqual(d["sampleStdPerBar"],0.)
        self.assertIsNone(d["annualizedSharpeToZeroIIDDiagnostic"])
        self.assertIsNone(diagnostics([],252)["sampleMeanPerBar"])
        c=config();c["requestedAssurance"]="proof_required"
        self.assertEqual(stat_arb_causal(c)["code"],"UNSUPPORTED_CAPABILITY")

    def test_invalid_missing_negative_bool_overlap_and_work_bounds(self):
        changes = [lambda c:c.update(costPerTurnover="-0.01"), lambda c:c.update(fillDelayBars=0),
                   lambda c:c.update(annualizationPeriods=True), lambda c:c.update(maxAbsWeight="0"),
                   lambda c:c.update(priceConvention="unadjusted_unchecked"), lambda c:c.update(currency="US"),
                   lambda c:c["assets"][0]["borrowAvailable"].__setitem__(120,1),
                   lambda c:c["assets"][0].pop("borrowAvailable"), lambda c:c["folds"][0]["test"].update(start=119),
                   lambda c:c["folds"][0]["train"].update(extra=1),
                   lambda c:c.update(thresholdCandidates=["0.5","0.50"]),
                   lambda c:c["assets"][0]["prices"].__setitem__(120,"NaN")]
        for change in changes:
            c=config();change(c)
            with self.assertRaises(NumericalError):stat_arb_causal(c)
        c=config(n=600,names=12)
        c.update(signalBars=60,innerValidationBars=120,thresholdCandidates=[str(i) for i in range(10)])
        c["folds"]=[{"train":{"start":a,"end":b},"test":{"start":b,"end":b+100}} for a,b in [(60,300),(160,400),(260,500)]]
        with self.assertRaises(NumericalError) as e:stat_arb_causal(c)
        self.assertEqual(e.exception.code,"REPLAY_WORK_BOUND")


if __name__ == "__main__":
    unittest.main()
