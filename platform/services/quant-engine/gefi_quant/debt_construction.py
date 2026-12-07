"""Fixed-rate construction interest with an explicit commitment cap (GF-M48)."""

from .cash import NumericalError, checked, day, format_money, integer
from .debt import year_fraction
from .reference_common import blocked, fields, metadata, nonnegative, posted


VERSION = "debt-construction-capitalization-1.0.0"
LIMITATIONS = [
    "One fixed-rate construction facility. Draws post at period start; current coupon capitalizes at period end.",
    "Excess current coupon is due in cash. Arrears, fees, amortization, covenant decisions and refinancing require separate terms.",
    "The handoff contains opening balances for a separately specified operating debt schedule.",
]


def construction_capitalization(config):
    fields(config, "currency minorDigits openingCashMinor openingPrincipalMinor commitmentMinor annualCouponPpm "
           "dayCount maturityDate periods requestedAssurance", "construction_debt")
    meta = metadata(config, "GF-M48", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    currency, minor_digits = config["currency"], config["minorDigits"]
    format_money("0", currency, minor_digits)
    cash = nonnegative(config["openingCashMinor"], "openingCashMinor")
    principal = nonnegative(config["openingPrincipalMinor"], "openingPrincipalMinor")
    commitment = nonnegative(config["commitmentMinor"], "commitmentMinor")
    if principal > commitment:
        raise NumericalError("COMMITMENT_EXCEEDED", "openingPrincipalMinor")
    coupon = integer(config["annualCouponPpm"], 0, 1_000_000, "annualCouponPpm")
    maturity = day(config["maturityDate"], "maturityDate")
    periods = config["periods"]
    if not isinstance(periods, list) or not 1 <= len(periods) <= 120:
        raise NumericalError("PERIOD_LIMIT", "periods")

    # Validate the entire timeline before calculating a path or returning a partial one.
    terms = []
    previous_end = None
    for period in periods:
        fields(period, "startDate endExclusive constructionCapexMinor sponsorFundingMinor requestedDrawMinor", "period")
        start = day(period["startDate"], "startDate")
        end = day(period["endExclusive"], "endExclusive")
        integer((end - start).days, 1, 366, "periodDays")
        if previous_end is not None and previous_end != start:
            raise NumericalError("NONCONTIGUOUS_PERIODS", "startDate")
        if end >= maturity:
            raise NumericalError("OPERATING_TERM_REQUIRED_AT_MATURITY", "endExclusive")
        terms.append((
            start.isoformat(), end.isoformat(),
            year_fraction(start.isoformat(), end.isoformat(), config["dayCount"]),
            nonnegative(period["constructionCapexMinor"], "constructionCapexMinor"),
            nonnegative(period["sponsorFundingMinor"], "sponsorFundingMinor"),
            nonnegative(period["requestedDrawMinor"], "requestedDrawMinor"),
        ))
        previous_end = end

    rows = []
    for start, end, year, capex, sponsor, requested_draw in terms:
        opening_cash, opening_principal = cash, principal
        draw = min(requested_draw, commitment - opening_principal)
        drawn_principal = opening_principal + draw
        interest = posted(year * (drawn_principal * coupon) / 1_000_000)
        capitalized = min(interest, commitment - drawn_principal)
        principal = drawn_principal + capitalized
        cash_interest = interest - capitalized
        available = checked(opening_cash + sponsor + draw - capex, "cashBeforeInterestMinor")
        paid = min(max(0, available), cash_interest)
        cash = available - paid
        unpaid = cash_interest - paid
        shortfall = checked(max(0, -cash) + unpaid, "fundingShortfallMinor")
        rows.append({
            "startDate": start, "endExclusive": end,
            "openingCashMinor": str(opening_cash), "sponsorFundingMinor": str(sponsor),
            "constructionCapexMinor": str(capex), "drawMinor": str(draw),
            "deniedDrawMinor": str(requested_draw - draw), "closingCashMinor": str(cash),
            "openingPrincipalMinor": str(opening_principal), "accruedInterestMinor": str(interest),
            "capitalizedInterestMinor": str(capitalized), "cashInterestDueMinor": str(cash_interest),
            "cashInterestPaidMinor": str(paid), "unpaidInterestMinor": str(unpaid),
            "closingPrincipalMinor": str(principal), "undrawnCapacityMinor": str(commitment - principal),
            "fundingShortfallMinor": str(shortfall),
            "cashResidualMinor": str(opening_cash + sponsor + draw - capex - paid - cash),
            "principalResidualMinor": str(opening_principal + draw + capitalized - principal),
            "interestResidualMinor": str(interest - capitalized - paid - unpaid),
        })
        if shortfall:
            break

    handoff = None if shortfall else {
        "startDate": end, "openingCashMinor": str(cash), "openingPrincipalMinor": str(principal),
        "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0",
    }
    return {
        **meta, "currency": currency, "minorDigits": minor_digits, "moneyUnit": "integer_minor_units",
        "computationStatus": "blocked" if shortfall else "computed",
        "code": "CONSTRUCTION_FUNDING_REQUIRED" if shortfall else None,
        "periods": rows, "operatingHandoff": handoff,
        "permittedUse": "caller_supplied_contractual_research_analysis", "limitations": LIMITATIONS,
    }
