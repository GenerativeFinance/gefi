"""Documented synthetic inputs, independent of the numerical implementation.

Only input values are sent to the spreadsheet. No model output or expected
answer is available to its authoring code. These cases specify one fixed-rate
ACT/365F loan, no reserve/sweep/new draws, three or fewer reporting periods,
and month-end charges beginning at the explicitly supplied first full month.
"""

from copy import deepcopy
from datetime import date
import json
from pathlib import Path


def reference_cases():
    base = json.loads(Path(__file__).with_name("merger-forecast-fixtures.json").read_text())["cases"][0]["input"]

    def dated(identity, close, boundaries, amortization_start):
        forecast = deepcopy(base)
        tx = forecast["transaction"]
        tx.update(periodStart=boundaries[0], periodEndExclusive=boundaries[1], closingDate=close)
        tx["allocation"].update(valuationDate=close, amortizationStartDate=amortization_start)
        forecast["stepup"]["allocation"] = deepcopy(tx["allocation"])
        for i, (p, debt) in enumerate(zip(forecast["periods"], forecast["acquisitionDebt"]["periods"])):
            p.update(startDate=boundaries[i], endExclusive=boundaries[i+1])
            debt.update(startDate=max(close, boundaries[i]), endExclusive=boundaries[i+1])
            # Input book charges are specified by the fixture's documented
            # 60-cent/3-month straight-line book policy, not read from a model.
            a, b = date.fromisoformat(max(close, boundaries[i])), date.fromisoformat(boundaries[i+1])
            first = date.fromisoformat(amortization_start)
            month_ends = []
            for n in (1, 2, 3):
                absolute = first.year*12 + first.month-1+n
                following = date(absolute//12, absolute%12+1, 1)
                from datetime import timedelta
                month_ends.append(following-timedelta(days=1))
            p["targetBookAmortizationIncludedMinor"] = str(20*sum(a <= d < b for d in month_ends))
        forecast["periods"][0]["buyerPostCloseNetIncomeMinor"] = "3" if close != boundaries[0] else "10"
        return {"id": identity, "input": {"forecast": forecast, "splitEvents": []}}

    mid = dated("mid_month_close", "2026-01-16", ["2026-01-01","2026-02-01","2026-03-01","2026-04-01"], "2026-02-01")
    cases = [mid,
        dated("leap_day_close", "2024-02-29", ["2024-02-01","2024-03-01","2024-04-01","2024-05-01"], "2024-03-01"),
        dated("leap_february_full_period", "2024-02-01", ["2024-02-01","2024-03-01","2024-04-01","2024-05-01"], "2024-02-01"),
        dated("year_end_close", "2024-12-31", ["2024-12-01","2025-01-01","2025-02-01","2025-03-01"], "2025-01-01"),
        dated("report_start_close", "2026-03-01", ["2026-03-01","2026-04-01","2026-05-01","2026-06-01"], "2026-03-01"),
        dated("quarter_contains_leap_close", "2024-02-29", ["2024-01-01","2024-04-01","2024-05-01","2024-06-01"], "2024-03-01"),
    ]

    def variant(identity):
        c = deepcopy(mid)
        c["id"] = identity
        cases.append(c)
        return c["input"]["forecast"]

    explicit = variant("explicit_postclose_earnings_and_cash")
    explicit["periods"][0].update(buyerPostCloseNetIncomeMinor="3",targetPostCloseNetIncomeMinor="-7",buyerPostCloseOperatingCashMinor="-2",targetPostCloseOperatingCashMinor="30")
    for identity, cash_tax in [("income_tax_only", "0"),("income_and_cash_tax", "7")]:
        f = variant(identity)
        f["periods"][0].update(incomeInterestTaxShieldPpm=500000,incomeAmortizationTaxShieldPpm=250000,cashTaxShieldMinor=cash_tax)
        # Use the second period as well, where amortization and interest accrue.
        f["periods"][1].update(incomeInterestTaxShieldPpm=500000,incomeAmortizationTaxShieldPpm=250000,cashTaxShieldMinor=cash_tax)
    f = variant("one_time_fees")
    f["transaction"]["allocation"]["transactionExpenseMinor"] = "15"
    f["transaction"]["existingCashUseMinor"] = "20"
    f["stepup"]["allocation"] = deepcopy(f["transaction"]["allocation"])
    f = variant("lost_cash_yield")
    for p in f["periods"]:
        p["afterTaxCashYieldPpmPerPeriod"] = 20000
    variant("report_start_split")
    cases[-1]["input"]["splitEvents"] = [{"date":"2026-02-01","numerator":2,"denominator":1}]
    for identity, income in [("zero_income","0"),("negative_income","-10")]:
        f = variant(identity)
        f["periods"][0]["buyerFullPeriodNetIncomeMinor"] = income
    for identity, index in [("first_period_funding_failure",0),("later_period_funding_failure",1)]:
        f = variant(identity)
        f["periods"][index]["buyerPostCloseOperatingCashMinor"] = "-1000"
    f = variant("closing_funding_gap")
    f["transaction"]["allocation"]["cashConsiderationMinor"] = "200"
    f["stepup"]["allocation"] = deepcopy(f["transaction"]["allocation"])
    f = variant("short_forecast_retains_unamortized_assets")
    f["periods"] = f["periods"][:2]
    f["acquisitionDebt"]["periods"] = f["acquisitionDebt"]["periods"][:2]
    return cases
