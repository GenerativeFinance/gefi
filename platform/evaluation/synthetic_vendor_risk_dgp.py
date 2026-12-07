"""Explicit synthetic vendor population for the GF-M09 incident-replay experiment (#122).

`synthetic-vendor-risk-dgp-1.0.0`. Everything here is invented: no supplier, contract, incident or
spend data is used, and results on it describe this process only.

Each vendor has a latent monthly fragility `x` (logit scale) that follows an AR(1) around a
vendor mean (category shift plus vendor effect). From it:

* material incidents: each month Bernoulli(sigmoid(x)), on a uniform day of the month;
* minor incidents: each month Bernoulli(sigmoid(x + MINOR_SHIFT));
* report delay: 0-30 days after occurrence (uniform);
* financial evidence: a questionnaire or filing every `cadence` months (category dependent, some
  vendors skip a cycle), riskScore = sigmoid(x_t + FIN_SHIFT + noise), rounded to 2 places;
* cyber evidence: yearly for vendors that provide it (category-dependent share), riskScore from a
  vendor cyber posture that is correlated with the vendor mean, not with the monthly path;
* spend: lognormal, independent of fragility (so spend concentration carries no incident signal).

Some vendors are pending or rejected and are excluded by the producer. `truth` (latent means) is
returned for descriptive use only and never given to a scoring method.
"""
from __future__ import annotations

import math
import random
from datetime import date, timedelta

VERSION = "synthetic-vendor-risk-dgp-1.0.0"
START = date(2026, 1, 1)
MONTHS = 36
CATEGORIES = {
    # mean shift on logit scale, financial cadence (months), skip probability, cyber-provider share
    "cloud": {"shift": 0.2, "cadence": 6, "skip": 0.10, "cyberShare": 0.9},
    "payments": {"shift": 0.3, "cadence": 6, "skip": 0.15, "cyberShare": 0.85},
    "logistics": {"shift": 0.0, "cadence": 12, "skip": 0.30, "cyberShare": 0.4},
    "facilities": {"shift": -0.3, "cadence": 12, "skip": 0.40, "cyberShare": 0.2},
    "software": {"shift": 0.1, "cadence": 6, "skip": 0.20, "cyberShare": 0.75},
    "consulting": {"shift": -0.2, "cadence": 12, "skip": 0.35, "cyberShare": 0.3},
}
PARAMS = {
    "vendors": 1200, "unapprovedShare": 0.12, "baseMean": -4.0, "vendorSd": 0.7, "ar": 0.85, "innovationSd": 0.35,
    "minorShift": 1.2, "finShift": 2.5, "finNoiseSd": 0.6, "cyberShift": 2.0, "cyberCorrelation": 0.5,
    "cyberNoiseSd": 0.5, "reportDelayDays": [0, 30], "spendMedianMinor": 5000000, "spendLogSd": 1.2,
}


def _sigmoid(z):
    return 1.0 / (1.0 + math.exp(-z))


def _month_start(m):
    y, mo = divmod(m, 12)
    return date(START.year + y, START.month + mo, 1)


def _month_days(m):
    return (_month_start(m + 1) - _month_start(m)).days


def population(seed):
    """Vendors, evidence and incidents for MONTHS months from START."""
    p = PARAMS
    rng = random.Random(f"{VERSION}/{seed}")
    cats = sorted(CATEGORIES)
    ids = [f"V{i:04d}" for i in range(p["vendors"])]
    rng.shuffle(ids)
    vendors, evidence, incidents, truth = [], [], [], {}
    for n, vid in enumerate(sorted(ids)):
        cat = cats[rng.randrange(len(cats))]
        c = CATEGORIES[cat]
        mean = p["baseMean"] + c["shift"] + rng.gauss(0.0, p["vendorSd"])
        posture = p["cyberCorrelation"] * (mean - p["baseMean"]) + math.sqrt(1 - p["cyberCorrelation"] ** 2) * rng.gauss(0, p["vendorSd"])
        status = "approved" if rng.random() >= p["unapprovedShare"] else rng.choice(["pending", "rejected"])
        vendors.append({"id": vid, "legalName": f"Synthetic Supplier {vid}", "taxId": f"TX{vid}",
                        "country": rng.choice(["DE", "FR", "GB", "NL", "US", "IE"]), "category": cat,
                        "approvalStatus": status,
                        "annualSpendMinor": max(1, int(p["spendMedianMinor"] * math.exp(rng.gauss(0, p["spendLogSd"]))))})
        truth[vid] = {"category": cat, "latentMean": mean, "cyberPosture": posture}
        x = mean + rng.gauss(0.0, p["innovationSd"] / math.sqrt(1 - p["ar"] ** 2))
        phase = rng.randrange(c["cadence"])
        cyber = rng.random() < c["cyberShare"]
        cyber_month = rng.randrange(12)
        k_ev = k_inc = 0
        for m in range(MONTHS):
            x = mean + p["ar"] * (x - mean) + rng.gauss(0.0, p["innovationSd"])
            first, days = _month_start(m), _month_days(m)
            for severity, shift in (("material", 0.0), ("minor", p["minorShift"])):
                if rng.random() < _sigmoid(x + shift):
                    occurred = first + timedelta(days=rng.randrange(days))
                    reported = occurred + timedelta(days=rng.randint(*p["reportDelayDays"]))
                    k_inc += 1
                    incidents.append({"id": f"I{vid}-{k_inc:03d}", "vendorId": vid, "occurredOn": occurred.isoformat(),
                                      "reportedOn": reported.isoformat(), "severity": severity})
            if m % c["cadence"] == phase and rng.random() >= c["skip"]:
                score = _sigmoid(x + p["finShift"] + rng.gauss(0, p["finNoiseSd"]))
                k_ev += 1
                evidence.append({"id": f"E{vid}-{k_ev:03d}", "vendorId": vid, "component": "financial",
                                 "observedOn": (first + timedelta(days=rng.randrange(days))).isoformat(),
                                 "riskScore": f"{score:.2f}", "source": "synthetic-financial-questionnaire"})
            if cyber and m % 12 == cyber_month:
                score = _sigmoid(p["baseMean"] + posture + p["cyberShift"] + rng.gauss(0, p["cyberNoiseSd"]))
                k_ev += 1
                evidence.append({"id": f"E{vid}-{k_ev:03d}", "vendorId": vid, "component": "cyber",
                                 "observedOn": (first + timedelta(days=rng.randrange(days))).isoformat(),
                                 "riskScore": f"{score:.2f}", "source": "synthetic-cyber-assessment"})
    return {"vendors": vendors, "evidence": evidence, "incidents": incidents, "truth": truth,
            "start": START.isoformat(), "end": (_month_start(MONTHS) - timedelta(days=1)).isoformat()}
