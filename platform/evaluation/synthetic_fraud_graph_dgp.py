"""Explicit synthetic payment-graph process for the GF-M10 experiment (#123).

`synthetic-fraud-graph-dgp-1.0.0`. Everything here is invented: no customer, merchant, device or
payment data is used, and results on it describe this process only.

One call to `population(prefix, start, seed)` builds one tenant-local population that is active for
`ACTIVE_DAYS` days from `start`. A population has:

* legitimate accounts, each with its own device, making merchant payments and a few peer-to-peer
  payments;
* households (2-4 accounts) that legitimately share a device and are linked by `account_link`;
* public kiosk devices used by many unrelated legitimate accounts: the adversarial duplicate-device
  case for a shared-device rule;
* small businesses that legitimately receive from many payers and pay many suppliers (high fan-in
  and fan-out);
* mule rings that share device-farm devices and links, receive scam payments from legitimate victims
  and forward the money to other mules or to merchants;
* account-takeover crews whose single device is attached to several victim accounts, which then pay
  mules or merchants;
* bust-out accounts that open, make a few ordinary purchases, then a few large merchant payments.

Labels arrive late. A fraud label is written 1 day plus an exponential delay (mean
`FRAUD_LABEL_DELAY_MEAN_DAYS`) after the payment; a legitimate label is written when the
`LEGIT_LABEL_DAYS` chargeback window closes. Identifiers are assigned from shuffled pools, and edge
ids follow time order with a random tie-break, so no identifier encodes a role.

`truth` (typology per payment, role per account) is returned for descriptive breakdowns only. It is
never given to a scoring method.
"""
from __future__ import annotations

import math
import random
from datetime import datetime, timedelta, timezone

VERSION = "synthetic-fraud-graph-dgp-1.0.0"
TENANT = "gfm10-synthetic"
ACTIVE_DAYS = 60
FRAUD_LABEL_DELAY_MEAN_DAYS = 14.0
LEGIT_LABEL_DAYS = 45

PARAMS = {
    "legitAccounts": 1400,
    "merchants": 200,
    "merchantZipfExponent": 0.8,
    "merchantPaymentsMean": 7.0,
    "p2pPaymentsMean": 1.0,
    "legitAmountMedianMinor": 4000,
    "legitAmountLogSd": 1.0,
    "householdShare": 0.12,
    "householdSize": [2, 4],
    "kiosks": 6,
    "kioskUsers": [8, 25],
    "businesses": 40,
    "businessCustomers": [10, 40],
    "businessSuppliers": [5, 15],
    "muleRings": 12,
    "muleRingSize": [3, 6],
    "ringFarmDevices": [1, 2],
    "ringLinkShare": 0.5,
    "scamVictimsPerRing": [4, 10],
    "scamPaymentsPerVictim": [1, 2],
    "scamAmountMedianMinor": 30000,
    "scamAmountLogSd": 0.8,
    "forwardToMuleShare": 0.3,
    "forwardShare": [0.9, 1.0],
    "forwardDelayHours": [0, 48],
    "muleDecoyPurchases": [2, 4],
    "atoCrews": 4,
    "atoVictimsPerCrew": [3, 8],
    "atoPaymentsPerVictim": [1, 3],
    "atoAmountMedianMinor": 40000,
    "atoAmountLogSd": 0.7,
    "atoToMuleShare": 0.5,
    "bustOutAccounts": 25,
    "bustOutOrdinaryPurchases": [2, 5],
    "bustOutLargePayments": [1, 3],
    "bustOutAmountMedianMinor": 60000,
    "bustOutAmountLogSd": 0.6,
    "linkConfidence": {"own": ["1", "1"], "household": ["0.85", "1"], "kiosk": ["0.6", "0.95"],
                       "farm": ["0.6", "1"], "ringLink": ["0.5", "0.95"], "ato": ["0.7", "1"]},
}


def _iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _lognormal(rng, median, sd):
    return max(100, int(round(median * math.exp(rng.gauss(0.0, sd)))))


def _between(rng, pair):
    return rng.randint(pair[0], pair[1])


def _confidence(rng, kind):
    lo, hi = (float(x) for x in PARAMS["linkConfidence"][kind])
    return "1" if lo == hi == 1 else f"{rng.uniform(lo, hi):.2f}"


def population(prefix, start, seed):
    """Edges, labels and truth for one population active for ACTIVE_DAYS from `start` (UTC datetime)."""
    p = PARAMS
    rng = random.Random(f"{VERSION}/{prefix}/{seed}")
    span = ACTIVE_DAYS * 86400
    end = start + timedelta(seconds=span)

    n_rings = [_between(rng, p["muleRingSize"]) for _ in range(p["muleRings"])]
    n_accounts = p["legitAccounts"] + sum(n_rings) + p["bustOutAccounts"]
    account_ids = [f"account:{prefix}-a{i:05d}" for i in range(n_accounts)]
    rng.shuffle(account_ids)
    pool = iter(account_ids)
    legit = [next(pool) for _ in range(p["legitAccounts"])]
    rings = [[next(pool) for _ in range(k)] for k in n_rings]
    bust = [next(pool) for _ in range(p["bustOutAccounts"])]

    n_households = 0
    households, free = [], legit[:]
    rng.shuffle(free)
    target = int(p["householdShare"] * len(legit))
    used = 0
    while used < target:
        size = _between(rng, p["householdSize"])
        households.append(free[used:used + size])
        used += size
    n_households = len(households)
    businesses = free[used:used + p["businesses"]]

    farm_counts = [_between(rng, p["ringFarmDevices"]) for _ in rings]
    n_devices = n_accounts + n_households + p["kiosks"] + sum(farm_counts) + p["atoCrews"]
    device_ids = [f"device:{prefix}-d{i:05d}" for i in range(n_devices)]
    rng.shuffle(device_ids)
    dpool = iter(device_ids)
    own = {a: next(dpool) for a in legit + [m for r in rings for m in r] + bust}
    household_device = [next(dpool) for _ in households]
    kiosks = [next(dpool) for _ in range(p["kiosks"])]
    farms = [[next(dpool) for _ in range(k)] for k in farm_counts]
    crews = [next(dpool) for _ in range(p["atoCrews"])]

    merchants = [f"merchant:{prefix}-m{i:04d}" for i in range(p["merchants"])]
    rng.shuffle(merchants)
    weights = [1.0 / (i + 1) ** p["merchantZipfExponent"] for i in range(len(merchants))]

    raw, truth_payment, role = [], {}, {}

    def edge(t, kind, src, dst, amount=None, confidence=None, typology=None):
        raw.append({"t": t, "tie": rng.random(), "kind": kind, "from": src, "to": dst, "amount": amount,
                    "confidence": confidence, "typology": typology})

    def at(lo, hi):
        return start + timedelta(seconds=rng.randrange(int(lo), max(int(lo) + 1, int(hi))))

    first = {}
    for a in legit:
        role[a] = "legit"
        first[a] = at(0, span * 0.25)
        edge(first[a] - timedelta(seconds=60), "uses_device", a, own[a], confidence=_confidence(rng, "own"))
    for a in businesses:
        role[a] = "business"
    for h, d in zip(households, household_device):
        for i, a in enumerate(h):
            role[a] = "household"
            edge(first[a] - timedelta(seconds=30), "uses_device", a, d, confidence=_confidence(rng, "household"))
            if i:
                later = max(first[a], first[h[i - 1]])
                edge(later, "account_link", h[i - 1], a, confidence=_confidence(rng, "household"))
    for d in kiosks:
        for a in rng.sample(legit, _between(rng, p["kioskUsers"])):
            edge(at((first[a] - start).total_seconds(), span), "uses_device", a, d, confidence=_confidence(rng, "kiosk"))

    def merchant():
        return rng.choices(merchants, weights)[0]

    for a in legit:
        lo = (first[a] - start).total_seconds()
        for _ in range(_poisson(rng, p["merchantPaymentsMean"])):
            edge(at(lo, span), "payment", a, merchant(),
                 _lognormal(rng, p["legitAmountMedianMinor"], p["legitAmountLogSd"]), typology="legit")
        for _ in range(_poisson(rng, p["p2pPaymentsMean"])):
            home = next((h for h in households if a in h), None)
            peer = rng.choice([x for x in home if x != a]) if home and rng.random() < 0.7 else rng.choice(legit)
            if peer != a:
                edge(at(lo, span), "payment", a, peer,
                     _lognormal(rng, p["legitAmountMedianMinor"], p["legitAmountLogSd"]), typology="legit")
    for b in businesses:
        lo = (first[b] - start).total_seconds()
        for c in rng.sample(legit, _between(rng, p["businessCustomers"])):
            if c != b:
                edge(at(max(lo, (first[c] - start).total_seconds()), span), "payment", c, b,
                     _lognormal(rng, p["legitAmountMedianMinor"], p["legitAmountLogSd"]), typology="legit")
        for s in rng.sample(businesses + merchants[:50], _between(rng, p["businessSuppliers"])):
            if s != b:
                edge(at(lo, span), "payment", b, s,
                     _lognormal(rng, p["legitAmountMedianMinor"] * 3, p["legitAmountLogSd"]), typology="legit")

    for r, ring in enumerate(rings):
        opened = at(0, span * 0.5)
        for m in ring:
            role[m] = "mule"
            first[m] = opened + timedelta(seconds=rng.randrange(0, 3 * 86400))
            edge(first[m] - timedelta(seconds=60), "uses_device", m, own[m], confidence=_confidence(rng, "own"))
            for d in farms[r]:
                edge(first[m] + timedelta(seconds=rng.randrange(0, 86400)), "uses_device", m, d,
                     confidence=_confidence(rng, "farm"))
            for _ in range(_between(rng, p["muleDecoyPurchases"])):
                edge(at((first[m] - start).total_seconds(), span), "payment", m, merchant(),
                     _lognormal(rng, p["legitAmountMedianMinor"], p["legitAmountLogSd"]), typology="legit")
        for i in range(1, len(ring)):
            if rng.random() < p["ringLinkShare"]:
                edge(max(first[ring[i]], first[ring[i - 1]]) + timedelta(seconds=rng.randrange(0, 86400)),
                     "account_link", ring[i - 1], ring[i], confidence=_confidence(rng, "ringLink"))
        for v in rng.sample(legit, _between(rng, p["scamVictimsPerRing"])):
            for _ in range(_between(rng, p["scamPaymentsPerVictim"])):
                mule = rng.choice(ring)
                t = at((max(first[mule], first[v]) - start).total_seconds() + 3600, span)
                amount = _lognormal(rng, p["scamAmountMedianMinor"], p["scamAmountLogSd"])
                edge(t, "payment", v, mule, amount, typology="scam_victim_payment")
                t2 = t + timedelta(seconds=rng.randrange(p["forwardDelayHours"][0] * 3600 + 60,
                                                         p["forwardDelayHours"][1] * 3600 + 61))
                if t2 < end:
                    others = [x for x in ring if x != mule]
                    dst = rng.choice(others) if others and rng.random() < p["forwardToMuleShare"] else merchant()
                    share = rng.uniform(*p["forwardShare"])
                    edge(t2, "payment", mule, dst, max(100, int(amount * share)), typology="mule_forwarding")

    for c, d in enumerate(crews):
        for v in rng.sample(legit, _between(rng, p["atoVictimsPerCrew"])):
            role[v] = "ato_victim"
            t = at((first[v] - start).total_seconds() + 86400, span)
            edge(t, "uses_device", v, d, confidence=_confidence(rng, "ato"))
            for _ in range(_between(rng, p["atoPaymentsPerVictim"])):
                t2 = t + timedelta(seconds=rng.randrange(60, 6 * 3600))
                if t2 < end:
                    dst = rng.choice(rng.choice(rings)) if rng.random() < p["atoToMuleShare"] else merchant()
                    edge(t2, "payment", v, dst, _lognormal(rng, p["atoAmountMedianMinor"], p["atoAmountLogSd"]),
                         typology="account_takeover")

    for a in bust:
        role[a] = "bust_out"
        first[a] = at(0, span * 0.6)
        edge(first[a] - timedelta(seconds=60), "uses_device", a, own[a], confidence=_confidence(rng, "own"))
        t = first[a]
        for _ in range(_between(rng, p["bustOutOrdinaryPurchases"])):
            t = t + timedelta(seconds=rng.randrange(3600, 4 * 86400))
            if t < end:
                edge(t, "payment", a, merchant(), _lognormal(rng, p["legitAmountMedianMinor"], p["legitAmountLogSd"]),
                     typology="legit")
        for _ in range(_between(rng, p["bustOutLargePayments"])):
            t = t + timedelta(seconds=rng.randrange(600, 2 * 86400))
            if t < end:
                edge(t, "payment", a, merchant(), _lognormal(rng, p["bustOutAmountMedianMinor"], p["bustOutAmountLogSd"]),
                     typology="bust_out")

    raw = [e for e in raw if start <= e["t"] < end and e["from"] != e["to"]]
    raw.sort(key=lambda e: (e["t"], e["tie"]))
    edges, labels = [], []
    for k, e in enumerate(raw):
        eid = f"{prefix}-e{k:06d}"
        edges.append({"id": eid, "tenantId": TENANT, "at": _iso(e["t"]), "kind": e["kind"], "from": e["from"],
                      "to": e["to"], "amountMinor": None if e["amount"] is None else str(e["amount"]),
                      "confidence": e["confidence"]})
        if e["kind"] == "payment":
            truth_payment[eid] = e["typology"]
            if e["typology"] == "legit":
                lab_at, lab = e["t"] + timedelta(days=LEGIT_LABEL_DAYS), "legit"
            else:
                delay = 86400 + rng.expovariate(1.0 / (FRAUD_LABEL_DELAY_MEAN_DAYS * 86400))
                lab_at, lab = e["t"] + timedelta(seconds=int(delay)), "fraud"
            labels.append({"transactionId": eid, "tenantId": TENANT, "label": lab, "labelledAt": _iso(lab_at)})
    entities = sorted({x for e in edges for x in (e["from"], e["to"])})
    return {"prefix": prefix, "start": _iso(start), "activeEnd": _iso(end), "edges": edges, "labels": labels,
            "entities": entities, "truth": {"paymentTypology": truth_payment, "accountRole": role}}


def _poisson(rng, mean):
    limit, k, prod = math.exp(-mean), 0, rng.random()
    while prod > limit:
        k += 1
        prod *= rng.random()
    return k


def utc(text):
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
