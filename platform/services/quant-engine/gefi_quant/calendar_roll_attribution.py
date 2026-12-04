"""Realised P&L attribution, costs and liquidity for a held calendar spread (GF-M63).

This is the second slice of the GF-M63 calendar-spread work. It replays a
position through supplied daily bid/ask marks:
- The position is opened on the first mark date at the executable side
  (buy at the ask, sell at the bid) and closed on the last mark date.
- Declared rolls close one leg and open a replacement contract on the roll
  date, again at the executable side.
- Mark-to-mid P&L is attributed to each leg and each day.
- Execution cost is half the quoted spread plus a per-contract fee, posted
  separately for each trade. Net P&L is gross P&L minus all costs.
- Liquidity coverage is recorded for every trade: the order size as a
  fraction of the displayed size on the side taken, and as a fraction of
  the supplied average daily volume.

The net quantity times multiplier must be zero at every point, as in
`calendar_spread`. All money is exact rational in price units times the
multiplier.
"""
from copy import deepcopy
from fractions import Fraction

from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = "calendar-spread-attribution-1.0.0"
LIMITATIONS = [
    "fills at the displayed touch on mark dates; no intraday path, queue, market impact or partial fills",
    "displayed sizes and average daily volume are supplied; coverage flags are screening thresholds, not capacity estimates",
    "no margin, financing, delivery or exchange-specific settlement rules",
]


def _n(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def _leg(spec, field):
    fields(spec, "id contractId quantity multiplier", field)
    identity(spec["id"], field + ".id"); identity(spec["contractId"], field + ".contractId")
    q = integer(spec["quantity"], -1_000_000, 1_000_000, field + ".quantity")
    m = decimal(spec["multiplier"], field + ".multiplier")
    if q == 0 or m <= 0:
        raise NumericalError("LEG_DOMAIN", field)
    return {"id": spec["id"], "contractId": spec["contractId"], "quantity": q, "multiplier": m}


def calendar_roll_attribution(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "calendar_roll_attribution")
    meta = metadata(c, "GF-M63", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "positionId priceUnit legs rolls marks averageDailyVolume feePerContract maxDisplayedFraction maxAdvFraction requestedAssurance",
           "calendar_roll_attribution")
    identity(c["positionId"], "positionId"); identity(c["priceUnit"], "priceUnit")
    fee = decimal(c["feePerContract"], "feePerContract")
    max_disp, max_adv = decimal(c["maxDisplayedFraction"], "maxDisplayedFraction"), decimal(c["maxAdvFraction"], "maxAdvFraction")
    if fee < 0 or max_disp <= 0 or max_adv <= 0:
        raise NumericalError("PARAMETER_DOMAIN", "fee/coverage thresholds")
    if not isinstance(c["legs"], list) or not 2 <= len(c["legs"]) <= 4:
        raise NumericalError("LEG_LIMIT", "legs")
    live = {}
    for spec in c["legs"]:
        leg = _leg(spec, "legs")
        if leg["id"] in live:
            raise NumericalError("DUPLICATE_ID", "legs.id")
        live[leg["id"]] = leg
    if not isinstance(c["marks"], list) or not 2 <= len(c["marks"]) <= 1_000:
        raise NumericalError("MARK_LIMIT", "marks")
    marks, dates = [], []
    for m in c["marks"]:
        fields(m, "date quotes", "marks")
        d = day(m["date"], "marks.date")
        if dates and d <= dates[-1]:
            raise NumericalError("MARK_ORDER", "marks.date")
        dates.append(d)
        if not isinstance(m["quotes"], list) or len(m["quotes"]) > 32:
            raise NumericalError("QUOTE_LIMIT", "marks.quotes")
        book = {}
        for q in m["quotes"]:
            fields(q, "contractId bid ask bidSize askSize sourceId", "marks.quotes")
            identity(q["contractId"], "marks.contractId"); identity(q["sourceId"], "marks.sourceId")
            bid, ask = decimal(q["bid"], "marks.bid"), decimal(q["ask"], "marks.ask")
            bs, az = integer(q["bidSize"], 0, 10**9, "marks.bidSize"), integer(q["askSize"], 0, 10**9, "marks.askSize")
            if bid > ask or q["contractId"] in book:
                raise NumericalError("QUOTE_DOMAIN", "marks.quotes")
            book[q["contractId"]] = {"bid": bid, "ask": ask, "bidSize": bs, "askSize": az, "mid": (bid + ask) / 2}
        marks.append(book)
    if not isinstance(c["averageDailyVolume"], dict):
        raise NumericalError("ADV_DOMAIN", "averageDailyVolume")
    adv = {}
    for k, v in c["averageDailyVolume"].items():
        identity(k, "averageDailyVolume")
        adv[k] = integer(v, 1, 10**12, "averageDailyVolume")
    if not isinstance(c["rolls"], list) or len(c["rolls"]) > 16:
        raise NumericalError("ROLL_LIMIT", "rolls")
    rolls = {}
    for r in c["rolls"]:
        fields(r, "date closeLegId openLeg", "rolls")
        d = day(r["date"], "rolls.date")
        if d not in dates or d in (dates[0], dates[-1]):
            raise NumericalError("ROLL_DATE", "rolls.date")
        rolls.setdefault(dates.index(d), []).append((r["closeLegId"], _leg(r["openLeg"], "rolls.openLeg")))

    def net_exposure():
        return sum(l["quantity"] * l["multiplier"] for l in live.values())

    def quote(t, contract):
        q = marks[t].get(contract)
        if q is None:
            raise NumericalError("MISSING_MARK", f"{contract}@{dates[t].isoformat()}")
        return q

    trades, ledger, per_leg = [], [], {}
    if net_exposure() != 0:
        raise NumericalError("UNIT_MISMATCH", "legs")

    def trade(t, leg, signed, reason):
        q = quote(t, leg["contractId"])
        buy = signed > 0
        price, shown = (q["ask"], q["askSize"]) if buy else (q["bid"], q["bidSize"])
        size = abs(signed)
        spread_cost = size * leg["multiplier"] * (q["ask"] - q["bid"]) / 2
        fee_cost = size * fee
        disp = Fraction(size, shown) if shown else None
        adv_frac = Fraction(size, adv[leg["contractId"]]) if leg["contractId"] in adv else None
        flags = [f for f, bad in (("exceeds_displayed_size", shown < size),
                                  ("above_displayed_fraction_threshold", disp is None or disp > max_disp),
                                  ("adv_unavailable", adv_frac is None),
                                  ("above_adv_fraction_threshold", adv_frac is not None and adv_frac > max_adv)) if bad]
        trades.append({"date": dates[t].isoformat(), "legId": leg["id"], "contractId": leg["contractId"], "reason": reason,
                       "side": "buy_at_ask" if buy else "sell_at_bid", "contracts": size, "price": _n(price), "mid": _n(q["mid"]),
                       "halfSpreadCost": _n(spread_cost), "feeCost": _n(fee_cost), "displayedSize": shown,
                       "displayedFraction": _n(disp) if disp is not None else None,
                       "advFraction": _n(adv_frac) if adv_frac is not None else None, "liquidityFlags": flags})
        return spread_cost + fee_cost

    costs = {"entry": Fraction(0), "roll": Fraction(0), "exit": Fraction(0)}
    for leg in live.values():
        costs["entry"] += trade(0, leg, leg["quantity"], "entry")
        per_leg[leg["id"]] = {"contractId": leg["contractId"], "markToMidPnl": Fraction(0), "openedOn": dates[0].isoformat(), "closedOn": None}
    roll_gaps = []
    for t in range(1, len(marks)):
        day_pnl = Fraction(0)
        for leg in live.values():
            move = leg["quantity"] * leg["multiplier"] * (quote(t, leg["contractId"])["mid"] - quote(t - 1, leg["contractId"])["mid"])
            per_leg[leg["id"]]["markToMidPnl"] += move; day_pnl += move
        ledger.append({"date": dates[t].isoformat(), "markToMidPnl": _n(day_pnl), "openLegIds": sorted(live)})
        for close_id, new in rolls.get(t, []):
            if close_id not in live or new["id"] in per_leg:
                raise NumericalError("ROLL_LEG", "rolls")
            old = live.pop(close_id)
            costs["roll"] += trade(t, old, -old["quantity"], "roll_close")
            per_leg[close_id]["closedOn"] = dates[t].isoformat()
            live[new["id"]] = new
            costs["roll"] += trade(t, new, new["quantity"], "roll_open")
            per_leg[new["id"]] = {"contractId": new["contractId"], "markToMidPnl": Fraction(0), "openedOn": dates[t].isoformat(), "closedOn": None}
            roll_gaps.append({"date": dates[t].isoformat(), "closedLegId": close_id, "openedLegId": new["id"],
                              "newMinusOldMid": _n(quote(t, new["contractId"])["mid"] - quote(t, old["contractId"])["mid"]),
                              "note": "price level gap between contracts; not P&L"})
        if net_exposure() != 0:
            raise NumericalError("UNIT_MISMATCH", f"rolls@{dates[t].isoformat()}")
    last = len(marks) - 1
    for leg in list(live.values()):
        costs["exit"] += trade(last, leg, -leg["quantity"], "exit")
        per_leg[leg["id"]]["closedOn"] = dates[last].isoformat()
    gross = sum(v["markToMidPnl"] for v in per_leg.values())
    total_cost = sum(costs.values())
    flagged = [t for t in trades if t["liquidityFlags"]]
    return {**meta, "artifactType": "calendar_spread_attribution", "artifactVersion": 1, "positionId": c["positionId"],
            "priceUnit": c["priceUnit"], "moneyUnit": "price_unit_times_multiplier_exact", "computationStatus": "computed_provisional",
            "holding": {"from": dates[0].isoformat(), "to": dates[-1].isoformat(), "markDates": len(dates)},
            "grossMarkToMidPnl": _n(gross), "costs": {k: _n(v) for k, v in costs.items()}, "totalCost": _n(total_cost),
            "netPnl": _n(gross - total_cost),
            "legs": [{"legId": k, **{**v, "markToMidPnl": _n(v["markToMidPnl"])}} for k, v in per_leg.items()],
            "daily": ledger, "trades": trades, "rollGaps": roll_gaps,
            "liquidity": {"tradesFlagged": len(flagged), "tradeCount": len(trades),
                          "maxDisplayedFraction": max((t["displayedFraction"]["value"] for t in trades if t["displayedFraction"]), default=None),
                          "maxAdvFraction": max((t["advFraction"]["value"] for t in trades if t["advFraction"]), default=None),
                          "status": "coverage_flags_raised" if flagged else "within_declared_thresholds"},
            "identity": "netPnl = sum(leg markToMidPnl) - entry - roll - exit costs",
            "permittedUse": "research_analysis_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
