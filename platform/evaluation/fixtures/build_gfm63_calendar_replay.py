"""Author GF-M63 synthetic fixtures and independent cash-flow references.

No GeFi producer or evaluation runner is imported. This file and its complete
expected answers are frozen BEFORE the registered replay implementation.
"""
import argparse
import calendar
from datetime import date, timedelta
from fractions import Fraction as F
import json
from pathlib import Path


def ratio(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def text(value):
    value = F(value)
    # All authored prices/costs terminate in at most two decimal places.
    assert 100 * value == int(100 * value)
    cents = int(100 * value)
    sign = "-" if cents < 0 else ""
    whole, rest = divmod(abs(cents), 100)
    return f"{sign}{whole}.{rest:02d}"


def month_after(year, month, offset):
    year, month0 = divmod(year * 12 + month - 1 + offset, 12)
    return year, month0 + 1


def fixture(identifier, year, month, near, far, nxt, *, multipliers=(1000, 1000, 1000), fault=None):
    start = date(year, month, 4)
    days = [(start + timedelta(days=i)).isoformat() for i in range(4)]
    contracts = {}
    for name, offset, multiplier in zip(("NEAR", "FAR", "NEXT"), (0, 2, 1), multipliers):
        y, m = month_after(year, month, offset)
        contracts[name] = {"contractId": name, "multiplier": str(multiplier),
            "expiryDate": date(y, m, 16).isoformat(), "exitBeforeDate": date(y, m, 15).isoformat(),
            "deliveryStart": date(y, m, 17).isoformat(),
            "deliveryEnd": date(y, m, calendar.monthrange(y, m)[1]).isoformat()}
    marks = []
    for i, day in enumerate(days):
        quotes = []
        for name, prices in (("NEAR", near), ("FAR", far), ("NEXT", nxt)):
            mid = F(str(prices[i]))
            quotes.append({"contractId": name, "bid": text(mid - F(1, 100)), "ask": text(mid + F(1, 100)),
                "bidSize": 100, "askSize": 100, "sourceId": f"synthetic-{identifier}-{name}-{i}",
                "availableAt": f"{day}T15:59:00Z"})
        marks.append({"date": day, "eventAt": f"{day}T16:00:00Z", "quotes": quotes})
    if fault == "delivery":
        contracts["NEAR"]["exitBeforeDate"] = days[2]  # exclusive: planned roll is too late
    if fault == "entry_liquidity":
        marks[0]["quotes"][0]["bidSize"] = 1
    if fault == "roll_liquidity":
        marks[2]["quotes"][2]["bidSize"] = 0
    row = {"id": identifier, "split": "development" if year == 2026 else "heldout", "currency": "USD", "minorDigits": 2,
        "underlyingId": "public-synthetic-oil", "underlyingUnit": "bbl", "contracts": contracts,
        "marks": marks, "averageDailyVolume": {name: 1000 for name in contracts},
        "advAvailableAt": f"{days[0]}T15:00:00Z", "authoredFault": fault}
    row["reference"] = oracle(row)
    return row


def oracle(row):
    """Independently reconcile completed strategies from terminal flat cash flows.

    Constants are the declared rule, not imported runner defaults. Signed trade
    cash includes actual quoted sides. Gross is independently the two held-leg
    mid-price movements; roll contribution uses the NO-ROLL counterfactual.
    """
    contracts, marks = row["contracts"], row["marks"]
    book = [{q["contractId"]: q for q in m["quotes"]} for m in marks]
    sizes = {name: int(F(1000) / F(c["multiplier"])) for name, c in contracts.items()}
    mid = lambda t, name: (F(book[t][name]["bid"]) + F(book[t][name]["ask"])) / 2
    baseline_gross = 1000 * ((mid(3, "FAR") - mid(0, "FAR")) - (mid(3, "NEAR") - mid(0, "NEAR")))
    strategy_gross = 1000 * ((mid(3, "FAR") - mid(0, "FAR")) - (mid(2, "NEAR") - mid(0, "NEAR"))
                             - (mid(3, "NEXT") - mid(2, "NEXT")))
    initial = [(0, "NEAR", -sizes["NEAR"], "entry"), (0, "FAR", sizes["FAR"], "entry")]
    baseline_events = initial + [(3, "NEAR", sizes["NEAR"], "exit"), (3, "FAR", -sizes["FAR"], "exit")]
    strategy_events = initial + [(2, "NEAR", sizes["NEAR"], "roll"), (2, "NEXT", -sizes["NEXT"], "roll"),
                                 (3, "NEXT", sizes["NEXT"], "exit"), (3, "FAR", -sizes["FAR"], "exit")]

    def reconcile(events, gross):
        cash, fees, crossing, slippage = F(0), F(0), F(0), F(0)
        balances = {k: 0 for k in contracts}
        event_rows = []
        for t, name, signed_quantity, reason in events:
            multiplier = F(contracts[name]["multiplier"])
            quote = book[t][name]
            price = F(quote["ask" if signed_quantity > 0 else "bid"])
            fee = abs(signed_quantity) * 2
            slip = abs(signed_quantity * multiplier) / 200
            cash += -signed_quantity * multiplier * price - fee - slip
            fees += fee; slippage += slip
            cross = abs(signed_quantity * multiplier) * (F(quote["ask"]) - F(quote["bid"])) / 2
            crossing += cross; balances[name] += signed_quantity
            event_rows.append({"index": t, "contractId": name, "signedQuantity": signed_quantity, "reason": reason,
                               "cashMajor": ratio(-signed_quantity * multiplier * price - fee - slip)})
        assert not any(balances.values())
        funding = F(6)  # 2 major currency units per calendar day, three days
        net = cash - funding
        assert gross - crossing - fees - slippage - funding == net
        return {"grossMajor": ratio(gross), "crossingMajor": ratio(crossing), "feesMajor": ratio(fees),
                "slippageMajor": ratio(slippage), "fundingMajor": ratio(funding),
                "totalCostsMajor": ratio(crossing + fees + slippage + funding), "netMajor": ratio(net),
                "netMinor": str(int(net * 100)), "events": event_rows}

    fault = row["authoredFault"]
    status = {"delivery": "excluded_contract", "entry_liquidity": "excluded_entry_liquidity",
              "roll_liquidity": "blocked_roll_liquidity"}.get(fault, "completed")
    result = {"status": status, "spreadPath": [ratio(mid(i, "FAR") - mid(i, "NEAR")) for i in range(4)],
              "rollGapPerUnit": ratio(mid(2, "NEXT") - mid(2, "NEAR")), "quantities": sizes,
              "strategy": None, "baseline": None, "grossRollContributionMajor": None, "netRollContributionMajor": None}
    if status == "completed":
        result["strategy"] = reconcile(strategy_events, strategy_gross)
        result["baseline"] = reconcile(baseline_events, baseline_gross)
        result["grossRollContributionMajor"] = ratio(strategy_gross - baseline_gross)
        result["netRollContributionMajor"] = ratio(F(int(result["strategy"]["netMinor"]), 100) - F(int(result["baseline"]["netMinor"]), 100))
    elif status == "blocked_roll_liquidity":
        result["baseline"] = reconcile(baseline_events, baseline_gross)
        result["partialMarkGrossMajor"] = ratio(1000 * ((mid(2, "FAR") - mid(0, "FAR")) - (mid(2, "NEAR") - mid(0, "NEAR"))))
        result["openContracts"] = {"NEAR": -sizes["NEAR"], "FAR": sizes["FAR"]}
    return result


def build():
    return {"scope": "authored_public_synthetic_calendar_labelled_periods_not_blinded_or_empirical_holdout", "episodes": [
        fixture("dev-smooth", 2026, 1, [70, 70.5, 71, 71.5], [72, 73, 73.5, 74], [73, 73.5, 74, 74.5]),
        fixture("dev-level-gap", 2026, 7, [100]*4, [102]*4, [104]*4),
        fixture("held-seasonal-reversal", 2027, 1, [70, 71, 73, 74], [72, 72, 71, 70], [75, 75, 74, 72]),
        fixture("held-contract-sizes", 2027, 3, [40, 41, 42, 43], [42, 43, 45, 47], [44, 44, 45, 46], multipliers=(1000, 500, 250)),
        fixture("held-delivery-breach", 2027, 5, [70, 70, 71, 71], [72, 73, 73, 74], [74, 74, 75, 75], fault="delivery"),
        fixture("held-signed-zero-marks", 2027, 7, [-2, 0, -1, 1], [1, 2, 1, 2], [0, -1, 0, -2]),
        fixture("held-entry-thin", 2027, 9, [70, 70, 71, 71], [72, 73, 73, 74], [74, 74, 75, 75], fault="entry_liquidity"),
        fixture("held-roll-thin", 2027, 11, [50, 50, 51, 52], [52, 53, 53, 54], [54, 54, 55, 55], fault="roll_liquidity"),
    ]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    data = build()
    with args.out.open("x") as target:
        json.dump(data, target, indent=2, allow_nan=False)
        target.write("\n")
