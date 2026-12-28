"""GF-M08 mortgage projection over a dated market-rate and house-price path (mortgage-hazard-1.1.0).

The loan, hazard form, cash posting and event accounting are those of mortgage-hazard-1.0.0. Two things change:

- the scenario gives one market rate and one house-price index per projected calendar month, in place of a single
  rate and a constant monthly drift. A path that repeats the 1.0.0 scenario returns the 1.0.0 figures exactly;
- a hazard exponent outside +/-1000 is refused as LINEAR_PREDICTOR_RANGE. 1.0.0 raises an untyped decimal.Overflow
  for a large enough exponent. The hazard is not capped: a cap would be a model change that needs an owner.
"""
from datetime import date
from fractions import Fraction as F
import re

from .cash import NumericalError, amount, format_money, integer
from .forecast_common import number, rows, text
from .mortgage_hazard import TERMS, _coefficients, exp, grid, schedule
from .reference_common import blocked, fields, identity, metadata, posted

VERSION = "mortgage-hazard-1.1.0"
MAX_EXPONENT = 1000
FLOWS = ("interest", "scheduledPrincipal", "prepaidPrincipal", "defaultedBalance", "recovery", "loss")


def _month(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", value) or value[:4] == "0000":
        raise NumericalError("INVALID_PERIOD", field)
    return int(value[:4]) * 12 + int(value[5:]) - 1


def _loan(loan):
    fields(loan, "id servicerId vintage currency minorDigits balanceMinor noteRatePercent remainingTermMonths "
                 "loanAgeMonths propertyValueMinor", "loan")
    identity(loan["id"], "loan.id")
    identity(loan["servicerId"], "loan.servicerId")
    if not isinstance(loan["vintage"], str) or not re.fullmatch(r"[0-9]{4}", loan["vintage"]):
        raise NumericalError("INVALID_PERIOD", "loan.vintage")
    format_money("0", loan["currency"], loan["minorDigits"])
    balance = amount(loan["balanceMinor"], "loan.balanceMinor")
    value = amount(loan["propertyValueMinor"], "loan.propertyValueMinor")
    if balance <= 0 or value <= 0:
        raise NumericalError("NONPOSITIVE_DOMAIN", "loan.balanceMinor/propertyValueMinor")
    return (balance, value, number(loan["noteRatePercent"], "loan.noteRatePercent", 0, 30),
            integer(loan["remainingTermMonths"], 1, 480, "loan.remainingTermMonths"),
            integer(loan["loanAgeMonths"], 0, 480, "loan.loanAgeMonths"))


def _path(scenario, horizon):
    """[(calendar month, market rate, house-price ratio to the base)], one row per projected month."""
    fields(scenario, "id sourceId asOfDate baseHousePriceIndex lossSeverity months", "scenario")
    identity(scenario["id"], "scenario.id")
    identity(scenario["sourceId"], "scenario.sourceId")
    try:
        as_of = date.fromisoformat(scenario["asOfDate"])
        if as_of.isoformat() != scenario["asOfDate"]:
            raise ValueError
    except (TypeError, ValueError) as error:
        raise NumericalError("INVALID_DATE", "scenario.asOfDate") from error
    base = number(scenario["baseHousePriceIndex"], "scenario.baseHousePriceIndex", 0, 1_000_000)
    if base == 0:
        raise NumericalError("NONPOSITIVE_DOMAIN", "scenario.baseHousePriceIndex")
    severity = number(scenario["lossSeverity"], "scenario.lossSeverity", 0, 1)
    supplied = rows(scenario["months"], "scenario.months", 480, 1)
    if len(supplied) != horizon:
        raise NumericalError("PATH_LENGTH", "scenario.months")
    expected, path = as_of.year * 12 + as_of.month, []
    for i, row in enumerate(supplied):
        at = f"scenario.months.{i}"
        fields(row, "month marketRatePercent housePriceIndex", at)
        # Month 1 is the calendar month after the balance date: no gap, repeat, reordering or already elapsed month.
        if _month(row["month"], at + ".month") != expected + i:
            raise NumericalError("PATH_MONTHS", at + ".month")
        index = number(row["housePriceIndex"], at + ".housePriceIndex", 0, 1_000_000)
        if index == 0:
            raise NumericalError("NONPOSITIVE_DOMAIN", at + ".housePriceIndex")
        path.append((row["month"], number(row["marketRatePercent"], at + ".marketRatePercent", -15, 40), index / base))
    return path, severity


def _odds(coefficients, x, field):
    z = sum(coefficients[k] * x[k] for k in TERMS)
    if abs(z) > MAX_EXPONENT:
        raise NumericalError("LINEAR_PREDICTOR_RANGE", field)
    return exp(z)


def project_mortgage_path(c):
    fields(c, "loan model scenario horizonMonths requestedAssurance", "mortgage")
    meta = metadata(c, "GF-M08", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    loan, scenario = c["loan"], c["scenario"]
    balance, value, note, term, age = _loan(loan)
    fields(c["model"], "id version default prepay", "model")
    identity(c["model"]["id"], "model.id")
    identity(c["model"]["version"], "model.version")
    default, prepay = (_coefficients(c["model"][k], f"model.{k}") for k in ("default", "prepay"))
    horizon = integer(c["horizonMonths"], 1, 480, "horizonMonths")
    if horizon > term:
        raise NumericalError("HORIZON_BEYOND_TERM", "horizonMonths")
    path, severity = _path(scenario, horizon)

    payment, balances, interest = schedule(balance, note / 1200, term)
    survival, defaulted, prepaid = F(1), F(0), F(0)
    periods, totals = [], dict.fromkeys(FLOWS, F(0))
    for t, (month, market, house_ratio) in enumerate(path, 1):
        opening, closing = balances[t - 1], balances[t]
        house = posted(value * house_ratio)
        if house <= 0:
            raise NumericalError("NONPOSITIVE_DOMAIN", f"period.{t}.propertyValue")
        x = {"intercept": F(1), "age": F(age + t), "ltv": F(opening, house), "incentive": note - market}
        d_odds, p_odds = _odds(default, x, f"period.{t}.default"), _odds(prepay, x, f"period.{t}.prepay")
        d_hazard, p_hazard = d_odds / (1 + d_odds + p_odds), p_odds / (1 + d_odds + p_odds)
        d, p = grid(survival * d_hazard), grid(survival * p_hazard)
        after = survival - d - p
        flows = dict(zip(FLOWS, ((survival - d) * interest[t - 1], after * (opening - closing), p * opening,
                                 d * opening, d * opening * (1 - severity), d * opening * severity)))
        if survival * opening != (after * closing + flows["scheduledPrincipal"] + flows["prepaidPrincipal"]
                                  + flows["defaultedBalance"]):
            raise NumericalError("BALANCE_IDENTITY", f"period.{t}")
        survival, defaulted, prepaid = after, defaulted + d, prepaid + p
        if survival < 0 or survival + defaulted + prepaid != 1:
            raise NumericalError("PROBABILITY_MASS", f"period.{t}")
        for k in FLOWS:
            totals[k] += flows[k]
        periods.append({
            "month": t, "calendarMonth": month, "loanAgeMonths": age + t, "marketRatePercent": text(market),
            "incentivePercentagePoints": text(note - market), "propertyValueMinor": str(house), "ltv": text(x["ltv"]),
            "defaultHazard": text(d_hazard), "prepayHazard": text(p_hazard), "survival": text(survival),
            "cumulativeDefault": text(defaulted), "cumulativePrepay": text(prepaid),
            "expectedSurvivingBalanceMinor": str(posted(survival * closing)),
            "cashFlowsMinor": {k: str(posted(v)) for k, v in flows.items()},
            "investorCashMinor": str(posted(sum(flows[k] for k in FLOWS[:3]) + flows["recovery"]))})
    return {
        **meta, "computationStatus": "completed", "loanId": loan["id"], "servicerId": loan["servicerId"],
        "vintage": loan["vintage"], "currency": loan["currency"],
        "scenario": {"id": scenario["id"], "sourceId": scenario["sourceId"], "asOfDate": scenario["asOfDate"],
                     "firstMonth": path[0][0], "lastMonth": path[-1][0]},
        "scheduledPaymentMinor": str(payment), "periods": periods,
        "terminal": {"survival": text(survival), "cumulativeDefault": text(defaulted), "cumulativePrepay": text(prepaid),
                     "massConserved": True, "survivorsMatured": horizon == term},
        "totalsMinor": {k: str(posted(v)) for k, v in totals.items()},
        "servicingActions": "reviewer_decision_required",
        "limitations": ["hazard coefficients and the scenario path are caller-supplied, not estimated or forecast here",
                        "no recovery lag, modification or cure states",
                        "per-period minor-unit rounding is presentation only; identities are checked on exact values"]}
