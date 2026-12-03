from copy import deepcopy
from datetime import date,timedelta
from fractions import Fraction as F
from itertools import product
import json
import math
from pathlib import Path
import unittest

from gefi_quant.black_variance_curve import _pava, black_variance_curve
from gefi_quant.cash import NumericalError
from gefi_quant.quote_iv import artifact_digest, quote_iv
from black_curve_reference_inputs import config,query,quote_input
from reference_study import execute


class BlackVarianceTests(unittest.TestCase):
    def evaluate(self,c):
        before=deepcopy(c)
        r=black_variance_curve(c)
        self.assertEqual(c,before)
        self.assertTrue(math.isfinite(r["measuredRuntimeSeconds"]))
        self.assertGreaterEqual(r["measuredRuntimeSeconds"],0)
        if r.get("accepted"):
            self.assertTrue(all(r["requiredDiagnostics"].values()))
            self.assertIsNotNone(r["curve"])
            values=[k["totalVariance"] for k in r["curve"]["knots"]]
            self.assertTrue(all(a<=b for a,b in zip(values,values[1:])))
            self.assertTrue(all(0<=x<=float(c["maximumTotalVariance"]) for x in values))
        elif "curve" in r:
            self.assertIsNone(r["curve"])
        return r

    def test_independent_archived_references_and_properties(self):
        path=Path(__file__).with_name("reference_studies")/"black-variance-curve-2026-12-03-inputs.json"
        spec=json.loads(path.read_text())
        rows=execute(spec)
        self.assertEqual(len(rows),19)
        for case in spec["cases"]:
            if not any(check["path"]=="errorCode" for check in case["checks"]):self.evaluate(case["input"])

    def test_pava_against_independent_enumeration_of_all_contiguous_partitions(self):
        # Distinct oracle algorithm: enumerate every possible constant-block
        # partition, minimize each block analytically, retain feasible vectors.
        def exhaustive(targets,weights,cap):
            n=len(targets);best=None
            for cuts in product((False,True),repeat=n-1):
                starts=[0]+[i+1 for i,cut in enumerate(cuts) if cut]+[n]
                fitted=[]
                for left,right in zip(starts,starts[1:]):
                    mean=sum(weights[i]*targets[i] for i in range(left,right))/sum(weights[left:right])
                    fitted.extend([min(cap,max(F(0),mean))]*(right-left))
                if any(a>b for a,b in zip(fitted,fitted[1:])):continue
                cost=sum(w*(x-y)**2 for w,x,y in zip(weights,fitted,targets))
                if best is None or cost<best[0]:best=(cost,fitted)
            return best
        weights=list(map(F,(1,2,1,3)))
        for targets in product((F(0),F(1,100),F(4,100),F(16,100)),repeat=4):
            for cap in (F(0),F(8,100),F(1)):
                fitted,_,_= _pava(list(targets),weights,cap,15)
                cost,expected=exhaustive(targets,weights,cap)
                self.assertEqual(fitted,expected)
                self.assertEqual(sum(w*(x-y)**2 for w,x,y in zip(weights,fitted,targets)),cost)

    def test_artifact_integrity_semantic_replay_and_cross_runtime_tolerance(self):
        c=config();c["quoteArtifact"]["quotes"][0]["impliedVolatility"]=0.9
        with self.assertRaises(NumericalError) as error:black_variance_curve(c)
        self.assertEqual(error.exception.code,"QUOTE_ARTIFACT_DIGEST")
        c["quoteArtifact"]["artifactSha256"]=artifact_digest({k:v for k,v in c["quoteArtifact"].items() if k!="artifactSha256"})
        with self.assertRaises(NumericalError) as error:black_variance_curve(c)
        self.assertEqual(error.exception.code,"QUOTE_ARTIFACT_REPLAY_MISMATCH")
        c=config();original=deepcopy(c["quoteArtifact"])
        c["quoteArtifact"]["quotes"][0]["reconstructedPrice"]+=1e-14
        c["quoteArtifact"]["quotes"][0]["priceResidual"]+=1e-14
        c["quoteArtifact"]["artifactSha256"]=artifact_digest({k:v for k,v in c["quoteArtifact"].items() if k!="artifactSha256"})
        r=self.evaluate(c)
        self.assertTrue(r["accepted"])
        self.assertEqual(len(r["quoteArtifactReplayDifferences"]),2)
        self.assertEqual(original["quotes"][0]["impliedVolatility"],c["quoteArtifact"]["quotes"][0]["impliedVolatility"])
        self.assertEqual(r["sourceQuoteArtifactSha256"],c["quoteArtifact"]["artifactSha256"])

    def test_required_failures_keep_candidate_separate(self):
        c=config(("one40","two10"));c["queries"]=[query("candidate","2026-01-01","1")]
        r=self.evaluate(c)
        self.assertFalse(r["accepted"])
        self.assertIsNotNone(r["candidateCurve"])
        self.assertEqual(r["queryResults"][0]["status"],"candidate_only_not_accepted")
        c["maxMerges"]=0
        r=self.evaluate(c)
        self.assertEqual(r["computationStatus"],"failed_iteration_limit")
        self.assertIsNone(r["candidateCurve"])

    def test_weighted_pool_and_actual_parameter_response(self):
        c=config(("one40","two10"));c["observationWeights"][0]["weight"]="3"
        r=self.evaluate(c)
        self.assertAlmostEqual(r["candidateCurve"]["knots"][0]["totalVariance"],0.125,delta=2e-9)
        self.assertEqual(r["parameterSensitivity"][0]["upTotalVarianceDeltas"][0],{"numerator":"3","denominator":"4000000"})
        self.assertEqual(r["parameterSensitivity"][1]["upTotalVarianceDeltas"][1],{"numerator":"1","denominator":"4000000"})

    def test_heldout_splits_and_no_extrapolation_are_explicit(self):
        c=config(("one20-100","two20","three20"));c["observationWeights"][2]["role"]="holdout";c["requireHoldout"]=True
        r=self.evaluate(c)
        self.assertFalse(r["accepted"])
        self.assertEqual(r["holdout"]["status"],"inconclusive_outside_calibrated_horizon")
        self.assertIsNone(r["holdout"]["weightedPriceRMSE"])
        c=config();c["queries"]=[query("late","2028-01-01","3"),query("wide","2026-01-01","1","150")]
        r=self.evaluate(c)
        self.assertTrue(r["accepted"])
        self.assertTrue(all(q["price"] is None for q in r["queryResults"]))

    def test_invalid_configuration_and_queries(self):
        invalid=[None,[]]
        for key,value in [("maximumTotalVariance","-1"),("diagnosticMoneyness",["1","0.8","1.2"]),
                          ("diagnosticMoneyness",["0.5","0.7","0.9"]),("modelPolicy","sabr"),("requireHoldout",1)]:
            c=config();c[key]=value;invalid.append(c)
        c=config();c["observationWeights"][0]["weight"]="0";invalid.append(c)
        c=config();c["observationWeights"][1]["quoteId"]=c["observationWeights"][0]["quoteId"];invalid.append(c)
        c=config();c["maxMerges"]=16;invalid.append(c)
        for c in invalid:
            original=deepcopy(c)
            with self.assertRaises(NumericalError):black_variance_curve(c)
            self.assertEqual(c,original)
        c=config();c["queries"]=[query("bad","2026-01-01","-1"),query("duplicate","2026-01-01","1"),query("duplicate","2026-01-01","1")]
        r=self.evaluate(c)
        self.assertTrue(r["accepted"])
        self.assertEqual(r["queryResults"][0]["status"],"invalid_query")
        self.assertEqual(r["queryResults"][2]["code"],"DUPLICATE_QUERY_ID")

    def test_zero_volatility_and_expiry_query(self):
        q=quote_input(("one20-100",));q["quotes"][0]["bid"]=q["quotes"][0]["ask"]="0"
        c=config(("one20-100",));c["quoteArtifact"]=quote_iv(q)
        c["queries"]=[query("expiry","2025-01-01","0"),query("year","2026-01-01","1")]
        r=self.evaluate(c)
        self.assertTrue(r["accepted"])
        self.assertEqual(r["curve"]["knots"][0]["totalVariance"],0)
        self.assertIsNone(r["queryResults"][0]["annualizedVolatility"])
        self.assertEqual(r["queryResults"][1]["price"],0)

    def test_distinct_exact_strikes_cannot_silently_collapse_in_market_grid(self):
        q=quote_input(("one20-100",));template=q["quotes"][0]
        q["solver"]["priceTolerance"]="0.00000001"
        q["quotes"]=[{**template,"id":f"near-{i}","forward":"1000000","strike":strike,"bid":"1","ask":"1"}
                     for i,strike in enumerate(("999999.999999999998","999999.999999999999","1000000"))]
        artifact=quote_iv(q)
        self.assertEqual(artifact["acceptedCount"],3)
        c=config();c["quoteArtifact"]=artifact;c["diagnosticMoneyness"]=["0.8","0.9","1"]
        c["observationWeights"]=[{"quoteId":row["id"],"weight":"1","role":"calibration"} for row in q["quotes"]]
        r=self.evaluate(c)
        self.assertFalse(r["accepted"])
        self.assertFalse(r["inputMidpointGridDiagnostics"][0]["numericDistinctnessPassed"])

    def test_tenor_bound_and_timed_execution_separate_from_immutable_definition(self):
        c=config();q=quote_input(("one20-100",));template=q["quotes"][0]
        q["quotes"]=[{**template,"id":f"day-{i}","expiryDate":(date(2025,1,1)+timedelta(days=i)).isoformat(),
                     "yearFraction":f"{i/365:.12f}","bid":"0.4","ask":"0.4"} for i in range(1,18)]
        c["quoteArtifact"]=quote_iv(q);c["observationWeights"]=[{"quoteId":row["id"],"role":"calibration","weight":"1"} for row in q["quotes"]]
        with self.assertRaises(NumericalError) as error:black_variance_curve(c)
        self.assertEqual(error.exception.code,"TENOR_LIMIT")
        c=config();first=self.evaluate(c);second=self.evaluate(c)
        self.assertEqual(first["curve"]["versionId"],second["curve"]["versionId"])
        for row in (first,second):
            row.pop("measuredRuntimeSeconds");row.pop("executionArtifactSha256")
        self.assertEqual(first,second)


if __name__=="__main__":unittest.main()
