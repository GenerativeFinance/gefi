"""Independent spot Black–Scholes and signed-execution reference for the paper book."""

from math import copysign, exp, log, sqrt
from statistics import NormalDist


def reference_rows(protocol, closes, hedged):
    """Calculate a self-financing account at executable prices, without producer imports."""
    book, fees = protocol["book"], protocol["costs"]
    rate, strike = float(book["pricingRateContinuousAnnual"]), float(book["strike"])
    multiplier = float(book["underlyingUnitsPerContract"])
    position = float(book["quantityContracts"]) * multiplier
    normal = NormalDist()
    cash = float(book["initialCash"])
    old_option, old_stock, old_price, old_spot = 0.0, 0.0, 0.0, 0.0
    output = []
    # Input closes carry actual date intervals and time to the same option expiry.
    for i, close in enumerate(closes):
        spot, vol = float(close.spot), float(close.volatility)
        time = close.expiry_days / 365
        sigma_t = vol * sqrt(time)
        a = (log(spot / strike) + (rate + vol**2 / 2) * time) / sigma_t
        delta = normal.cdf(a)
        price = spot * delta - strike * exp(-rate * time) * normal.cdf(a - sigma_t)
        held_option = 0.0 if i == len(closes) - 1 else position
        held_stock = -held_option * delta if hedged else 0.0
        option_trade, stock_trade = held_option - old_option, held_stock - old_stock
        option_fill = price + copysign(float(close.option_half_spread), option_trade)
        stock_fill = spot + copysign(float(close.spot_half_spread), stock_trade)
        option_fee = abs(option_trade) * float(fees["optionFeeUsdPerContractPerFill"]) / multiplier
        stock_fee = abs(stock_trade) * float(fees["spotFeeUsdPerUnitPerFill"])
        carry_rate = float(fees["creditAnnualRate"] if cash >= 0 else fees["debitAnnualRate"])
        elapsed = (close.date - closes[i - 1].date).days if i else 0
        carry = cash * elapsed / 365 * carry_rate
        cash = cash + carry - option_trade * option_fill - stock_trade * stock_fill - option_fee - stock_fee
        output.append({
            "optionMid": price, "spotDeltaPerUnit": delta,
            "spotUnits": held_stock, "cashUsd": cash,
            "equityUsd": cash + held_option * price + held_stock * spot,
            "optionMarkPnlUsd": old_option * (price - old_price),
            "spotMarkPnlUsd": old_stock * (spot - old_spot), "carryUsd": carry,
            "optionSpreadUsd": option_trade * (option_fill - price),
            "spotSpreadUsd": stock_trade * (stock_fill - spot),
            "optionFeeUsd": option_fee, "spotFeeUsd": stock_fee,
        })
        old_option, old_stock, old_price, old_spot = held_option, held_stock, price, spot
    return output
