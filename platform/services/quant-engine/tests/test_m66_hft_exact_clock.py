"""Independent exact-clock, causal book and coverage references; no predictive study."""
from copy import deepcopy
from fractions import Fraction
import json
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.hft_exact_clock import hft_exact_clock, MAX_WORK, MAX_CLOCK
from gefi_quant.hft_signal import hft_signal
from test_m66_hft_signal import base, cases

N = 9007199254740992


def supplied(c=None, coverage=2000):
    c = deepcopy(base() if c is None else c)
    for k in ("sampleTimesNs", "observationDelaysNs"):
        c[k] = list(map(str, c[k]))
    c["labelHorizonNs"] = str(c["labelHorizonNs"])
    for m in c["messages"]:
        for k in ("seq", "timestampNs"):
            m[k] = str(m[k])
    if c["hawkes"] is not None:
        for k in ("windowStartNs", "windowEndNs", "timeUnitNs"):
            c["hawkes"][k] = str(c["hawkes"][k])
    c["dataCoverageEndNs"] = str(coverage)
    return c


def high_clock():
    return supplied({**base(), "messages": [
        {"seq": 1, "timestampNs": N-1, "type": "snapshot", "bids": [{"price":"99","size":10}], "asks":[{"price":"101","size":10}]},
        {"seq": 2, "timestampNs": N+1, "type":"level", "side":"bid", "price":"100", "size":30}],
        "sampleTimesNs": [N, N+1], "observationDelaysNs": [0], "labelHorizonNs": 1,
        "forecastCoefficient":"0"}, N+1)


def fraction(value):
    return Fraction(int(value["exact"]["numerator"]), int(value["exact"]["denominator"]))


class HftExactClockTests(unittest.TestCase):
    def test_high_clock_independent_book_label_and_loss(self):
        out = hft_exact_clock(high_clock()); d = out["signalByDelay"][0]; a,b = d["samples"]
        self.assertEqual((a["sampleTimeNs"], b["sampleTimeNs"]), (str(N), str(N+1)))
        # At N only 99x10/101x10 is visible. At N+1 bid100x30 arrives.
        self.assertEqual(tuple(map(fraction,[a["mid"],a["imbalance"],a["microprice"],a["label"]["midChange"]])), (100,0,100,Fraction(1,2)))
        self.assertEqual(fraction(b["mid"]),Fraction(201,2))
        self.assertEqual(fraction(b["imbalance"]),Fraction(1,2))
        self.assertIsNone(b["label"]);self.assertEqual(b["labelStatus"],"unavailable_declared_coverage_end")
        self.assertEqual(d["labelledCount"],1)
        self.assertEqual(fraction(d["meanSquaredError"]),Fraction(1,4))
        self.assertEqual(fraction(d["zeroForecastMeanSquaredError"]),Fraction(1,4))

    def test_declared_coverage_boundary_zero_labels_and_all_unavailable(self):
        c=high_clock();c["dataCoverageEndNs"]=str(N+2)
        d=hft_exact_clock(c)["signalByDelay"][0]
        self.assertEqual(d["labelledCount"],2);self.assertEqual(fraction(d["meanSquaredError"]),Fraction(1,8))
        # Flat last-known book inside asserted coverage is allowed, not proof of completeness.
        self.assertEqual(fraction(d["samples"][1]["label"]["midChange"]),0)
        c["sampleTimesNs"]=[str(N+2)];d=hft_exact_clock(c)["signalByDelay"][0]
        self.assertEqual(d["labelledCount"],0);self.assertIsNone(d["meanSquaredError"])
        self.assertIsNone(d["zeroForecastMeanSquaredError"])

    def test_no_future_feature_leakage_and_delay(self):
        c=high_clock();a=hft_exact_clock(c)
        c["messages"][1]["size"]=1;c["messages"][1]["price"]="98"
        b=hft_exact_clock(c)
        for key in ("mid","imbalance","microprice","spread"):
            self.assertEqual(a["signalByDelay"][0]["samples"][0][key],b["signalByDelay"][0]["samples"][0][key])
        c=high_clock();c["observationDelaysNs"]=["1"]
        b=hft_exact_clock(c)["signalByDelay"][0]["samples"][1]
        self.assertEqual(b["observationCutoffNs"],str(N));self.assertEqual(fraction(b["mid"]),100)

    def test_legacy_five_case_features_and_recovery_preserved(self):
        for case in cases():
            with self.subTest(case=case["id"]):
                old=hft_signal(case["input"]);new=hft_exact_clock(supplied(case["input"]))
                self.assertEqual(str(old["replayDiagnostics"]["missingMessages"]),new["replayDiagnostics"]["missingMessages"])
                for x,y in zip(old["signalByDelay"],new["signalByDelay"]):
                    for a,b in zip(x["samples"],y["samples"]):
                        self.assertEqual(a["status"],b["status"])
                        for key in ("mid","imbalance","microprice"):
                            self.assertEqual(a.get(key),b.get(key))

    def test_all_clocks_and_large_gap_count_remain_strings_after_json(self):
        c=high_clock();c["messages"][1]["seq"]=str(MAX_CLOCK)
        out=json.loads(json.dumps(hft_exact_clock(c)))
        self.assertEqual(out["replayDiagnostics"]["missingMessages"],str(MAX_CLOCK-2))
        def visit(v,key=""):
            if isinstance(v,dict):
                for k,x in v.items():visit(x,k)
            elif isinstance(v,list):
                for x in v:visit(x,key)
            elif key.endswith("Ns") or key in ("seq","missingMessages"):
                self.assertIsInstance(v,str);self.assertEqual(str(int(v)),v)
        visit(out)

    def test_canonical_clock_validation_and_upper_boundary(self):
        for value in (True,0,-1,1.0,None,"01","-1","+1","1e3","1.0"," 1",str(MAX_CLOCK+1)):
            c=high_clock();c["messages"][0]["timestampNs"]=value
            with self.subTest(value=value),self.assertRaises(NumericalError):hft_exact_clock(c)
        c=high_clock();c["messages"][0]["timestampNs"]=str(MAX_CLOCK);c["messages"]=c["messages"][:1]
        c["sampleTimesNs"]=[str(MAX_CLOCK)];c["dataCoverageEndNs"]=str(MAX_CLOCK)
        self.assertEqual(hft_exact_clock(c)["signalByDelay"][0]["labelledCount"],0)

    def test_coverage_is_required_and_messages_samples_hawkes_cannot_exceed_it(self):
        for mutate in (lambda c:c.pop("dataCoverageEndNs"),lambda c:c.update(extra=1),
            lambda c:c.update(sampleTimesNs=[str(N+2)]),lambda c:c["messages"][1].update(timestampNs=str(N+2)),
            lambda c:c.update(hawkes={"mu":"1","alpha":"0","beta":"1","windowStartNs":"0","windowEndNs":str(N+2),"timeUnitNs":"1"})):
            c=high_clock();mutate(c)
            with self.assertRaises(NumericalError):hft_exact_clock(c)

    def test_budget_and_snapshot_limits_refuse_before_calling_legacy(self):
        c=supplied();c["messages"]*=200;c["sampleTimesNs"]=list(map(str,range(1000)))
        with patch("gefi_quant.hft_exact_clock.hft_signal",side_effect=AssertionError("legacy invoked")):
            with self.assertRaises(NumericalError) as error:hft_exact_clock(c)
        self.assertEqual(error.exception.code,"REPLAY_WORK_LIMIT")
        c=supplied();c["messages"][0]["bids"]*=20001
        with patch("gefi_quant.hft_exact_clock.hft_signal",side_effect=AssertionError("legacy invoked")):
            with self.assertRaises(NumericalError) as error:hft_exact_clock(c)
        self.assertEqual(error.exception.code,"SNAPSHOT_LEVEL_LIMIT")
        self.assertLessEqual(hft_exact_clock(high_clock())["workBound"]["estimatedUnits"],MAX_WORK)

    def test_hawkes_analytic_and_exact_output_clocks(self):
        c=base();c["hawkes"]={"mu":"0.5","alpha":"0","beta":"1","windowStartNs":0,"windowEndNs":2000,"timeUnitNs":1000}
        c=supplied(c);h=hft_exact_clock(c)["hawkes"]
        self.assertEqual(h["eventCount"],1);self.assertEqual(h["timeUnitNs"],"1000")
        self.assertAlmostEqual(h["logLikelihood"],h["poissonLogLikelihood"],places=14)
        self.assertEqual(h["intensityAtSamples"],[{"sampleTimeNs":"250","intensity":0.5}])

    def test_missing_zero_negative_invalid_configuration_and_proof(self):
        for mutate in (lambda c:c.update(labelHorizonNs="0"),lambda c:c.update(observationDelaysNs=["-1"]),
            lambda c:c.update(sampleTimesNs=["2","1"]),lambda c:c.update(depthLevels=True),
            lambda c:c["messages"][0]["bids"][0].update(size=0),lambda c:c["messages"][0]["asks"][0].update(price="-1"),
            lambda c:c.update(forecastCoefficient=None),lambda c:c.update(requestedAssurance="verified")):
            c=high_clock();mutate(c)
            with self.assertRaises(NumericalError):hft_exact_clock(c)
        c=high_clock();c["requestedAssurance"]="proof_required"
        out=hft_exact_clock(c);self.assertEqual(out["code"],"UNSUPPORTED_CAPABILITY")
        self.assertEqual(out["computationStatus"],"blocked")

    def test_unavailable_books_and_no_observation_delay(self):
        c=supplied();c["sampleTimesNs"]=["0"];c["observationDelaysNs"]=["1"]
        self.assertEqual(hft_exact_clock(c)["signalByDelay"][0]["samples"][0]["status"],"no_observation_before_delay")
        c=supplied();c["messages"][2]["seq"]="9"
        d=hft_exact_clock(c)["signalByDelay"][0]
        self.assertIsNone(d["samples"][0]["label"])
        self.assertEqual(d["samples"][0]["labelStatus"],"unavailable_book_at_label_horizon")

    def test_immutability_identity_and_determinism(self):
        c=high_clock();before=deepcopy(c);a=hft_exact_clock(c)
        self.assertEqual(c,before);self.assertEqual(a,hft_exact_clock(c));self.assertEqual(a["input"],c)
        self.assertEqual(a["experimentStatus"],"not_run");self.assertEqual(a["artifactVersion"],2)
        c["dataCoverageEndNs"]=str(N+2)
        self.assertNotEqual(a["configurationSha256"],hft_exact_clock(c)["configurationSha256"])


if __name__=="__main__":unittest.main()
