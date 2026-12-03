"""Frozen independent analytical/high-precision references and controlled failures."""
from copy import deepcopy
import json
from pathlib import Path

FOLDER = Path(__file__).with_name("reference_studies")


def base():
    return {"currency":"USD","minorDigits":2,"underlyingId":"synthetic-forward-A","valuationDate":"2025-01-01",
            "pricingConvention":"european_black76_forward","volatilityUnit":"annualized_decimal","dayCount":"ACT/365F",
            "solver":{"maxVolatility":"5","priceTolerance":"0.0000000001","volatilityTolerance":"0.0000000001",
                      "minimumVega":"0.000000001","maxIterations":128,"parityTolerance":"0.0000000001"},
            "quotes":[{"id":"quote-a","sourceId":"synthetic-analytical-reference-v1","contractType":"european_forward_option",
                       "expiryDate":"2026-01-01","yearFraction":"1","strike":"100","optionType":"call",
                       "forward":"100","discountFactor":"1","bid":"7.965567455406","ask":"7.965567455406"}],
            "requestedAssurance":"none"}


def cases():
    result = []
    def add(key, c, reference, checks):
        result.append({"id":key,"input":c,"reference":reference,
                       "checks":[{"path":p,"expected":v,**({"absoluteTolerance":t} if t is not None else {})} for p,v,t in checks]})
    oracle = json.loads((FOLDER/"black76-independent-2026-12-03.json").read_text())
    for row in oracle["cases"]:
        c = base(); q = c["quotes"][0]
        for key in ("forward","strike","discountFactor","yearFraction","optionType"):
            q[key] = row[key]
        q["bid"] = q["ask"] = row["quotePrice12Decimals"]
        q["expiryDate"] = "2027-01-01" if row["yearFraction"] == "2" else "2026-01-01"
        add("independent-"+row["id"],c,"mpmath1.3.0/80digits: analytical lognormal expectation; first6also direct payoff quadrature. Inputs are known volatility, never model-produced expected prices.",
            [("acceptedCount",1,None),("quotes.0.impliedVolatility",float(row["volatility"]),2e-9),
             ("quotes.0.reconstructedPrice",float(row["price80Digits"]),2e-9),
             ("quotes.0.vegaPerAnnualizedVolatility",float(row["vega80Digits"]),2e-7)])
    c = base(); c["quotes"].append({**c["quotes"][0],"id":"put-a","optionType":"put"})
    add("matched-call-put",c,"At F=K, C-P=0. Equal call/put bids/asks admit the same known annual volatility.",[("acceptedCount",2,None),("parityChecks.0.matched",True,None),("parityChecks.0.midpointResidual",0.0,None)])
    c = base(); c["quotes"][0]["bid"]=c["quotes"][0]["ask"]="8"
    c["quotes"].append({**c["quotes"][0],"id":"put-a","optionType":"put","bid":"10","ask":"10"})
    add("failed-call-put-spread",c,"At F=K, required C-P=0 is outside the executable interval[-2,-2]. Preserve both exclusions.",[("acceptedCount",0,None),("parityChecks.0.matched",False,None),("quotes.0.status","put_call_spread_parity_failed",None)])
    c = base(); c["quotes"][0].update(bid="5",ask="15")
    c["quotes"].append({**c["quotes"][0],"id":"put-a","optionType":"put","bid":"6","ask":"12"})
    add("spread-parity-not-midpoint-equality",c,"Required0 is inside spread difference[-7,9], although midpoint C-P=1. Do not invent a midpoint equality violation.",[("acceptedCount",2,None),("parityChecks.0.matched",True,None),("parityChecks.0.midpointResidual",1.0,None)])
    c = base(); c["quotes"][0].update(bid="9",ask="8")
    add("crossed",c,"Bid9 exceeds ask8.",[("quotes.0.code","CROSSED_QUOTE",None),("acceptedCount",0,None)])
    c = base(); c["quotes"][0]["contractType"]="american"
    add("unsupported-contract",c,"The forward Black European convention does not price early exercise.",[("quotes.0.code","UNSUPPORTED_CONTRACT",None)])
    c = base(); c["quotes"][0].update(strike="80",bid="19",ask="19")
    add("ask-below-intrinsic",c,"D(F-K)=20; an ask19 violates the executable lower bound.",[("quotes.0.code","ASK_BELOW_INTRINSIC_BOUND",None)])
    c = base(); c["quotes"][0].update(bid="101",ask="102")
    add("bid-above-upper",c,"A European call cannot exceed D*F=100; bid101 violates the executable upper bound.",[("quotes.0.code","BID_ABOVE_UPPER_BOUND",None)])
    c = base(); c["quotes"][0].update(expiryDate="2025-01-01",yearFraction="0",bid="0",ask="0")
    add("expiry",c,"At expiry, intrinsic0 is independent of volatility; volatility is not identifiable.",[("quotes.0.status","expired_no_identifiable_volatility",None),("quotes.0.impliedVolatility",None,None)])
    c = base(); c["quotes"][0].update(expiryDate="2025-01-01",yearFraction="0",bid="1",ask="1")
    add("expiry-price-mismatch",c,"An ATM expired option has intrinsic0; midpoint1 is not an expiry-consistent price.",[("quotes.0.status","expired_price_mismatch",None)])
    c = base(); c["quotes"][0].update(bid="0",ask="0")
    add("zero-vol-atm",c,"The ATM zero-vol limit price is0; the right derivative in annual volatility is D*F*sqrt(T)/sqrt(2pi), not0.",[("quotes.0.impliedVolatility",0.0,None),("quotes.0.status","zero_volatility_boundary",None),("acceptedCount",1,None)])
    c = base(); c["quotes"][0].update(strike="120",bid="0",ask="0")
    add("zero-vol-unidentifiable-tail",c,"A zero-price OTM quote has zero local vega and cannot identify a useful volatility at the price resolution.",[("quotes.0.impliedVolatility",None,None),("quotes.0.candidateImpliedVolatility",0.0,None),("quotes.0.illConditioned",True,None)])
    c = base(); c["quotes"][0].update(bid="100",ask="100")
    add("upper-bound-no-finite-iv",c,"The upper call bound D*F=100 is approached only as sigma tends to infinity for T>0,K>0.",[("quotes.0.status","no_finite_implied_volatility",None),("quotes.0.impliedVolatility",None,None)])
    c = base(); c["quotes"][0].update(bid="99.999999999999",ask="99.999999999999")
    add("near-upper-unidentifiable",c,"The quote is finite but within price tolerance of the upper bound; do not falsely claim there is mathematically no finite root.",[("quotes.0.status","upper_boundary_unidentifiable",None)])
    c = base(); c["solver"]["maxVolatility"]="0.1"
    add("root-outside-bracket",c,"The known sigma0.2 quote lies above the price at the configured maximum sigma0.1.",[("quotes.0.status","outside_solver_volatility_bracket",None),("quotes.0.impliedVolatility",None,None)])
    c = base(); c["solver"]["maxIterations"]=1
    add("bounded-nonconvergence",c,"One bisection step starts at(0+5)/2=2.5; it cannot establish the configured price and volatility tolerances. Retain the failed candidate.",[("quotes.0.status","iteration_limit",None),("quotes.0.candidateImpliedVolatility",2.5,None),("quotes.0.acceptedForCalibration",False,None)])
    c = base(); c["solver"]["minimumVega"]="100"
    add("declared-conditioning-threshold",c,"ATM vega is approximately39.894, below the caller's declared threshold100. A numerical root is retained as a candidate, not accepted.",[("quotes.0.status","ill_conditioned",None),("quotes.0.impliedVolatility",None,None),("quotes.0.solver.converged",True,None)])
    c = base(); c["quotes"][0]["expiryDate"]="2025-02-30"
    add("invalid-calendar",c,"February30 is not a calendar date.",[("quotes.0.code","INVALID_DATE",None)])
    c = base(); c["quotes"][0]["yearFraction"]="2"
    add("inconsistent-day-count",c,"2025-01-01 to2026-01-01 is365/365=1, not2 under ACT/365F.",[("quotes.0.code","DAY_COUNT_MISMATCH",None)])
    c = base(); c["quotes"][0].update(expiryDate="2025-01-01",yearFraction="-0.000000000001",bid="0",ask="0")
    add("negative-year-fraction-at-expiry",c,"A supplied year fraction must be nonnegative even when its absolute mismatch lies within the numerical comparison tolerance.",[("quotes.0.code","DAY_COUNT_MISMATCH",None)])
    inverse = json.loads((FOLDER/"atm-inverse-independent-2026-12-03.json").read_text())
    leap = next(row for row in inverse["cases"] if row["id"] == "leap-one-day")
    c = base(); c["valuationDate"]="2028-02-28"; c["quotes"][0].update(expiryDate="2028-02-29",yearFraction="0.002739726027",bid="0.4",ask="0.4")
    add("leap-one-day-analytical-inverse",c,leap["formula"],[("quotes.0.yearFractionExact",{"numerator":"1","denominator":"365"},None),("quotes.0.impliedVolatility",float(leap["impliedVolatility80Digits"]),2e-9)])
    c = base(); c["requestedAssurance"]="proof_required"
    add("proof-required",c,"No supported complete quote/IV proof relation exists.",[("computationStatus","blocked",None),("code","UNSUPPORTED_CAPABILITY",None)])
    return result
