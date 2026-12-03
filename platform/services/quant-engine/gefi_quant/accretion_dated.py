"""Explicit actual-day share-basis analysis; no accounting restatement inferred.

Preserves the accepted forecast and sensitivity contracts. This separate method
uses prospective daily split-adjusted units, rather than silently choosing a
GAAP/IFRS retrospective EPS policy. New cash issuances/repurchases still require
an equity/financing contract and are not implied by a split event.
"""

from fractions import Fraction
import hashlib
import json

from .accretion_forecast import _sensitivity
from .cap_table import _id
from .cash import NumericalError, amount, checked, day, integer
from .debt import _fields
from .discounting import ratio
from .merger_forecast import merger_forecast, _fraction

POLICY = "actual_days_prospective_split_units_no_retrospective_restatement"


def _digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode()).hexdigest()


def accretion_dilution_dated_forecast(c):
    _fields(c,{"forecast","splitEvents","shareTimingPolicy","sourceIdentities"},"datedAccretion")
    if c["shareTimingPolicy"] != POLICY:
        raise NumericalError("SHARE_TIMING_POLICY_REQUIRED","shareTimingPolicy")
    _fields(c["sourceIdentities"],{"transaction","standalone","financing"},"sourceIdentities")
    identities = {key:_id(value) for key,value in c["sourceIdentities"].items()}
    f = c["forecast"]
    forecast = merger_forecast(f)
    if not isinstance(f["periods"],list) or not 1 <= len(f["periods"]) <= 120:
        raise NumericalError("FORECAST_PERIOD_LIMIT","periods")
    for period in f["periods"]:
        if not isinstance(period,dict) or not {"startDate","endExclusive"} <= set(period):
            raise NumericalError("FORECAST_PERIOD_CONTEXT","periods")
    first = day(f["periods"][0]["startDate"],"startDate")
    end = day(f["periods"][-1]["endExclusive"],"endExclusive")
    events = c["splitEvents"]
    if not isinstance(events,list) or len(events)>120:
        raise NumericalError("SPLIT_EVENT_LIMIT","splitEvents")
    splits = {}
    prior = None
    for event in events:
        _fields(event,{"date","numerator","denominator"},"splitEvent")
        date = day(event["date"],"splitDate")
        if not first <= date < end or (prior is not None and date <= prior):
            raise NumericalError("DATED_SPLIT_ORDER_OR_HORIZON","date")
        splits[date] = Fraction(integer(event["numerator"],1,1000000,"splitNumerator"),integer(event["denominator"],1,1000000,"splitDenominator"))
        prior = date
    meta = {
        "model":"GF-M22","modelVersion":"accretion-dated-shares-1.0.0",
        "experimentStatus":"not_run","assurance":"unsupported_complete_workload",
        "currency":forecast["currency"],"minorDigits":forecast["minorDigits"],
        "forecast":forecast,"shareTimingPolicy":POLICY,
        "sourceIdentities":identities,"sourceIdentityStatus":"caller_declared_not_registry_verified",
        "configurationSha256":_digest(c),
        "epsUnit":"currency_minor_per_actual_day_weighted_share",
        "transactionPriceBasis":"original_pre_event_share_basis_price_and_new_units_split_together",
    }
    if forecast["computationStatus"] != "computed_provisional":
        return {**meta,"computationStatus":forecast["computationStatus"],"periods":None}
    original = amount(f["transaction"]["buyer"]["units"])
    newly_issued = _fraction(forecast["closing"]["newUnitsExact"])
    close = day(f["transaction"]["closingDate"],"closingDate")
    rows = []
    factor = Fraction(1)
    for period in forecast["periods"]:
        a,b = day(period["startDate"],"startDate"),day(period["endExclusive"],"endExclusive")
        boundaries = sorted({a,b,*[d for d in splits if a < d < b],*([close] if a < close < b else [])})
        segments = []
        weighted_buyer = weighted_total = Fraction(0)
        for start,stop in zip(boundaries,boundaries[1:]):
            factor *= splits.get(start,Fraction(1))
            buyer = original*factor
            issued = newly_issued*factor if start >= close else Fraction(0)
            days = (stop-start).days
            weighted_buyer += buyer*days/(b-a).days
            weighted_total += (buyer+issued)*days/(b-a).days
            segments.append({"startDate":start.isoformat(),"endExclusive":stop.isoformat(),"days":days,"splitFactor":ratio(factor),"buyerUnits":ratio(buyer),"acquisitionUnits":ratio(issued)})
        income = _fraction(period["reportedNetIncomeExactMinor"])
        standalone = Fraction(int(period["standaloneBuyerNetIncomeMinor"]))/weighted_buyer
        eps = income/weighted_total
        change = eps-standalone
        owned = _fraction(period["ownedPeriodFraction"])
        supplied = amount(period["fullPeriodAfterTaxSynergyMinor"])
        required = supplied+(standalone*weighted_total-income)/owned
        residual = (income+(required-supplied)*owned)/weighted_total-standalone
        rows.append({"startDate":period["startDate"],"endExclusive":period["endExclusive"],"segments":segments,"closingSplitFactor":ratio(factor),"weightedStandaloneBuyerUnits":ratio(weighted_buyer),"weightedAverageUnits":ratio(weighted_total),"standaloneEps":ratio(standalone),"proFormaEps":ratio(eps),"absoluteEpsChange":ratio(change),"relativeChange":ratio(change/standalone) if standalone>0 else None,"relativeChangeStatus":"defined" if standalone>0 else "undefined_zero_baseline" if standalone==0 else "undefined_negative_baseline","breakEvenFullPeriodAfterTaxSynergyMinor":ratio(required),"integerSynergyMinorAtOrAboveBreakEven":str(checked(-(-required.numerator//required.denominator))),"breakEvenEpsResidual":ratio(residual),"breakEvenBasis":"current_period_synergy_only_same_prior_debt_path","breakEvenFundingFeasibility":"not_evaluated_rerun_posted_scenario_required"})
    return {**meta,"computationStatus":"computed_provisional","periods":rows,"shareBasis":"analytical_prospective_units_not_approved_statutory_eps_or_operational_fractional_issuance"}


def accretion_dilution_dated_sensitivity(c):
    _fields(c,{"sensitivity","shareTimingPolicy","sourceIdentities"},"datedSensitivity")
    contexts = []

    def evaluate(candidate):
        result = accretion_dilution_dated_forecast({**candidate,"shareTimingPolicy":c["shareTimingPolicy"],"sourceIdentities":c["sourceIdentities"]})
        f = candidate["forecast"]
        contexts.append({"sourceIdentities":result["sourceIdentities"],"configurationSha256":result["configurationSha256"],"closingDate":f["transaction"]["closingDate"],"reportingGridSha256":_digest([[p["startDate"],p["endExclusive"]] for p in f["periods"]]),"financingTermsSha256":_digest(f["acquisitionDebt"]),"equityFlowPolicy":"splits_only_no_uncontracted_cash_issuance_or_repurchase"})
        return result

    result = _sensitivity(c["sensitivity"],evaluate)
    result["modelVersion"] = "accretion-dated-sensitivity-1.0.0"
    result["scenarioSourceBasis"] = contexts[0]
    if result["cells"] is not None:
        for cell,context in zip(result["cells"],contexts[1:]):
            cell["scenarioSources"] = context
            assert all(context[k]==contexts[0][k] for k in ("sourceIdentities","closingDate","reportingGridSha256","financingTermsSha256"))
    return result
