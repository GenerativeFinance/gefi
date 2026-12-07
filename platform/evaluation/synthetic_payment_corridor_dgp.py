"""Synthetic cross-border payment corridors for the GF-M14 experiment (#127).

A world has an hourly FX market, a fixed catalogue of providers and a stream of payment requests.
For each request it builds the router input exactly as a caller would see it at request time (declared
fees, cut-offs, settlement minutes, liquidity limits, eligibility flags, declared outages and FX
quotes with their validity windows). `execute` then plays a route out in the same world, which the
router never sees:

* a hop that starts after its UTC cut-off waits for the next day's opening;
* a hop can fail without notice and be retried hours later;
* realised settlement is the declared time with log-normal noise and an occasional long delay;
* a correspondent can deduct an undisclosed fee from the amount it forwards;
* an FX hop that starts after its quote expired converts at the market mid then, less the provider
  spread and a requote penalty.

Every random number comes from seeded Python generators. Draws inside `execute` are keyed by world
seed, payment and hop, so two routes that share a hop execute that hop identically.
"""
from __future__ import annotations

import math
import random
from fractions import Fraction
from datetime import datetime, timedelta

VERSION = "synthetic-payment-corridor-dgp-1.0.0"

PARAMS = {
    "currencies": {"USD": 2, "EUR": 2, "GBP": 2, "JPY": 0, "MXN": 2, "INR": 2},
    "midPerUsd": {"USD": 1.0, "EUR": 0.92, "GBP": 0.79, "JPY": 150.0, "MXN": 17.2, "INR": 83.5},
    "annualVol": {"USD": 0.0, "EUR": 0.08, "GBP": 0.09, "JPY": 0.10, "MXN": 0.13, "INR": 0.06},
    "sources": ["USD", "EUR", "GBP"],
    "destinations": ["USD", "EUR", "GBP", "JPY", "MXN", "INR"],
    "start": "2027-01-04T00:00:00",
    "wire": {"perCorridor": [1, 2], "spread": [0.006, 0.015], "fixedMajor": [15, 45], "cutoffHour": [15, 17],
             "minutes": [720, 2160], "hiddenProb": 0.05, "failProb": 0.02},
    "hub": {"spread": [0.002, 0.006], "fixedMajor": [5, 25], "cutoffHour": [18, 20], "minutes": [60, 480],
            "hiddenProb": 0.25, "failProb": 0.03},
    "fintech": {"spread": [0.003, 0.008], "pct": [0.002, 0.006], "fixedMajor": [0, 5], "cutoffHour": [21, 23],
                "minutes": [10, 240], "maxUsd": [20000, 100000], "hiddenProb": 0.03, "failProb": 0.03},
    "hiddenMajor": [10, 30],
    "declaredOutagePerHopDay": 0.04,
    "ineligiblePerHop": 0.01,
    "requestHours": [6, 21],
    "amountUsd": {"median": 3000, "sigma": 1.2, "min": 50, "max": 500000},
    "deadlineShare": 0.3,
    "deadlineHours": [24, 72],
    "quoteAgeMinutes": [0, 120],
    "quoteValidityMinutes": [30, 360],
    "futureQuoteShare": 0.02,
    "invertedQuoteShare": 0.3,
    "retryMinutes": [120, 600],
    "settlementNoiseSigma": 0.25,
    "longDelayShare": 0.05,
    "longDelayFactor": [2, 4],
    "openingHour": 8,
    "requotePenalty": 0.003,
}
NODES = {"hubs": ["HUB-USD", "HUB-EUR"], "fintechs": ["FX-A", "FX-B"]}


def _ts(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _dec(x):
    text = f"{x:.10f}".rstrip("0").rstrip(".")
    return text if text else "0"


class World:
    """Hourly mid rates (units per USD) and the provider catalogue for one seed."""

    def __init__(self, seed, days):
        p = PARAMS
        self.seed = seed
        rng = random.Random(f"{VERSION}/world/{seed}")
        self.start = datetime.fromisoformat(p["start"])
        hours = days * 24 + 24 * 8
        self.mid = {}
        for ccy, m0 in p["midPerUsd"].items():
            sd = p["annualVol"][ccy] / math.sqrt(8760)
            path, x = [], math.log(m0)
            for _ in range(hours):
                path.append(math.exp(x))
                x += rng.gauss(0, sd)
            self.mid[ccy] = path
        self.providers = self._catalogue(rng)
        self.outage_rng_key = f"{VERSION}/outage/{seed}"

    def cross(self, frm, to, t):
        h = min(len(self.mid["USD"]) - 1, max(0, int((t - self.start).total_seconds() // 3600)))
        return self.mid[to][h] / self.mid[frm][h]

    def _catalogue(self, rng):
        p = PARAMS
        cat = []

        def add(kind, hop_id, frm, to, fc, tc, **kw):
            spec = p[kind]
            cat.append({"hopId": hop_id, "kind": kind, "provider": hop_id.split(":")[0], "fromNode": frm, "toNode": to,
                        "fromCurrency": fc, "toCurrency": tc,
                        "spread": rng.uniform(*spec["spread"]) if fc != tc else 0.0,
                        "fixedMajor": rng.uniform(*spec["fixedMajor"]),
                        "pct": rng.uniform(*spec["pct"]) if "pct" in spec else 0.0,
                        "cutoff": f"{rng.randint(*spec['cutoffHour']):02d}:{rng.choice([0, 30]):02d}",
                        "minutes": rng.randint(*spec["minutes"]),
                        "maxUsd": rng.uniform(*spec["maxUsd"]) if "maxUsd" in spec else None,
                        "hiddenProb": spec["hiddenProb"], "failProb": spec["failProb"], **kw})

        for s in p["sources"]:
            for d in p["destinations"]:
                if s == d:
                    continue
                for k in range(rng.randint(*p["wire"]["perCorridor"])):
                    add("wire", f"WIRE{k}:{s}-{d}", f"BANK-{s}", f"BANK-{d}", s, d)
        for s in p["sources"]:
            for hub in NODES["hubs"]:
                hc = hub[-3:]
                add("hub", f"{hub}:in-{s}", f"BANK-{s}", hub, s, hc)
            for fx in NODES["fintechs"]:
                add("fintech", f"{fx}:in-{s}", f"BANK-{s}", fx, s, s, spread=0.0, pct=0.0)
        for hub in NODES["hubs"]:
            hc = hub[-3:]
            for d in p["destinations"]:
                add("hub", f"{hub}:out-{d}", hub, f"BANK-{d}", hc, d)
        add("hub", "HUB-EUR:to-HUB-USD", "HUB-EUR", "HUB-USD", "EUR", "USD")
        add("hub", "HUB-USD:to-HUB-EUR", "HUB-USD", "HUB-EUR", "USD", "EUR")
        for fx in NODES["fintechs"]:
            for s in p["sources"]:
                for d in p["destinations"]:
                    if s != d:
                        add("fintech", f"{fx}:pay-{s}-{d}", fx, f"BANK-{d}", s, d)
        return cat

    def payments(self, prefix, day_from, day_to, per_day):
        """Payment requests and their router inputs for days [day_from, day_to)."""
        p = PARAMS
        out = []
        for day in range(day_from, day_to):
            rng = random.Random(f"{VERSION}/payments/{self.seed}/{prefix}/{day}")
            outage = random.Random(f"{self.outage_rng_key}/{day}")
            down = {h["hopId"] for h in self.providers if outage.random() < p["declaredOutagePerHopDay"]}
            for k in range(per_day):
                out.append(self._payment(f"{prefix}-D{day:03d}-P{k:02d}", day, rng, down))
        return out

    def _payment(self, pid, day, rng, down):
        p = PARAMS
        digits = p["currencies"]
        src = rng.choice(p["sources"])
        dst = rng.choice([d for d in p["destinations"] if d != src])
        t = self.start + timedelta(days=day, hours=rng.randint(p["requestHours"][0], p["requestHours"][1] - 1),
                                   minutes=rng.randrange(60))
        a = p["amountUsd"]
        usd = min(a["max"], max(a["min"], a["median"] * math.exp(rng.gauss(0, a["sigma"]))))
        amount_minor = int(usd * self.cross("USD", src, t) * 10 ** digits[src])
        deadline = (_ts(t + timedelta(hours=rng.randint(*p["deadlineHours"])))
                    if rng.random() < p["deadlineShare"] else None)
        hops, meta = [], {}
        for h in self.providers:
            if not (h["fromNode"] in (f"BANK-{src}",) or h["fromNode"] in NODES["hubs"] + NODES["fintechs"]):
                continue
            quote = None
            fc, tc = h["fromCurrency"], h["toCurrency"]
            if fc != tc:
                if rng.random() < p["futureQuoteShare"]:
                    quoted = t + timedelta(minutes=rng.randint(1, 60))
                else:
                    quoted = t - timedelta(minutes=rng.randint(*p["quoteAgeMinutes"]))
                expires = quoted + timedelta(minutes=rng.randint(*p["quoteValidityMinutes"]))
                rate = self.cross(fc, tc, quoted) * (1 - h["spread"])
                if rng.random() < p["invertedQuoteShare"]:
                    base, quote_ccy, text = tc, fc, _dec(1 / rate)
                else:
                    base, quote_ccy, text = fc, tc, _dec(rate)
                quote = {"quoteId": f"{pid}-{h['hopId'].replace(':', '.')}", "baseCurrency": base,
                         "quoteCurrency": quote_ccy, "rate": text, "quotedAt": _ts(quoted), "expiresAt": _ts(expires)}
            mx = None if h["maxUsd"] is None else str(int(h["maxUsd"] * self.cross("USD", fc, t) * 10 ** digits[fc]))
            hops.append({"hopId": h["hopId"], "provider": h["provider"], "fromNode": h["fromNode"], "toNode": h["toNode"],
                         "fromCurrency": fc, "toCurrency": tc,
                         "fixedFeeMinor": str(int(h["fixedMajor"] * self.cross("USD", fc, t) * 10 ** digits[fc])),
                         "percentageFee": _dec(round(h["pct"], 6)), "fxQuote": quote, "cutoffTime": h["cutoff"],
                         "settlementMinutes": h["minutes"],
                         "complianceEligible": rng.random() >= p["ineligiblePerHop"],
                         "sanctionsCleared": rng.random() >= p["ineligiblePerHop"],
                         "available": h["hopId"] not in down, "maxAmountMinor": mx})
            meta[h["hopId"]] = h
        router = {"payment": {"paymentId": pid, "sourceNode": f"BANK-{src}", "destinationNode": f"BANK-{dst}",
                              "sourceCurrency": src, "destinationCurrency": dst, "amountMinor": str(amount_minor),
                              "referenceRate": _dec(self.cross(src, dst, t)), "requestTime": _ts(t), "deadline": deadline},
                  "currencies": dict(digits), "hops": hops}
        return {"id": pid, "day": day, "router": router}

    def execute(self, payment, hop_ids):
        """Play a route out in the world. Returns realised landed minor units, arrival and event counts."""
        p = PARAMS
        digits = p["currencies"]
        r = payment["router"]
        by_id = {h["hopId"]: h for h in r["hops"]}
        cat = {h["hopId"]: h for h in self.providers}
        t = datetime.strptime(r["payment"]["requestTime"], "%Y-%m-%dT%H:%M:%SZ")
        a = int(r["payment"]["amountMinor"])
        events = {"cutoffWaits": 0, "failures": 0, "hiddenDeductions": 0, "expiredQuotes": 0, "longDelays": 0}
        for hid in hop_ids:
            h, spec = by_id[hid], cat[hid]
            rng = random.Random(f"{VERSION}/exec/{self.seed}/{payment['id']}/{hid}")
            t = self._open(t, h["cutoffTime"], events)
            if rng.random() < spec["failProb"]:
                events["failures"] += 1
                t = self._open(t + timedelta(minutes=rng.randint(*p["retryMinutes"])), h["cutoffTime"], events)
            fc, tc = h["fromCurrency"], h["toCurrency"]
            fee = int(h["fixedFeeMinor"]) + math.ceil(Fraction(h["percentageFee"]) * a)
            net = a - fee
            if rng.random() < spec["hiddenProb"]:
                events["hiddenDeductions"] += 1
                net -= int(rng.uniform(*p["hiddenMajor"]) * self.cross("USD", fc, t) * 10 ** digits[fc])
            net = max(net, 0)
            if fc == tc:
                a = net
            else:
                q = h["fxQuote"]
                if t < datetime.strptime(q["expiresAt"], "%Y-%m-%dT%H:%M:%SZ"):
                    rate = Fraction(q["rate"]) if q["baseCurrency"] == fc else 1 / Fraction(q["rate"])
                else:
                    events["expiredQuotes"] += 1
                    rate = Fraction(self.cross(fc, tc, t) * (1 - spec["spread"] - p["requotePenalty"]))
                a = math.floor(net * rate * Fraction(10) ** (digits[tc] - digits[fc]))
            minutes = h["settlementMinutes"] * math.exp(rng.gauss(0, p["settlementNoiseSigma"]))
            if rng.random() < p["longDelayShare"]:
                events["longDelays"] += 1
                minutes *= rng.uniform(*p["longDelayFactor"])
            t = t + timedelta(minutes=round(minutes))
        return {"landedMinor": a, "arrivedAt": _ts(t), "events": events}

    @staticmethod
    def _open(t, cutoff, events):
        hh, mm = int(cutoff[:2]), int(cutoff[3:])
        if t > t.replace(hour=hh, minute=mm, second=0, microsecond=0):
            events["cutoffWaits"] += 1
            return (t + timedelta(days=1)).replace(hour=PARAMS["openingHour"], minute=0, second=0, microsecond=0)
        return t
