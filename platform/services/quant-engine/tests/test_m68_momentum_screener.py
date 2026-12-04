"""GF-M68 invariants: exclusion-window boundaries, no post-announcement consensus leakage, splits, delistings."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.momentum_screener import momentum_screener
from reference_study import execute


def px(sec, date, close):
    return {"securityId": sec, "date": date, "close": close}


def earn(sec, date, actual, period="FY26Q4"):
    return {"securityId": sec, "fiscalPeriod": period, "announcementDate": date, "actualEps": actual, "sourceId": f"8-K-{sec}-{date}"}


def exp(sec, date, cons, disp, period="FY26Q4"):
    return {"securityId": sec, "fiscalPeriod": period, "snapshotDate": date, "consensusEps": cons, "dispersion": disp, "sourceId": f"consensus-{sec}-{date}"}


def base():
    return {"asOfDate": "2027-03-01", "lookbackDays": 365, "skipDays": 28, "priceToleranceDays": 3, "announcementLagDays": 1, "maxAnnouncementAgeDays": 120,
            "surpriseConvention": "standardised_by_dispersion",
            "securities": [{"id": s, "sector": sector, "listedFrom": "2020-01-01", "delistDate": d}
                           for s, sector, d in (("A", "tech", None), ("B", "tech", None), ("C", "energy", None), ("D", "energy", None), ("E", "tech", "2027-01-15"))],
            "prices": [px("A", "2026-03-01", "100"), px("A", "2027-02-01", "120"), px("A", "2027-02-02", "200"),
                       px("B", "2026-02-27", "50"), px("B", "2027-02-01", "45"),
                       px("C", "2026-03-01", "200"), px("C", "2027-02-01", "110"),
                       px("D", "2026-03-01", "10"), px("D", "2027-02-01", "13"),
                       px("E", "2026-03-01", "10"), px("E", "2027-01-14", "1")],
            "corporateActions": [{"securityId": "C", "exDate": "2026-09-01", "splitRatio": "2", "sourceId": "split-notice-C"}],
            "earnings": [earn("A", "2027-02-10", "1.1"), earn("B", "2027-02-10", "0.9"), earn("C", "2027-02-10", "1"), earn("D", "2027-02-10", "1.05")],
            "expectations": [exp("A", "2027-02-01", "1", "0.05"), exp("A", "2027-02-10", "1.2", "0.05"), exp("A", "2027-02-11", "1.2", "0.05"),
                             exp("B", "2027-02-01", "1", "0.1"), exp("C", "2027-02-01", "1", "0.1"), exp("D", "2027-02-01", "1", "0.1")],
            "market": {"indexId": "broad-index", "prices": [{"date": "2026-03-01", "close": "1000"}, {"date": "2027-02-01", "close": "800"}], "bearThreshold": "-0.1"},
            "topFraction": "0.5", "evaluation": None, "requestedAssurance": "none"}


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("reference-screen", base(),
        "Window 2026-03-01..2027-02-01. A 120/100-1=0.2 (the 2027-02-02 close is inside the skip window). B uses 2026-02-27 close: 45/50-1=-0.1. "
        "C split 2:1 => 200/2=100, 110/100-1=0.1. D 0.3. E delisted. SUE A (1.1-1)/0.05=2 using the 2027-02-01 snapshot only; B -1, C 0, D 0.5. "
        "Price pct B0 C1/3 A2/3 D1; surprise pct B0 C1/3 D2/3 A1; combined A=D=5/6, C 1/3, B 0. Index 800/1000-1=-0.2 < -0.1.",
        ("securities.0.priceMomentum.exact", f(1, 5)), ("securities.0.priceWindow.endPriceDate", "2027-02-01"),
        ("securities.1.priceMomentum.exact", f(-1, 10)), ("securities.1.priceWindow.startPriceDate", "2026-02-27"),
        ("securities.2.priceMomentum.exact", f(1, 10)), ("securities.0.earningsSurprise.exact", f(2)),
        ("securities.0.surpriseSource.expectationSnapshotDate", "2027-02-01"), ("coverage.postAnnouncementSnapshotsExcluded", 2),
        ("rankings.priceOnly", ["D", "A", "C", "B"]), ("rankings.surpriseOnly", ["A", "D", "C", "B"]), ("rankings.combined", ["A", "D", "C", "B"]),
        ("securities.0.combinedPercentile.exact", f(5, 6)), ("securities.0.agreement", "agree_high"), ("securities.2.agreement", "agree_low"),
        ("excluded.0", {"id": "E", "reason": "delisted_by_as_of"}), ("topBucket.ids", ["A", "D"]), ("topBucket.maxSectorShare.exact", f(1, 2)),
        ("crashRegime.flag", "elevated_momentum_crash_exposure_post_bear_market"))
    c = base(); c["skipDays"] = 27
    add("skip-boundary-moves", c, "With skip 27 the end is 2027-02-02, so A uses 200: 200/100-1 = 1.", ("securities.0.priceMomentum.exact", f(1)))
    c = base(); c["earnings"].append(earn("A", "2027-03-01", "5", "FY27Q1")); c["expectations"].append(exp("A", "2027-02-20", "1", "0.1", "FY27Q1"))
    add("announcement-delay", c, "A's 2027-03-01 announcement is not available until 2027-03-02 (lag 1): FY26Q4 surprise 2 remains.",
        ("securities.0.earningsSurprise.exact", f(2)), ("securities.0.surpriseSource.fiscalPeriod", "FY26Q4"))
    c = base(); c["expectations"] = [e for e in c["expectations"] if not (e["securityId"] == "B")]
    c["expectations"].append(exp("B", "2027-02-10", "1", "0.1"))
    add("only-leaky-snapshot", c, "B's only snapshot is on announcement day: no surprise, excluded from surprise ranking.",
        ("excluded.1", {"id": "B", "reason": "no_pre_announcement_expectation"}), ("rankings.surpriseOnly", ["A", "D", "C"]))
    c = base(); c["corporateActions"] = []
    add("missing-split-adjustment", c, "Without the split, C reads 110/200-1 = -0.45 (shows why splits matter).", ("securities.2.priceMomentum.exact", f(-9, 20)))
    return rows


class MomentumTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "momentum_screener", "entry": "momentum_screener", "cases": cases()})), 5)

    def test_future_prices_invisible(self):
        c = base(); c["prices"].append(px("D", "2027-03-02", "1"))
        self.assertEqual(momentum_screener(c)["securities"], momentum_screener(base())["securities"])

    def test_rebound_evaluation_and_baselines(self):
        c = base(); c["evaluation"] = {"forwardReturns": {"A": "-0.3", "B": "0.4", "C": "0.1", "D": "-0.2"}, "buckets": 2, "roundTripCost": "0.002",
                                       "outcomeStartDate": "2027-03-02"}
        e = momentum_screener(c)["evaluation"]
        # Rebound: winners A,D lose and loser B gains: momentum crash in every baseline.
        for name in ("priceOnly", "surpriseOnly", "combined"):
            self.assertLess(e[name]["quantiles"]["topMinusBottomAfterCost"], 0)
        self.assertAlmostEqual(e["combined"]["quantiles"]["topMinusBottom"], -0.25 - 0.25)

    def test_validation(self):
        for mutate, code in [(lambda c: c.update(skipDays=365), "INVALID_INTEGER"), (lambda c: c.update(surpriseConvention="raw"), "SURPRISE_CONVENTION"),
                             (lambda c: c["prices"].append(px("A", "2026-03-01", "1")), "DUPLICATE_PRICE")]:
            c = deepcopy(base()); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                momentum_screener(c)
            self.assertEqual(ctx.exception.code, code)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(momentum_screener(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
