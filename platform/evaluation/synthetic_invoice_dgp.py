"""Explicit synthetic invoice and supplier-bill process for the GF-M49 forecast-accuracy study (#161).

Every parameter is declared in the study protocol (`protocols/gfm49-forecast-accuracy-v1.json`, field
`dgp`). Two-element numeric fields are [low, high] ranges drawn uniformly per entity (amount medians
log-uniformly). Results on this population describe this synthetic population only.

Per entity e:
  Customer invoices are issued on business days, Poisson(salesRate_e * seasonSales[month]) per day,
  amount lognormal(log(median_e), amountSigma), rounded to USD minor units (>= 1). Payment terms are
  drawn per invoice from termDays with entity weights. Each invoice belongs to one of the entity's
  customers; lateness (calendar days after due) = round(customerLateMean_e + customerOffset_c + N(0,
  invoiceLateSd)), floored at minLatenessDays. During a delayed-collection episode, invoices of affected
  entities whose due date falls in the episode get extra lateness U(extraLow, extraHigh). With
  probability nonPaymentRate an invoice is never paid. The payment date is rolled to the next business
  day and is never before the issue date.
  Supplier bills are issued the same way with purchaseRate_e, seasonPurchases and purchase-to-sales
  value ratio. The entity pays at due + round(payLateMean_e + N(0, payLateSd)), floored at
  minLatenessDays, rolled to the next business day. During a payment disruption, affected entities pay
  bills due in the window at window end + U(0, deferDays) days.
Business calendar: Monday-Friday, except fixed holidays (month-day) that fall on a weekday.
Every issue and payment event becomes known (reported) reportingLagBusinessDays business days after it
occurs. Opening cash at a forecast origin is observed at the origin (bank balance) and is set by the
entity's declared policy: cashBufferWeeks_e x mean weekly supplier payments over the 13 weeks before the
origin (payments known by the origin), rounded.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
from datetime import date, timedelta

VERSION = "synthetic-invoice-dgp-1.0.0"
SPEC_KEYS = ("seed firstDay lastDay entities lateStartShare lateStartFirst lateStartLast holidays "
             "reportingLagBusinessDays salesRate amountMedianMinor amountSigma seasonSales seasonPurchases termDays "
             "customers customerLateMean customerOffsetSd invoiceLateSd minLatenessDays nonPaymentRate "
             "purchaseRate purchaseValueRatio purchaseTermDays payLateMean payLateSd cashBufferWeeks "
             "collectionEpisodes paymentDisruptions").split()


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


class Calendar:
    def __init__(self, first: date, last: date, holidays):
        self.first, self.last = first, last
        md = {tuple(map(int, h.split("-"))) for h in holidays}
        self.business = [d for d in (first + timedelta(n) for n in range((last - first).days + 1))
                         if d.weekday() < 5 and (d.month, d.day) not in md]
        self.ordinals = [d.toordinal() for d in self.business]
        self._set = set(self.ordinals)

    def is_business(self, ordinal: int) -> bool:
        return ordinal in self._set

    def roll_forward(self, ordinal: int) -> int:
        """First business day on or after ordinal (beyond the calendar, the ordinal itself)."""
        while ordinal <= self.last.toordinal() and ordinal not in self._set:
            ordinal += 1
        return ordinal

    def add_business_days(self, ordinal: int, n: int) -> int:
        k = 0
        while k < n:
            ordinal += 1
            if ordinal > self.last.toordinal() or ordinal in self._set:
                k += 1
        return ordinal


def _poisson(rng, lam):
    # Knuth; the declared rates keep lam small.
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def _in(windows, ordinal):
    return next((w for w in windows if w[0] <= ordinal <= w[1]), None)


def generate(spec: dict) -> dict:
    if set(spec) != set(SPEC_KEYS):
        raise ValueError("dgp spec: exact fields required")
    rng = random.Random(spec["seed"])
    first, last = date.fromisoformat(spec["firstDay"]), date.fromisoformat(spec["lastDay"])
    cal = Calendar(first, last, spec["holidays"])
    lag = spec["reportingLagBusinessDays"]
    u = lambda pair: rng.uniform(*pair)
    logu = lambda pair: math.exp(rng.uniform(*map(math.log, pair)))
    col_eps = [(date.fromisoformat(a).toordinal(), date.fromisoformat(b).toordinal(), share, lo, hi)
               for a, b, share, lo, hi in ((x["from"], x["to"], x["affectedShare"], *x["extraLatenessDays"])
                                           for x in spec["collectionEpisodes"])]
    pay_eps = [(date.fromisoformat(x["from"]).toordinal(), date.fromisoformat(x["to"]).toordinal(), x["affectedShare"],
                x["deferDays"]) for x in spec["paymentDisruptions"]]
    entities = []
    for k in range(spec["entities"]):
        late = rng.random() < spec["lateStartShare"]
        start = (date.fromisoformat(spec["lateStartFirst"]) + timedelta(rng.randint(
            0, (date.fromisoformat(spec["lateStartLast"]) - date.fromisoformat(spec["lateStartFirst"])).days))) if late else first
        weights = [rng.random() + 0.05 for _ in spec["termDays"]]
        p = {"salesRate": u(spec["salesRate"]), "amountMedian": logu(spec["amountMedianMinor"]),
             "termWeights": [w / sum(weights) for w in weights], "customers": rng.randint(*spec["customers"]),
             "customerLateMean": u(spec["customerLateMean"]), "purchaseRate": u(spec["purchaseRate"]),
             "purchaseValueRatio": u(spec["purchaseValueRatio"]), "payLateMean": u(spec["payLateMean"]),
             "cashBufferWeeks": u(spec["cashBufferWeeks"]),
             "collectionEpisodeAffected": [rng.random() < e[2] for e in col_eps],
             "paymentDisruptionAffected": [rng.random() < e[2] for e in pay_eps]}
        offsets = [rng.gauss(0, spec["customerOffsetSd"]) for _ in range(p["customers"])]
        bill_median = p["amountMedian"] * p["purchaseValueRatio"] * p["salesRate"] / p["purchaseRate"]
        invoices, bills = [], []
        for d, o in zip(cal.business, cal.ordinals):
            if d < start:
                continue
            for _ in range(_poisson(rng, p["salesRate"] * spec["seasonSales"][d.month - 1])):
                amt = max(1, round(p["amountMedian"] * math.exp(rng.gauss(0, spec["amountSigma"]))))
                term = rng.choices(spec["termDays"], p["termWeights"])[0]
                due = o + term
                c = rng.randrange(p["customers"])
                lateness = max(spec["minLatenessDays"], round(p["customerLateMean"] + offsets[c] + rng.gauss(0, spec["invoiceLateSd"])))
                for j, (a, b, _, lo, hi) in enumerate(col_eps):
                    if p["collectionEpisodeAffected"][j] and a <= due <= b:
                        lateness += round(rng.uniform(lo, hi))
                paid = None if rng.random() < spec["nonPaymentRate"] else max(cal.roll_forward(o + 1), cal.roll_forward(due + lateness))
                invoices.append((len(invoices), o, due, amt, paid, c))
            for _ in range(_poisson(rng, p["purchaseRate"] * spec["seasonPurchases"][d.month - 1])):
                amt = max(1, round(bill_median * math.exp(rng.gauss(0, spec["amountSigma"]))))
                due = o + rng.choice(spec["purchaseTermDays"])
                lateness = max(spec["minLatenessDays"], round(p["payLateMean"] + rng.gauss(0, spec["payLateSd"])))
                paid = cal.roll_forward(due + lateness)
                for j, (a, b, _, defer) in enumerate(pay_eps):
                    if p["paymentDisruptionAffected"][j] and a <= due <= b:
                        paid = cal.roll_forward(b + rng.randint(0, defer))
                paid = max(cal.roll_forward(o + 1), paid)
                bills.append((len(bills), o, due, amt, paid))
        entities.append({"id": f"w{k:03d}", "start": start.toordinal(), "params": p,
                         # (index, issued, due, amountMinor, paid or None[, customer]); ordinals
                         "invoices": invoices, "bills": bills})
    data = {"version": VERSION, "calendar": cal, "lag": lag, "entities": entities,
            "collectionEpisodes": col_eps, "paymentDisruptions": pay_eps}
    data["digest"] = digest({"version": VERSION, "spec": spec, "entities": [
        {"id": e["id"], "start": e["start"], "invoices": [list(i[:5]) for i in e["invoices"]],
         "bills": [list(b) for b in e["bills"]]} for e in entities]})
    return data


def reported(cal: Calendar, lag: int, ordinal: int | None) -> int | None:
    """Ordinal at whose start an event on `ordinal` is known."""
    return None if ordinal is None else cal.add_business_days(ordinal, lag)
