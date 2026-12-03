"""Bounded flat-strike Black term variance; weighted isotonic calibration."""
from copy import deepcopy
from fractions import Fraction as F
import math
from time import perf_counter

from .quote_iv import VERSION as QUOTE_VERSION, artifact_digest, black_forward_price, quote_iv
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = "black-term-variance-1.0.0"


def _verified_quote_artifact(artifact):
    if not isinstance(artifact, dict) or artifact.get("modelVersion") != QUOTE_VERSION or artifact.get("artifactType") != "validated_european_forward_quote_iv":
        raise NumericalError("QUOTE_ARTIFACT_VERSION", "quoteArtifact")
    try:
        body = {key:value for key,value in artifact.items() if key != "artifactSha256"}
        if artifact_digest(body) != artifact.get("artifactSha256"):
            raise NumericalError("QUOTE_ARTIFACT_DIGEST", "quoteArtifact")
        replay = quote_iv(artifact["input"])
    except (KeyError, TypeError, ValueError) as error:
        if isinstance(error, NumericalError):
            raise
        raise NumericalError("INVALID_QUOTE_ARTIFACT", "quoteArtifact") from error
    solver = artifact["input"]["solver"]
    price_tolerance = float(decimal(solver["priceTolerance"], "priceTolerance"))
    vol_tolerance = float(decimal(solver["volatilityTolerance"], "volatilityTolerance"))
    differences = []

    def compare(actual, expected, path):
        if type(actual) is not type(expected):
            raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
        if isinstance(actual, dict):
            if actual.keys() != expected.keys():
                raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
            for key in actual:
                compare(actual[key], expected[key], path+"."+key)
        elif isinstance(actual, list):
            if len(actual) != len(expected):
                raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
            for index,(a,b) in enumerate(zip(actual,expected)):
                compare(a,b,path+"."+str(index))
        elif type(actual) is float:
            if not math.isfinite(actual) or not math.isfinite(expected):
                raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
            if "linearizedHalfSpreadVolatility" in path or "vegaPerAnnualizedVolatility" in path:
                tolerance = 1e-10*max(1,abs(actual),abs(expected))
            elif path.endswith("impliedVolatility") or path.endswith("candidateImpliedVolatility") or ".volatilityBracket." in path:
                tolerance = 2*vol_tolerance
            else:
                tolerance = max(2*price_tolerance,1e-12*max(1,abs(actual),abs(expected)))
            if abs(actual-expected) > tolerance:
                raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
            if actual != expected:
                differences.append({"path":path,"archived":actual,"replayed":expected,"difference":actual-expected,"absoluteTolerance":tolerance})
        elif actual != expected:
            raise NumericalError("QUOTE_ARTIFACT_REPLAY_MISMATCH", path)
    compare(body,{key:value for key,value in replay.items() if key != "artifactSha256"},"quoteArtifact")
    return differences


def _pava(targets, weights, cap, maximum_merges):
    blocks, merges = [], 0
    value = lambda block: min(cap,max(F(0),block["weightedTarget"]/block["weight"]))
    for index,(target,weight) in enumerate(zip(targets,weights)):
        blocks.append({"start":index,"end":index,"weight":weight,"weightedTarget":weight*target})
        while len(blocks) > 1 and value(blocks[-2]) > value(blocks[-1]):
            if merges >= maximum_merges:
                return None,blocks,merges
            right,left = blocks.pop(),blocks.pop()
            blocks.append({"start":left["start"],"end":right["end"],"weight":left["weight"]+right["weight"],
                           "weightedTarget":left["weightedTarget"]+right["weightedTarget"]})
            merges += 1
    fitted = [F(0)]*len(targets)
    for block in blocks:
        for index in range(block["start"],block["end"]+1):
            fitted[index] = value(block)
    return fitted,blocks,merges


def _interpolate(times, values, t):
    if t < 0 or t > times[-1]:
        return None
    left_t,left_w = F(0),F(0)
    for right_t,right_w in zip(times,values):
        if t <= right_t:
            return left_w+(right_w-left_w)*(t-left_t)/(right_t-left_t)
        left_t,left_w = right_t,right_w
    return None


def _grid_diagnostics(points,tolerance):
    """Prices are normalized by D*F; strikes by F, hence dimensionless checks."""
    bounds = all(max(1-m,0)-tolerance <= price <= 1+tolerance for m,price in points)
    slopes = [(b[1]-a[1])/(b[0]-a[0]) for a,b in zip(points,points[1:])]
    monotone = all(s <= tolerance for s in slopes)
    vertical = all(-1-tolerance <= s <= tolerance for s in slopes)
    convex = all(right-left >= -tolerance for left,right in zip(slopes,slopes[1:]))
    return {"boundsPassed":bounds,"monotonicityPassed":monotone,"verticalSpreadPassed":vertical,"convexityPassed":convex,
            "slopes":slopes,"convexityCheckable":len(points)>=3,"monotonicityCheckable":len(points)>=2,
            "passed":bounds and monotone and vertical and convex}


def black_variance_curve(c):
    started = perf_counter()
    if not isinstance(c,dict):
        raise NumericalError("INPUT_FIELDS","black_variance_curve")
    meta = metadata(c,"GF-M89",VERSION)

    def finish(result):
        result["measuredRuntimeSeconds"] = max(0.0,perf_counter()-started)
        result["runtimeScope"] = "artifact_replay_fit_diagnostics_sensitivity_queries_before_final_digest_serialization"
        result["executionArtifactSha256"] = artifact_digest(result)
        return result

    if c.get("requestedAssurance") == "proof_required":
        return finish(blocked(meta))
    fields(c,"modelPolicy quoteArtifact observationWeights minimumCalibrationQuotes requireHoldout maximumTotalVariance maxMerges maximumWeightedVarianceRMSE maximumAbsolutePriceResidual diagnosticMoneyness diagnosticTolerance sensitivityBump queries requestedAssurance","black_variance_curve")
    if c["modelPolicy"] != "flat_strike_black_total_variance":
        raise NumericalError("UNSUPPORTED_TERM_MODEL","modelPolicy")
    differences = _verified_quote_artifact(c["quoteArtifact"])
    artifact = c["quoteArtifact"]
    if type(c["requireHoldout"]) is not bool:
        raise NumericalError("INVALID_BOOLEAN","requireHoldout")
    minimum = integer(c["minimumCalibrationQuotes"],1,64,"minimumCalibrationQuotes")
    maximum_merges = integer(c["maxMerges"],0,15,"maxMerges")
    cap = decimal(c["maximumTotalVariance"],"maximumTotalVariance")
    max_rmse = decimal(c["maximumWeightedVarianceRMSE"],"maximumWeightedVarianceRMSE")
    max_price = decimal(c["maximumAbsolutePriceResidual"],"maximumAbsolutePriceResidual")
    tolerance = float(decimal(c["diagnosticTolerance"],"diagnosticTolerance"))
    bump = decimal(c["sensitivityBump"],"sensitivityBump")
    if not 0 <= cap <= 100 or not 0 <= max_rmse <= 100 or max_price < 0 or not 1e-12 <= tolerance <= 1e-6 or not F(1,10**12) <= bump <= F(1,100):
        raise NumericalError("FIT_CONFIGURATION","bounds/tolerances")
    if not isinstance(c["diagnosticMoneyness"],list) or not 3 <= len(c["diagnosticMoneyness"]) <= 21:
        raise NumericalError("DIAGNOSTIC_GRID","diagnosticMoneyness")
    grid = [decimal(x,"diagnosticMoneyness") for x in c["diagnosticMoneyness"]]
    if grid[0] <= 0 or any(a>=b for a,b in zip(grid,grid[1:])):
        raise NumericalError("DIAGNOSTIC_GRID","diagnosticMoneyness")
    if any(float(a)>=float(b) for a,b in zip(grid,grid[1:])):
        raise NumericalError("DIAGNOSTIC_GRID_PRECISION","diagnosticMoneyness")
    if not isinstance(c["queries"],list) or len(c["queries"]) > 32:
        raise NumericalError("QUERY_LIMIT","queries")
    result = {**meta,"currency":artifact["currency"],"minorDigits":artifact["minorDigits"],"underlyingId":artifact["underlyingId"],
              "valuationDate":artifact["valuationDate"],"priceUnit":artifact["priceUnit"],"volatilityUnit":"annualized_decimal",
              "dayCount":artifact["dayCount"],"pricingConvention":artifact["pricingConvention"],"minorDigitsPolicy":artifact["minorDigitsPolicy"],
              "totalVarianceUnit":"annualized_decimal_volatility_squared_times_ACT365F_years",
              "sourceQuoteArtifactSha256":artifact["artifactSha256"],"quoteArtifactReplayDifferences":differences,
              "interpolationPolicy":"linear_total_variance_from_zero_anchor","extrapolationPolicy":"unavailable_outside_time_or_represented_moneyness",
              "strikePolicy":"flat_volatility_at_each_time_within_represented_moneyness","representedMoneyness":[str(grid[0]),str(grid[-1])],
              "parameterUncertainty":{"status":"not_run","reason":"no_sampling_error_model; finite_bump_sensitivity_is_not_a_confidence_interval"},
              "curve":None,"candidateCurve":None,"accepted":False,"quoteResiduals":[],"queryResults":[]}
    excluded = [{"id":q["id"],"status":q["status"],**{key:q[key] for key in ("code","field") if key in q}} for q in artifact["quotes"] if not q["acceptedForCalibration"]]
    if excluded:
        return finish({**result,"computationStatus":"unavailable_quote_exclusions","exclusions":excluded,"requiredDiagnostics":{"allQuotesValidated":False}})
    quotes = {q["id"]:q for q in artifact["quotes"]}
    if not isinstance(c["observationWeights"],list) or len(c["observationWeights"]) != len(quotes):
        raise NumericalError("WEIGHT_COVERAGE","observationWeights")
    specifications = {}
    for entry in c["observationWeights"]:
        fields(entry,"quoteId weight role","observationWeights")
        key = identity(entry["quoteId"],"quoteId")
        weight = decimal(entry["weight"],"weight")
        if key not in quotes or key in specifications or weight <= 0 or entry["role"] not in ("calibration","holdout"):
            raise NumericalError("WEIGHT_CONTEXT","observationWeights")
        specifications[key] = {"weight":weight,"role":entry["role"]}
    calibration = [q for key,q in quotes.items() if specifications[key]["role"] == "calibration"]
    holdout = [q for key,q in quotes.items() if specifications[key]["role"] == "holdout"]
    result["dataCoverage"]={"calibrationQuotes":len(calibration),"holdoutQuotes":len(holdout),"minimumCalibrationQuotes":minimum}
    if len(calibration) < minimum:
        return finish({**result,"computationStatus":"unavailable_insufficient_calibration_quotes","requiredDiagnostics":{"minimumCalibrationQuotes":False}})
    expiries = sorted({q["expiryDate"] for q in calibration})
    if len(expiries) > 16:
        raise NumericalError("TENOR_LIMIT","calibration")
    tenor_index = {expiry:i for i,expiry in enumerate(expiries)}
    times = [F(next(q for q in calibration if q["expiryDate"]==expiry)["yearFractionExact"]["numerator"])/F(next(q for q in calibration if q["expiryDate"]==expiry)["yearFractionExact"]["denominator"]) for expiry in expiries]
    if any(t<=0 for t in times):
        raise NumericalError("NONPOSITIVE_CALIBRATION_TIME","quoteArtifact")
    weights,weighted_targets = [F(0)]*len(times),[F(0)]*len(times)
    targets_by_quote = {}
    raw = {q["id"]:q for q in artifact["input"]["quotes"]}
    for key,q in quotes.items():
        m = decimal(raw[key]["strike"],"strike")/decimal(raw[key]["forward"],"forward")
        if not grid[0] <= m <= grid[-1] or q["forward"]*float(grid[-1]) > 1_000_000:
            raise NumericalError("GRID_DOES_NOT_COVER_MARKET","diagnosticMoneyness")
        t = F(q["yearFractionExact"]["numerator"])/F(q["yearFractionExact"]["denominator"])
        targets_by_quote[key] = F(str(q["impliedVolatility"]))**2*t
        if specifications[key]["role"] == "calibration":
            i,weight = tenor_index[q["expiryDate"]],specifications[key]["weight"]
            weights[i] += weight; weighted_targets[i] += weight*targets_by_quote[key]
    targets = [total/weight for total,weight in zip(weighted_targets,weights)]
    fitted,blocks,merges = _pava(targets,weights,cap,maximum_merges)
    solver = {"method":"bounded_weighted_PAVA","initialization":"per_tenor_unconstrained_weighted_total_variance_mean",
              "merges":merges,"maximumMerges":maximum_merges,"converged":fitted is not None,
              "parameterBounds":{"lowerTotalVariance":"0","upperTotalVariance":str(cap)},
              "initialTargets":[ratio(x) for x in targets],
              "blocks":[{"firstTenor":b["start"],"lastTenor":b["end"],"weight":ratio(b["weight"]),"unconstrainedMean":ratio(b["weightedTarget"]/b["weight"])} for b in blocks]}
    result["solver"] = solver
    if fitted is None:
        return finish({**result,"computationStatus":"failed_iteration_limit","requiredDiagnostics":{"solverConverged":False}})
    objective = sum((specifications[q["id"]]["weight"]*(fitted[tenor_index[q["expiryDate"]]]-targets_by_quote[q["id"]])**2 for q in calibration),F(0))
    total_weight = sum(weights,F(0))
    variance_rmse = math.sqrt(float(objective/total_weight))
    definition = {"modelVersion":VERSION,"sourceQuoteArtifactSha256":artifact["artifactSha256"],
                  "currency":artifact["currency"],"minorDigits":artifact["minorDigits"],"minorDigitsPolicy":artifact["minorDigitsPolicy"],
                  "underlyingId":artifact["underlyingId"],"valuationDate":artifact["valuationDate"],"dayCount":artifact["dayCount"],"priceUnit":artifact["priceUnit"],
                  "knots":[{"expiryDate":expiry,"yearFractionExact":ratio(t),"totalVarianceExact":ratio(w)} for expiry,t,w in zip(expiries,times,fitted)],
                  "interpolation":result["interpolationPolicy"],"extrapolation":result["extrapolationPolicy"],
                  "representedMoneyness":[str(grid[0]),str(grid[-1])],"strikePolicy":result["strikePolicy"]}
    curve = {"definition":definition,"versionId":artifact_digest(definition),
             "knots":[{"expiryDate":expiry,"yearFraction":float(t),"totalVariance":float(w),"annualizedVolatility":math.sqrt(float(w/t)),
                       "lowerBoundActive":w==0,"upperBoundActive":w==cap} for expiry,t,w in zip(expiries,times,fitted)]}
    curve["artifactSha256"] = artifact_digest(curve)
    result["candidateCurve"] = curve
    residuals,price_errors,held_errors = [],[],[]
    for key,q in quotes.items():
        t = F(q["yearFractionExact"]["numerator"])/F(q["yearFractionExact"]["denominator"])
        w = _interpolate(times,fitted,t)
        row = {"id":key,"role":specifications[key]["role"],"weight":ratio(specifications[key]["weight"]),"observedTotalVariance":float(targets_by_quote[key])}
        if w is None:
            row.update(status="outside_calibrated_horizon",fittedPrice=None,priceResidual=None,totalVarianceResidual=None)
        else:
            vol = math.sqrt(float(w/t))
            price = black_forward_price(q["forward"],q["strike"],q["discountFactor"],q["yearFraction"],vol,q["optionType"])
            error = price-q["mid"]
            row.update(status="computed",fittedTotalVariance=float(w),fittedPrice=price,priceResidual=error,totalVarianceResidual=float(w-targets_by_quote[key]))
            (price_errors if row["role"]=="calibration" else held_errors).append((specifications[key]["weight"],error))
        residuals.append(row)
    weighted_rmse = lambda rows: math.sqrt(sum(float(weight)*error*error for weight,error in rows)/sum(float(weight) for weight,_ in rows)) if rows else None
    held_status = "not_run" if not holdout else "passed_numerical_comparison" if len(held_errors)==len(holdout) else "inconclusive_outside_calibrated_horizon"
    maximum_error = max((abs(error) for _,error in [*price_errors,*held_errors]),default=0)
    result.update(quoteResiduals=residuals,objectiveExact=ratio(objective),objectiveUnit="supplied_weight_times_squared_total_variance_residual",
                  weightedTotalVarianceRMSE=variance_rmse,weightedPriceRMSE=weighted_rmse(price_errors),maximumAbsolutePriceResidual=maximum_error,
                  holdout={"status":held_status,"quotes":len(holdout),"comparedQuotes":len(held_errors),"weightedPriceRMSE":weighted_rmse(held_errors)})
    model_grids,normalized_calls = [],[]
    for expiry,t,w in zip(expiries,times,fitted):
        market = next(q for q in calibration if q["expiryDate"]==expiry)
        vol = math.sqrt(float(w/t))
        points = [(float(m),black_forward_price(market["forward"],market["forward"]*float(m),market["discountFactor"],float(t),vol,"call")/(market["discountFactor"]*market["forward"])) for m in grid]
        normalized_calls.append([p for _,p in points])
        model_grids.append({"expiryDate":expiry,"normalizedCalls":[{"moneyness":m,"call":p} for m,p in points],**_grid_diagnostics(points,tolerance)})
    anchored_calls = [[max(1-float(m),0) for m in grid],*normalized_calls]
    calendar = all(later-earlier>=-tolerance for a,b in zip(anchored_calls,anchored_calls[1:]) for earlier,later in zip(a,b))
    input_grids = []
    for expiry in sorted({q["expiryDate"] for q in quotes.values()}):
        by_strike = {}
        exact_strikes=set()
        for q in sorted((q for q in quotes.values() if q["expiryDate"]==expiry),key=lambda q:(q["optionType"]!="call",q["id"])):
            exact_strikes.add(decimal(raw[q["id"]]["strike"],"strike")/decimal(raw[q["id"]]["forward"],"forward"))
            normalized = (q["mid"] if q["optionType"]=="call" else q["mid"]+q["discountFactor"]*(q["forward"]-q["strike"] ))/(q["discountFactor"]*q["forward"])
            by_strike.setdefault(q["strike"]/q["forward"],normalized)
        diagnostic=_grid_diagnostics(sorted(by_strike.items()),tolerance)
        distinct=len(by_strike)==len(exact_strikes)
        diagnostic["passed"]=diagnostic["passed"] and distinct
        input_grids.append({"expiryDate":expiry,"policy":"call_midpoint_preferred_else_put_midpoint_via_parity",
                            "numericDistinctnessPassed":distinct,"declaredUniqueStrikes":len(exact_strikes),"representedUniqueStrikes":len(by_strike),**diagnostic})
    sensitivity = []
    for q in calibration:
        index = tenor_index[q["expiryDate"]]
        item = {"quoteId":q["id"],"bumpTotalVariance":ratio(bump),"status":"computed"}
        for sign,label in ((1,"up"),(-1,"down")):
            perturbed = list(targets)
            new_target = max(F(0),targets_by_quote[q["id"]]+sign*bump)
            perturbed[index] += specifications[q["id"]]["weight"]*(new_target-targets_by_quote[q["id"]])/weights[index]
            changed,_,_ = _pava(perturbed,weights,cap,maximum_merges)
            if changed is None:
                item["status"]="failed_iteration_limit"; item[label+"TotalVarianceDeltas"]=None
            else:
                item[label+"TotalVarianceDeltas"]=[ratio(a-b) for a,b in zip(changed,fitted)]
        sensitivity.append(item)
    result["parameterSensitivity"] = sensitivity
    checks = {"allQuotesValidated":True,"solverConverged":True,
              "varianceBoundsAndMonotonicity":all(0<=x<=cap for x in fitted) and all(a<=b for a,b in zip(fitted,fitted[1:])),
              "weightedVarianceRMSE":variance_rmse<=float(max_rmse),"absolutePriceResidual":maximum_error<=float(max_price),
              "representedStrikeGrids":all(g["passed"] for g in model_grids),"normalizedBlackCalendarGrid":calendar,
              "inputMidpointStrikeGrids":all(g["passed"] for g in input_grids),
              "parameterSensitivity":all(s["status"]=="computed" for s in sensitivity),
              "requiredHoldout":not c["requireHoldout"] or bool(holdout) and len(held_errors)==len(holdout)}
    result.update(requiredDiagnostics=checks,modelGridDiagnostics=model_grids,inputMidpointGridDiagnostics=input_grids,
                  diagnosticTolerance=tolerance,calendarComparisonCount=(len(anchored_calls)-1)*len(grid),
                  observedTenorCalendarCheckable=len(times)>1,
                  normalizedCalendarScope="conditional_Black_model_at_fixed_forward_moneyness_including_zero_anchor_not_general_market_calendar_assurance")
    accepted = all(checks.values())
    result.update(accepted=accepted,curve=curve if accepted else None,
                  computationStatus="computed_provisional" if accepted else "fit_rejected_required_diagnostics")
    valuation,query_ids = day(artifact["valuationDate"],"valuationDate"),set()
    for query in c["queries"]:
        key = query.get("id") if isinstance(query,dict) else None
        try:
            fields(query,"id sourceId expiryDate yearFraction forward discountFactor strike optionType","queries")
            identity(key); identity(query["sourceId"],"sourceId")
            if key in query_ids:
                raise NumericalError("DUPLICATE_QUERY_ID","queries")
            query_ids.add(key)
            t = F((day(query["expiryDate"],"expiryDate")-valuation).days,365)
            supplied = decimal(query["yearFraction"],"yearFraction")
            f,k,d = [float(decimal(query[name],name)) for name in ("forward","strike","discountFactor")]
            if not 0<=t<=50 or not 0<=supplied<=50 or abs(t-supplied)>F(1,10**12) or not 0<f<=1_000_000 or not 0<k<=1_000_000 or not 0<d<=10 or query["optionType"] not in ("call","put"):
                raise NumericalError("QUERY_CONTEXT","queries")
            w = _interpolate(times,fitted,t)
            if w is None or not float(grid[0])<=k/f<=float(grid[-1]):
                result["queryResults"].append({"id":key,"status":"unavailable_outside_representation","price":None,"annualizedVolatility":None})
                continue
            vol = math.sqrt(float(w/t)) if t else 0.0
            price = black_forward_price(f,k,d,float(t),vol,query["optionType"])
            result["queryResults"].append({"id":key,"sourceId":query["sourceId"],"status":"computed" if accepted else "candidate_only_not_accepted",
                                           "yearFractionExact":ratio(t),"totalVariance":float(w),"totalVarianceExact":ratio(w),
                                           "annualizedVolatility":vol if t else None,"price":price})
        except NumericalError as error:
            result["queryResults"].append({"id":key if isinstance(key,str) else None,"status":"invalid_query","code":error.code,"field":error.field,"price":None,"annualizedVolatility":None})
    return finish(result)
