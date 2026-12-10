"""Deterministic, invented public panel for GF-M67-WF. All returns are synthetic."""
from datetime import date, timedelta
from random import Random

VERSION = "synthetic-multifactor-panel-1.0.0"
FACTORS = ("value", "quality", "momentum")
SECTORS = ("financials", "industrials", "technology", "utilities")


def panel(protocol, stage):
    rng = Random(protocol["partitions"][stage]["seed"])
    prefix = protocol["partitions"][stage]["prefix"]
    specs = protocol["partitions"][stage]["windows"]
    ids = [f"{prefix}-{i:02d}" for i in range(protocol["universeSize"])]
    universe = [{"id": sec, "sector": SECTORS[i % 4],
                 "eligibleFrom": specs[0]["cutoff"], "eligibleTo": None}
                for i, sec in enumerate(ids)]
    persistent = [[rng.randint(-16, 16) for _ in FACTORS] for _ in ids]
    filings, outcomes = [], {}

    def file(sec, factor, value, period, published, vintage):
        return {"securityId": sec, "factor": factor, "value": str(value),
                "periodEnd": period.isoformat(), "publishedDate": published.isoformat(),
                "sourceId": f"{sec}-{factor}-{period.isoformat()}-{vintage}"}

    for j, spec in enumerate(specs):
        cutoff = date.fromisoformat(spec["cutoff"])
        period = cutoff - timedelta(days=8)
        signals = [[base + rng.randint(-12, 12) for base in row] for row in persistent]
        signals[4] = signals[0].copy()
        returns = {}
        for i, sec in enumerate(ids):
            value, quality, momentum = signals[i]
            noise = rng.randint(-340, 340)
            bps = 5 * value + 4 * quality + 6 * momentum + 6 * (i % 4 - 1) + noise
            returns[sec] = f"{bps / 10000:.4f}"
            if i == 39:
                continue  # Eligible name with no observable factors.
            measurements = (42 - value, 30 + quality, momentum + (220 if i == 11 else 0))
            for k, (factor, reading) in enumerate(zip(FACTORS, measurements)):
                if (i, k) == (38, 1) or (i, k, j) == (8, 1, 1):
                    continue  # Partial missing quality, or no new filing before the revision catches up.
                filings.append(file(sec, factor, reading, period, cutoff - timedelta(days=(i % 3)), 1))
                if (i, k, j) == (8, 1, 0):
                    filings.append(file(sec, factor, reading + 80, period, cutoff + timedelta(days=1), 2))
        outcomes[spec["id"]] = returns
    return {"universe": universe, "observations": filings, "forwardReturns": outcomes}
