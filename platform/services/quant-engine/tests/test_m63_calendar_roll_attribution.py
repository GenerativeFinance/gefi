"""GF-M63 second slice: realised attribution, roll costs and liquidity coverage."""
from fractions import Fraction as F
import unittest

from gefi_quant.calendar_roll_attribution import calendar_roll_attribution
from reference_study import execute


def qt(contract, bid, ask, size=5):
    return {"contractId": contract, "bid": bid, "ask": ask, "bidSize": size, "askSize": size, "sourceId": "settle-" + contract}


def base():
    return {"positionId": "cl-calendar-1", "priceUnit": "USD_per_bbl",
            "legs": [{"id": "near", "contractId": "NEAR", "quantity": -1, "multiplier": "1000"},
                     {"id": "far", "contractId": "FAR", "quantity": 1, "multiplier": "1000"}],
            "rolls": [],
            "marks": [{"date": "2027-01-04", "quotes": [qt("NEAR", "70.0", "70.2"), qt("FAR", "72.0", "72.2")]},
                      {"date": "2027-01-05", "quotes": [qt("NEAR", "70.5", "70.7"), qt("FAR", "73.0", "73.2"), qt("NEXT", "71.5", "71.7")]},
                      {"date": "2027-01-06", "quotes": [qt("NEAR", "71.0", "71.2"), qt("FAR", "73.0", "73.4"), qt("NEXT", "72.0", "72.2")]}],
            "averageDailyVolume": {"NEAR": 100, "FAR": 50}, "feePerContract": "2", "maxDisplayedFraction": "0.5", "maxAdvFraction": "0.01",
            "requestedAssurance": "none"}


def rolled():
    c = base()
    c["rolls"] = [{"date": "2027-01-05", "closeLegId": "near", "openLeg": {"id": "next", "contractId": "NEXT", "quantity": -1, "multiplier": "1000"}}]
    return c


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("held-spread", base(),
        "Near -1x1000: -(71.1-70.1)*1000 = -1000; far +(73.2-72.1)*1000 = 1100; gross 100. Entry 100+2 per leg = 204; exit near 100+2, far "
        "0.2*1000+2 => 304; net -408 = cash 70000-72200-71200+73000-8. Far ADV 1/50 > 0.01 flags both far trades.",
        ("grossMarkToMidPnl.exact", f(100)), ("legs.0.markToMidPnl.exact", f(-1000)), ("legs.1.markToMidPnl.exact", f(1100)),
        ("costs.entry.exact", f(204)), ("costs.exit.exact", f(304)), ("totalCost.exact", f(508)), ("netPnl.exact", f(-408)),
        ("liquidity.tradesFlagged", 2), ("trades.1.liquidityFlags", ["above_adv_fraction_threshold"]),
        ("trades.0.displayedFraction.exact", f(1, 5)), ("liquidity.status", "coverage_flags_raised"))
    add("roll-near-into-next", rolled(),
        "Near d0->d1 -500; NEXT d1->d2 -(72.1-71.6)*1000 = -500; far 1100; gross 100. Roll: buy NEAR 70.7 and sell NEXT 71.5, 102 each => 204. "
        "Exit NEXT 102, far 202. Net 100-204-204-304 = -612 = cash 70000-72200-70700+71500-72200+73000-12. NEXT has no ADV.",
        ("grossMarkToMidPnl.exact", f(100)), ("costs.roll.exact", f(204)), ("netPnl.exact", f(-612)),
        ("legs.2.legId", "next"), ("legs.2.markToMidPnl.exact", f(-500)), ("legs.0.closedOn", "2027-01-05"),
        ("rollGaps.0.newMinusOldMid.exact", f(1)), ("trades.3.liquidityFlags", ["adv_unavailable"]), ("daily.1.openLegIds", ["far", "next"]))
    c = base(); c["legs"][1]["quantity"] = 2
    add("unit-mismatch", c, "-1000 + 2000 != 0.", ("errorCode", "UNIT_MISMATCH"))
    c = base(); c["marks"][1]["quotes"] = c["marks"][1]["quotes"][1:]
    add("missing-mark", c, "NEAR has no mark on 2027-01-05.", ("errorCode", "MISSING_MARK"))
    c = rolled(); c["rolls"][0]["openLeg"]["quantity"] = -2
    add("roll-breaks-balance", c, "Rolling into 2 contracts unbalances the spread.", ("errorCode", "UNIT_MISMATCH"))
    c = rolled(); c["rolls"][0]["date"] = "2027-01-06"
    add("roll-on-exit-date", c, "Rolls must be strictly inside the holding window.", ("errorCode", "ROLL_DATE"))
    return rows


class CalendarRollAttributionTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "calendar_roll_attribution", "entry": "calendar_roll_attribution", "cases": cases()})), 6)

    def test_net_pnl_equals_executed_cash_flows(self):
        for c in (base(), rolled()):
            r = calendar_roll_attribution(c)
            cash = F(0)
            mult = {l["id"]: F(l["multiplier"]) for l in c["legs"]}
            mult.update({x["openLeg"]["id"]: F(x["openLeg"]["multiplier"]) for x in c["rolls"]})
            for t in r["trades"]:
                px = F(int(t["price"]["exact"]["numerator"]), int(t["price"]["exact"]["denominator"]))
                sign = -1 if t["side"] == "buy_at_ask" else 1
                cash += sign * t["contracts"] * mult[t["legId"]] * px - t["contracts"] * F(c["feePerContract"])
            net = r["netPnl"]["exact"]
            self.assertEqual(cash, F(int(net["numerator"]), int(net["denominator"])))

    def test_daily_ledger_sums_to_gross(self):
        r = calendar_roll_attribution(rolled())
        self.assertAlmostEqual(sum(d["markToMidPnl"]["value"] for d in r["daily"]), r["grossMarkToMidPnl"]["value"], places=9)


if __name__ == "__main__":
    unittest.main()
