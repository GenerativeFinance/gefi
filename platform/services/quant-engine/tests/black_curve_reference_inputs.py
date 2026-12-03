"""Independent expectations; the quote producer prepares input artifacts only."""
from copy import deepcopy
from datetime import date,timedelta
from fractions import Fraction
import json
from pathlib import Path
from gefi_quant.quote_iv import quote_iv
from quote_iv_reference_inputs import base as quote_base

FOLDER=Path(__file__).with_name("reference_studies")


def quote_input(names):
    catalog={row["id"]:row for row in json.loads((FOLDER/"black-curve-independent-2026-12-03.json").read_text())["quotes"]}
    c=quote_base(); template=c["quotes"][0];c["quotes"]=[]
    for name in names:
        row=catalog[name];days=row["days"]
        c["quotes"].append({**template,"id":name,"expiryDate":(date(2025,1,1)+timedelta(days=days)).isoformat(),
                            "yearFraction":f"{float(Fraction(days,365)):.12f}","strike":row["strike"],
                            "bid":row["quotePrice12Decimals"],"ask":row["quotePrice12Decimals"]})
    return c


def config(names=("one20-100","two20")):
    q=quote_input(names)
    return {"modelPolicy":"flat_strike_black_total_variance","quoteArtifact":quote_iv(q),
            "observationWeights":[{"quoteId":row["id"],"weight":"1","role":"calibration"} for row in q["quotes"]],
            "minimumCalibrationQuotes":1,"requireHoldout":False,"maximumTotalVariance":"4","maxMerges":15,
            "maximumWeightedVarianceRMSE":"0.0001","maximumAbsolutePriceResidual":"0.0001",
            "diagnosticMoneyness":["0.8","1","1.2"],"diagnosticTolerance":"0.0000000001","sensitivityBump":"0.000001",
            "queries":[],"requestedAssurance":"none"}


def query(key,expiry,years,strike="100"):
    return {"id":key,"sourceId":"supplied-query-market-v1","expiryDate":expiry,"yearFraction":years,
            "forward":"100","discountFactor":"1","strike":strike,"optionType":"call"}


def cases():
    rows=[]
    def add(key,c,reference,checks):
        rows.append({"id":key,"input":c,"reference":reference,
                     "checks":[{"path":p,"expected":v,**({"absoluteTolerance":t} if t is not None else {})} for p,v,t in checks]})
    c=config(("one20-80","one20-100","one20-120","two20"))
    add("known-constant-volatility",c,"Known sigma0.2 gives w1=0.04,w2=0.08. Independent80digit quotes, then quote producer for immutable input only.",
        [("accepted",True,None),("curve.knots.0.totalVariance",0.04,2e-9),("curve.knots.1.totalVariance",0.08,2e-9),("solver.merges",0,None)])
    c=config(("one20-100",))
    c["queries"]=[query("half","2025-07-02","0.498630136986"),query("expiry","2025-01-01","0")]
    add("sparse-tenor-with-zero-anchor",c,"A single w(1)=0.04 and zero-time anchor give constant sigma0.2 on(0,1]; expiry has no annualized IV.",
        [("accepted",True,None),("queryResults.0.annualizedVolatility",0.2,2e-9),("queryResults.1.annualizedVolatility",None,None),("holdout.status","not_run",None)])
    c=config(("one40","two10"))
    add("inconsistent-term-market-rejected",c,"Monotonicity pools known variances0.16 and0.02 to0.09. Large price residuals fail the predeclared0.0001 gate; retain only candidate curve.",
        [("accepted",False,None),("curve",None,None),("candidateCurve.knots.0.totalVariance",0.09,2e-9),("candidateCurve.knots.1.totalVariance",0.09,2e-9),("solver.merges",1,None),("requiredDiagnostics.absolutePriceResidual",False,None)])
    c=config(("one40","two10"));c["observationWeights"][0]["weight"]="3"
    add("unequal-weight-pool",c,"Weighted convex projection is(3*0.16+0.02)/4=0.125 at both tenors, independent of the fitter.",
        [("candidateCurve.knots.0.totalVariance",0.125,2e-9),("candidateCurve.knots.1.totalVariance",0.125,2e-9),("accepted",False,None)])
    c=config(("one40","two10"));c["maxMerges"]=0
    add("bounded-merge-failure",c,"An initial ordering violation requires a pool; zero permitted merges must fail without a usable curve.",
        [("computationStatus","failed_iteration_limit",None),("curve",None,None),("candidateCurve",None,None),("solver.converged",False,None)])
    c=config();c["maximumTotalVariance"]="0.05";c["maximumWeightedVarianceRMSE"]="0.1";c["maximumAbsolutePriceResidual"]="100"
    add("binding-upper-variance",c,"Known0.04,0.08 with cap0.05 projects to0.04,0.05. Parameter bound is active; broad preregistered fixture thresholds do not hide that bias.",
        [("accepted",True,None),("curve.knots.1.totalVariance",0.05,1e-15),("curve.knots.1.upperBoundActive",True,None)])
    c=config();c["maximumTotalVariance"]="0";c["maximumWeightedVarianceRMSE"]="1";c["maximumAbsolutePriceResidual"]="100"
    add("zero-variance-bound",c,"A zero variance cap is an explicit deterministic intrinsic-value model; all fitted variances and parameter responses are0.",
        [("accepted",True,None),("curve.knots.0.totalVariance",0.0,None),("curve.knots.1.totalVariance",0.0,None)])
    c=config(("one20-100","two30"));c["queries"]=[query("between","2026-07-02","1.498630136986")]
    add("linear-variance-not-linear-volatility",c,"At T=547/365, interpolate w between0.04 and0.18: w=1002/9125. Annual sigma=sqrt(1002/13675), not a linear volatility average.",
        [("accepted",True,None),("queryResults.0.totalVariance",float(Fraction(1002,9125)),2e-9),("queryResults.0.annualizedVolatility",(1002/13675)**0.5,2e-9)])
    c=config();c["queries"]=[query("late","2028-01-01","3"),query("outside-strike","2026-01-01","1","150")]
    add("no-extrapolation",c,"T3 lies beyond the last T2 knot; K/F1.5 lies outside represented[0.8,1.2]. Preserve unavailable query results.",
        [("accepted",True,None),("queryResults.0.status","unavailable_outside_representation",None),("queryResults.1.price",None,None)])
    c=config(("one20-100","two20","holdout20"));c["observationWeights"][2]["role"]="holdout";c["requireHoldout"]=True
    add("frozen-heldout-quote",c,"Hold out the intermediate547/365 quote before fitting; known constant sigma0.2 makes its independent price agree within declared inversion tolerances.",
        [("accepted",True,None),("holdout.comparedQuotes",1,None),("holdout.weightedPriceRMSE",0.0,2e-8)])
    c=config(("one20-100","two20","three20"));c["observationWeights"][2]["role"]="holdout";c["requireHoldout"]=True
    add("heldout-beyond-horizon",c,"A required T3 holdout cannot be priced from a no-extrapolation T2 curve. Report inconclusive coverage and reject acceptance.",
        [("accepted",False,None),("requiredDiagnostics.requiredHoldout",False,None),("holdout.weightedPriceRMSE",None,None)])
    c=config();c["requireHoldout"]=True
    add("required-holdout-absent",c,"No held-out observation is supplied. Required coverage cannot be replaced by zero error.",
        [("accepted",False,None),("holdout.status","not_run",None),("requiredDiagnostics.requiredHoldout",False,None)])
    oracle=json.loads((FOLDER/"black-curve-independent-2026-12-03.json").read_text())
    q=quote_input(("one20-100",));q["quotes"]=[]
    template=quote_base()["quotes"][0]
    for side in oracle["noisyATMSides"]:
        q["quotes"].append({**template,"id":"noisy-"+side["optionType"],"optionType":side["optionType"],"bid":side["bid"],"ask":side["ask"]})
    c=config();c["quoteArtifact"]=quote_iv(q);c["observationWeights"]=[{"quoteId":row["id"],"weight":"1","role":"calibration"} for row in q["quotes"]]
    c["maximumAbsolutePriceResidual"]="0.05";c["maximumWeightedVarianceRMSE"]="0.01"
    add("noisy-within-spreads",c,"Noisy ATM call/put midpoints differ by0.02 inside supplied spreads. Independent analytical erf inverse gives each sigma; weighted variance is their squared mean.",
        [("accepted",True,None),("curve.knots.0.totalVariance",float(oracle["noisyWeightedVariance80Digits"]),2e-9)])
    q=quote_input(("one20-80","one20-100","one20-120"))
    for row,value in zip(q["quotes"],("25","15","1")):row["bid"]=row["ask"]=value
    c=config();c["quoteArtifact"]=quote_iv(q);c["observationWeights"]=[{"quoteId":row["id"],"weight":"1","role":"calibration"} for row in q["quotes"]]
    c["maximumAbsolutePriceResidual"]="100";c["maximumWeightedVarianceRMSE"]="100"
    add("inconsistent-strike-market",c,"Midpoint call slopes on strikes80,100,120 are-0.5 then-0.7, violating convexity. A smooth fitted candidate cannot erase the required input-grid failure.",
        [("accepted",False,None),("requiredDiagnostics.inputMidpointStrikeGrids",False,None),("curve",None,None)])
    q=quote_input(("one20-100",));q["quotes"][0].update(bid="9",ask="8")
    c=config();c["quoteArtifact"]=quote_iv(q);c["observationWeights"]=[]
    add("input-exclusion-preserved",c,"A crossed source quote cannot become accepted calibration data.",
        [("computationStatus","unavailable_quote_exclusions",None),("exclusions.0.code","CROSSED_QUOTE",None),("curve",None,None)])
    c=config(("one40","two10"));c["maximumWeightedVarianceRMSE"]="1";c["maximumAbsolutePriceResidual"]="100"
    add("pooled-parameter-sensitivity",c,"Each equal-weight pooled observation shifts both knots by half a total-variance bump:1e-6/2=5e-7.",
        [("parameterSensitivity.0.upTotalVarianceDeltas.0",{"numerator":"1","denominator":"2000000"},None),
         ("parameterSensitivity.0.upTotalVarianceDeltas.1",{"numerator":"1","denominator":"2000000"},None)])
    c=config(("one20-100",));c["minimumCalibrationQuotes"]=2
    add("insufficient-data",c,"One calibration observation cannot satisfy the predeclared minimum2.",
        [("computationStatus","unavailable_insufficient_calibration_quotes",None),("curve",None,None)])
    c=config();c["requestedAssurance"]="proof_required"
    add("unsupported-proof",c,"No complete calibration/grid-consistency proof relation exists.",[("computationStatus","blocked",None),("code","UNSUPPORTED_CAPABILITY",None)])
    c=config();c["diagnosticMoneyness"]=["999999.999999999998","999999.999999999999","1000000"]
    add("diagnostic-grid-binary64-collapse",c,"Distinct exact decimal grid values that become the same binary64 value cannot support divided-difference diagnostics. Reject before division.",
        [("errorCode","DIAGNOSTIC_GRID_PRECISION",None),("field","diagnosticMoneyness",None)])
    return rows
