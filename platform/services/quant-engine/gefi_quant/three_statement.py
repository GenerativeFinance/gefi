"""Three linked statements from working-capital, debt and depreciation schedules. Synthetic reference (#1542).

Each balance-sheet line comes from its own schedule and cash comes from the cash flow statement, so the balance check
tests the model instead of restating it. There is no balancing figure. Not a registered model or run producer.
"""
from __future__ import annotations

import re

from .cash import NumericalError, amount, checked, integer, round_even

VERSION = "three-statement-reference-1.0.0"
MAX_ITERATIONS = 200
OPENING = ("cashMinor", "receivablesMinor", "inventoryMinor", "ppeMinor", "payablesMinor", "termDebtMinor", "revolverMinor", "paidInCapitalMinor", "retainedEarningsMinor")
SOURCES = ("newDebtMinor", "newEquityMinor", "cashUsedMinor")
USES = ("repayDebtMinor", "assetPurchaseMinor", "feesMinor")
PERIOD = ("id", "revenueMinor", "costOfSalesMinor", "operatingExpenseMinor", "capexMinor", "debtRepaymentMinor")
TERMS = ("monthsPerPeriod", "receivableDays", "inventoryDays", "payableDays", "openingPpePeriods", "assetLifePeriods", "interestBps", "interestBasis", "taxBps",
         "minimumCashMinor", "revolverLimitMinor", "maxIterations")


def _fields(value, keys, field):
    if not isinstance(value, dict) or set(value) != set(keys):
        raise NumericalError("INPUT_FIELDS", field)
    return value


def _money(row, keys, field, signed=()):
    values = {key: amount(row[key], f"{field}.{key}") for key in keys}
    for key, value in values.items():
        if value < 0 and key not in signed:
            raise NumericalError("NEGATIVE_AMOUNT", f"{field}.{key}")
    return values


def _balance(line, where):
    assets = line["cash"] + line["receivables"] + line["inventory"] + line["ppe"]
    claims = line["payables"] + line["term"] + line["revolver"] + line["paidIn"] + line["retained"]
    if assets != claims:
        raise NumericalError("BALANCE_SHEET_BREAK", where)
    return assets


class _Assets:
    """Straight line, by cumulative rounding, so each tranche is written off exactly. Capex depreciates from the next period."""
    def __init__(self):
        self.tranches = []

    def add(self, cost, life):
        if cost:
            self.tranches.append([cost, life, 0])

    def charge(self):
        total = 0
        for tranche in self.tranches:
            cost, life, used = tranche
            if used < life:
                total += round_even(cost * (used + 1), life) - round_even(cost * used, life)
                tranche[2] += 1
        return total


def _interest(terms, term_open, term_close, revolver_open, revolver_close):
    opening, closing = term_open + revolver_open, term_close + revolver_close
    balance = 2 * opening if terms["interestBasis"] == "opening" else opening + closing
    return round_even(balance * terms["interestBps"] * terms["monthsPerPeriod"], 2 * 12 * 10_000)


def three_statements(model):
    """Statements for each period, or a refusal. All money is integer minor units in one currency.

    Interest may depend on the closing revolver, which depends on interest. The loop starts from no drawing and only
    ever rises, so it settles on the smallest consistent drawing; without a settled value there is no result.
    """
    _fields(model, ("modelId", "currency", "minorDigits", "opening", "sources", "uses", "terms", "periods"), "model")
    if not isinstance(model["modelId"], str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}", model["modelId"]):
        raise NumericalError("INVALID_IDENTITY", "modelId")
    if not isinstance(model["currency"], str) or not re.fullmatch("[A-Z]{3}", model["currency"]):
        raise NumericalError("INVALID_CURRENCY", "currency")
    integer(model["minorDigits"], 0, 6, "minorDigits")
    start = _money(_fields(model["opening"], OPENING, "opening"), OPENING, "opening", signed=("retainedEarningsMinor",))
    sources = _money(_fields(model["sources"], SOURCES, "sources"), SOURCES, "sources")
    uses = _money(_fields(model["uses"], USES, "uses"), USES, "uses")
    raw = _fields(model["terms"], TERMS, "terms")
    limits = {"monthsPerPeriod": (1, 12), "receivableDays": (0, 360), "inventoryDays": (0, 360), "payableDays": (0, 360), "openingPpePeriods": (1, 1200),
              "assetLifePeriods": (1, 1200), "interestBps": (0, 1_000_000), "taxBps": (0, 10_000), "maxIterations": (1, MAX_ITERATIONS)}
    terms = {key: integer(raw[key], low, high, f"terms.{key}") for key, (low, high) in limits.items()}
    if raw["interestBasis"] not in ("average", "opening"):
        raise NumericalError("INVALID_INTEREST_BASIS", "terms.interestBasis")
    terms["interestBasis"] = raw["interestBasis"]
    terms |= _money(raw, ("minimumCashMinor", "revolverLimitMinor"), "terms")
    if not isinstance(model["periods"], list) or not 1 <= len(model["periods"]) <= 120:
        raise NumericalError("INPUT_FIELDS", "periods")

    line = {"cash": start["cashMinor"], "receivables": start["receivablesMinor"], "inventory": start["inventoryMinor"], "ppe": start["ppeMinor"], "payables": start["payablesMinor"],
            "term": start["termDebtMinor"], "revolver": start["revolverMinor"], "paidIn": start["paidInCapitalMinor"], "retained": start["retainedEarningsMinor"]}
    _balance(line, "opening")
    if sum(sources.values()) != sum(uses.values()):
        raise NumericalError("SOURCES_USES_BREAK", "sources")
    if uses["repayDebtMinor"] > line["term"] or sources["cashUsedMinor"] > line["cash"]:
        raise NumericalError("SOURCES_USES_UNAVAILABLE", "uses.repayDebtMinor" if uses["repayDebtMinor"] > line["term"] else "sources.cashUsedMinor")
    line |= {"cash": line["cash"] - sources["cashUsedMinor"], "ppe": line["ppe"] + uses["assetPurchaseMinor"], "term": line["term"] + sources["newDebtMinor"] - uses["repayDebtMinor"],
             "paidIn": line["paidIn"] + sources["newEquityMinor"], "retained": line["retained"] - uses["feesMinor"]}
    _balance(line, "transaction")
    assets = _Assets()
    assets.add(start["ppeMinor"], terms["openingPpePeriods"])
    assets.add(uses["assetPurchaseMinor"], terms["assetLifePeriods"])

    def shown(values):
        return {f"{key}Minor": str(checked(value, key)) for key, value in values.items()}

    days, rows, seen, after_transaction = 30 * terms["monthsPerPeriod"], [], set(), dict(line)
    for raw_period in model["periods"]:
        period = _money(_fields(raw_period, PERIOD, "period"), PERIOD[1:], "period")
        name = raw_period["id"]
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,63}", name) or name in seen:
            raise NumericalError("INVALID_IDENTITY", "period.id")
        seen.add(name)
        if period["debtRepaymentMinor"] > line["term"]:
            raise NumericalError("REPAYMENT_EXCEEDS_DEBT", name)
        before, term = line, line["term"] - period["debtRepaymentMinor"]
        depreciation = assets.charge()
        assets.add(period["capexMinor"], terms["assetLifePeriods"])
        receivables = round_even(period["revenueMinor"] * terms["receivableDays"], days)
        inventory = round_even(period["costOfSalesMinor"] * terms["inventoryDays"], days)
        payables = round_even(period["costOfSalesMinor"] * terms["payableDays"], days)
        operating = period["revenueMinor"] - period["costOfSalesMinor"] - period["operatingExpenseMinor"] - depreciation
        working = (receivables - before["receivables"]) + (inventory - before["inventory"]) - (payables - before["payables"])

        def settle(drawn):
            interest = _interest(terms, before["term"], term, before["revolver"], drawn)
            taxable = operating - interest
            tax = round_even(max(0, taxable) * terms["taxBps"], 10_000)
            net = taxable - tax
            cash = before["cash"] + net + depreciation - working - period["capexMinor"] - period["debtRepaymentMinor"] - before["revolver"]
            return interest, tax, net, cash  # cash with the revolver fully repaid

        drawn, iterations = 0, 0
        while True:
            interest, tax, net, cash = settle(drawn)
            needed = max(0, terms["minimumCashMinor"] - cash)
            if needed == drawn:
                break
            iterations += 1
            if iterations >= terms["maxIterations"]:
                raise NumericalError("INTEREST_LOOP_NOT_CONVERGED", name)
            drawn = needed
        if drawn > terms["revolverLimitMinor"]:
            raise NumericalError("REVOLVER_LIMIT_EXCEEDED", name)
        operations, investing = net + depreciation - working, -period["capexMinor"]
        financing = -period["debtRepaymentMinor"] + drawn - before["revolver"]
        line = {"cash": before["cash"] + operations + investing + financing, "receivables": receivables, "inventory": inventory, "ppe": before["ppe"] + period["capexMinor"] - depreciation,
                "payables": payables, "term": term, "revolver": drawn, "paidIn": before["paidIn"], "retained": before["retained"] + net}
        total = _balance(line, name)
        rows.append({
            "id": name,
            "income": shown({"revenue": period["revenueMinor"], "costOfSales": period["costOfSalesMinor"], "operatingExpense": period["operatingExpenseMinor"], "depreciation": depreciation,
                             "operatingProfit": operating, "interest": interest, "tax": tax, "netIncome": net}),
            "cashFlow": shown({"openingCash": before["cash"], "netIncome": net, "depreciation": depreciation, "workingCapital": -working, "operations": operations, "investing": investing,
                               "debtRepayment": -period["debtRepaymentMinor"], "revolver": drawn - before["revolver"], "financing": financing, "closingCash": line["cash"]}),
            "balanceSheet": shown(line) | shown({"totalAssets": total, "totalLiabilitiesAndEquity": line["payables"] + line["term"] + line["revolver"] + line["paidIn"] + line["retained"]}),
            "interestIterations": iterations})
    return {"version": VERSION, "modelId": model["modelId"], "currency": model["currency"], "minorDigits": model["minorDigits"], "sourcesAndUsesMinor": str(sum(uses.values())),
            "opening": shown(after_transaction), "periods": rows,
            "assumptions": ["Tax is paid in the period it is charged; a loss earns no credit and is not carried forward.", "New capital spending is depreciated from the following period.",
                            "A year has 360 days.", "No dividends, leases, deferred tax or foreign currency."]}


def perpetuity_value(next_cash_minor, growth_bps, discount_bps):
    """Terminal value of a growing perpetuity, one period before `next_cash_minor`. For research cases only.

    At or above the discount rate the series has no finite value; the formula would still return a number, so refuse.
    """
    cash = amount(next_cash_minor, "nextCashMinor")
    growth, discount = integer(growth_bps, -9_999, 100_000, "growthBps"), integer(discount_bps, 1, 100_000, "discountBps")
    if cash <= 0:
        raise NumericalError("NON_POSITIVE_AMOUNT", "nextCashMinor")
    if growth >= discount:
        raise NumericalError("TERMINAL_GROWTH_NOT_BELOW_DISCOUNT", "growthBps")
    return {"use": "research_only", "valueMinor": str(checked(round_even(cash * 10_000, discount - growth), "valueMinor"))}
