"""#195 (GF-M83): retention decay, balance runoff and rate-scenario boundaries of deposit-behavior-1.0.0.

Each check recomputes the expected value here with exact ``Fraction`` arithmetic, written from the declared rules in
the module docstring and declaration, without calling the producer's helpers. Standard library only (this directory
also runs under a bare interpreter). No producer, declaration, fixture or registered-result change; synthetic seeded
panels, not empirical evidence. GF-M83 stays ``not_run`` for forecast accuracy.

* Decay: Kaplan-Meier survival from opening with customer closure as the event and migration censored; the
  migration-as-exit curve is never above it; both are non-increasing; horizons with nobody at risk are
  ``beyond_follow_up``.
* Runoff: an account exited on or before a date carries zero balance there; otherwise its latest snapshot on or
  before the date. Reference-to-cutoff runoff decomposes exactly into exited balances and open-account changes.
* Scenario boundaries: rising, falling and round-trip policy regimes; two rate changes are ``unavailable``, three
  are estimated; a round trip has no cumulative beta; the cutoff day is included and the next day excluded.
"""
from datetime import date, timedelta
from fractions import Fraction
import random
import unittest

from gefi_quant.deposit_behavior import deposit_behavior

CUTOFF, REFERENCE = date(2026, 12, 31), date(2026, 6, 30)
HORIZONS = [30, 90, 180, 365, 730]


def _frac(r):
    return None if r is None else Fraction(int(r["numerator"]), int(r["denominator"]))


def _panel(rng, segments=("retail", "sme")):
    accounts, rates = [], []
    for s in segments:
        policy = deposit = 0
        when = date(2025, 1, 1)
        for _ in range(rng.randint(0, 8)):
            when += timedelta(days=rng.randint(20, 60))
            move = rng.choice((-2500, 0, 2500, 5000))
            policy += move
            deposit += round(Fraction(move * rng.randint(0, 10), 10))
            rates.append({"segment": s, "date": when.isoformat(), "depositRatePpm": int(deposit), "policyRatePpm": policy})
        for n in range(rng.randint(0, 14)):
            opened = CUTOFF - timedelta(days=rng.randint(0, 800))
            exit_ = None
            if rng.random() < 0.6:
                gone = opened + timedelta(days=rng.randint(0, 500))
                exit_ = {"date": gone.isoformat(), "kind": rng.choice(("customer_closure", "internal_migration"))}
            snaps, seen = [], set()
            for _ in range(rng.randint(0, 5)):
                d = opened + timedelta(days=rng.randint(0, 700))
                if d in seen:
                    continue
                seen.add(d)
                bal = rng.randint(0, 50_000)
                snaps.append({"date": d.isoformat(), "balanceMinor": str(bal), "surgeMinor": str(rng.randint(0, bal))})
            accounts.append({"id": f"{s}-{n}", "segment": s, "openDate": opened.isoformat(), "exit": exit_, "snapshots": snaps})
    return {"requestedAssurance": "none", "currency": "EUR", "minorDigits": 2, "informationCutoff": CUTOFF.isoformat(),
            "balanceReferenceDate": REFERENCE.isoformat(), "surgeDefinitionId": "synthetic-surge-v1",
            "retentionHorizonsDays": HORIZONS, "segments": list(segments), "rateObservations": rates, "accounts": accounts}


def _known(acct):
    """What is known at the cutoff: (open date, exit date or None, exit kind, snapshots on or before the cutoff)."""
    opened = date.fromisoformat(acct["openDate"])
    gone = kind = None
    if acct["exit"] and date.fromisoformat(acct["exit"]["date"]) <= CUTOFF:
        gone, kind = date.fromisoformat(acct["exit"]["date"]), acct["exit"]["kind"]
    snaps = sorted((date.fromisoformat(s["date"]), int(s["balanceMinor"]), int(s["surgeMinor"]))
                   for s in acct["snapshots"] if date.fromisoformat(s["date"]) <= CUTOFF)
    return opened, gone, kind, snaps


def _balance(known, when):
    _, gone, _, snaps = known
    if gone is not None and gone <= when:
        return 0, 0
    last = (0, 0)
    for d, b, s in snaps:
        if d <= when:
            last = (b, s)
    return last


def _km(rows, horizon):
    s = Fraction(1)
    for t in sorted({d for d, e in rows if e and d <= horizon}):
        at_risk = sum(1 for d, _ in rows if d >= t)
        s *= Fraction(at_risk - sum(1 for d, e in rows if e and d == t), at_risk)
    return s


class DecayAndRunoff(unittest.TestCase):
    def test_seeded_retention_decay_and_balance_runoff(self):
        rng = random.Random(19_500)
        checked = dict(horizons=0, beyond=0, migration_gap=0, exited_runoff=0)
        for trial in range(150):
            panel = _panel(rng)
            out = deposit_behavior(panel)
            for seg in out["segments"]:
                accts = [_known(a) for a in panel["accounts"] if a["segment"] == seg["segment"]
                         and date.fromisoformat(a["openDate"]) <= CUTOFF]
                rows = [(((g or CUTOFF) - o).days, k == "customer_closure") for o, g, k, _ in accts]
                rows_alt = [(((g or CUTOFF) - o).days, k is not None) for o, g, k, _ in accts]
                ctx = (trial, seg["segment"])
                self.assertEqual(seg["accounts"]["inCohort"], len(accts), ctx)

                # Decay.
                previous = previous_alt = Fraction(1)
                for got, alt in zip(seg["retention"]["atHorizons"], seg["retentionMigrationAsExit"]):
                    h = got["day"]
                    checked["horizons"] += 1
                    self.assertEqual(_frac(got["survival"]), _km(rows, h), ctx)
                    self.assertEqual(_frac(alt["survival"]), _km(rows_alt, h), ctx)
                    self.assertLessEqual(_frac(got["survival"]), previous, ctx)
                    self.assertLessEqual(_frac(alt["survival"]), previous_alt, ctx)
                    self.assertLessEqual(_frac(alt["survival"]), _frac(got["survival"]), ctx)
                    checked["migration_gap"] += _frac(alt["survival"]) < _frac(got["survival"])
                    at_risk = sum(1 for d, _ in rows if d >= h)
                    self.assertEqual(got["atRisk"], at_risk, ctx)
                    self.assertEqual(got["status"], "estimated" if at_risk else "beyond_follow_up", ctx)
                    checked["beyond"] += not at_risk
                    previous, previous_alt = _frac(got["survival"]), _frac(alt["survival"])
                if not accts:
                    self.assertEqual(seg["retention"]["atHorizons"], [], ctx)

                # Runoff: balances, and the exact decomposition of the reference-to-cutoff change.
                ref = [_balance(k, REFERENCE) for k in accts]
                cut = [_balance(k, CUTOFF) for k in accts]
                b = seg["balances"]
                self.assertEqual(int(b["allBalancesMinor"]["reference"]), sum(x for x, _ in ref), ctx)
                self.assertEqual(int(b["allBalancesMinor"]["cutoff"]), sum(x for x, _ in cut), ctx)
                self.assertEqual(int(b["excludingSurgeMinor"]["reference"]), sum(x - y for x, y in ref), ctx)
                self.assertEqual(int(b["excludingSurgeMinor"]["cutoff"]), sum(x - y for x, y in cut), ctx)
                exited = [i for i, (_, g, _, _) in enumerate(accts) if g is not None and REFERENCE < g <= CUTOFF]
                runoff = sum(ref[i][0] for i in exited)
                checked["exited_runoff"] += runoff > 0
                for i in exited:
                    self.assertEqual(cut[i], (0, 0), ctx)
                stayed = sum(cut[i][0] - ref[i][0] for i in range(len(accts)) if i not in exited)
                self.assertEqual(int(b["allBalancesMinor"]["cutoff"]) - int(b["allBalancesMinor"]["reference"]),
                                 stayed - runoff, ctx)
                total = sum(x for x, _ in ref)
                expected_growth = Fraction(sum(x for x, _ in cut), total) - 1 if total else None
                self.assertEqual(_frac(b["allBalancesMinor"]["growth"]), expected_growth, ctx)
                self.assertEqual(b["denominatorAccounts"], len(accts), ctx)
        for name, count in checked.items():
            with self.subTest(branch=name):
                self.assertGreater(count, 0, checked)


def _regime(policy_path, deposit_path, start=date(2026, 1, 31)):
    rates = [{"segment": "retail", "date": (start + timedelta(days=30 * i)).isoformat(),
              "depositRatePpm": d, "policyRatePpm": p} for i, (p, d) in enumerate(zip(policy_path, deposit_path))]
    return {"requestedAssurance": "none", "currency": "EUR", "minorDigits": 2, "informationCutoff": CUTOFF.isoformat(),
            "balanceReferenceDate": REFERENCE.isoformat(), "surgeDefinitionId": "synthetic-surge-v1",
            "retentionHorizonsDays": [90], "segments": ["retail"], "rateObservations": rates, "accounts": []}


def _beta(panel):
    return deposit_behavior(panel)["segments"][0]["pricingBeta"]


class RateScenarioBoundaries(unittest.TestCase):
    def test_two_changes_unavailable_three_estimated(self):
        two = _beta(_regime([0, 10_000, 20_000], [0, 3_000, 6_000]))
        self.assertEqual((two["status"], two["reason"], two["observations"]), ("unavailable", "fewer_than_three_rate_changes", 2))
        self.assertEqual(_frac(two["cumulativeBeta"]), Fraction(3, 10))  # cumulative beta needs only a net move
        three = _beta(_regime([0, 10_000, 20_000, 25_000], [0, 3_000, 6_000, 7_500]))
        self.assertEqual((three["status"], three["observations"]), ("estimated", 3))
        self.assertEqual(_frac(three["beta"]), Fraction(3, 10))

    def test_rising_falling_and_round_trip_regimes(self):
        # Rising: dx = 10000, 10000, 5000; dy = 4000, 2000, 1000. Hand OLS: mean x 25000/3, mean y 7000/3,
        # Sxy = 10000*5000/3 + 10000*(-1000/3) + (-10000/3)*(-4000/3)
        dx, dy = [10_000, 10_000, 5_000], [4_000, 2_000, 1_000]
        mx, my = Fraction(sum(dx), 3), Fraction(sum(dy), 3)
        beta = sum((x - mx) * (y - my) for x, y in zip(dx, dy)) / sum((x - mx) ** 2 for x in dx)
        rising = _beta(_regime([0, 10_000, 20_000, 25_000], [0, 4_000, 6_000, 7_000]))
        self.assertEqual(_frac(rising["beta"]), beta)
        self.assertEqual(_frac(rising["cumulativeBeta"]), Fraction(7_000, 25_000))
        # Falling mirror: same slope and cumulative beta (pass-through is symmetric in this baseline).
        falling = _beta(_regime([25_000, 15_000, 5_000, 0], [7_000, 3_000, 1_000, 0]))
        self.assertEqual(_frac(falling["beta"]), beta)
        self.assertEqual(_frac(falling["cumulativeBeta"]), Fraction(7_000, 25_000))
        # Round trip: net policy move zero -> no cumulative beta, while the OLS slope still exists.
        trip = _beta(_regime([0, 10_000, 20_000, 10_000, 0], [0, 2_000, 4_000, 3_000, 1_000]))
        self.assertIsNone(trip["cumulativeBeta"])
        self.assertEqual(trip["status"], "estimated")
        # Flat policy: no variation.
        flat = _beta(_regime([5_000] * 5, [1_000, 1_100, 1_200, 1_300, 1_400]))
        self.assertEqual((flat["status"], flat["reason"], flat["cumulativeBeta"]), ("unavailable", "no_policy_rate_variation", None))

    def test_cutoff_day_included_next_day_excluded(self):
        base = _regime([0, 10_000, 20_000], [0, 3_000, 6_000], start=CUTOFF - timedelta(days=90))
        on_cutoff = dict(base, rateObservations=base["rateObservations"] + [
            {"segment": "retail", "date": CUTOFF.isoformat(), "depositRatePpm": 7_500, "policyRatePpm": 25_000}])
        after = dict(base, rateObservations=base["rateObservations"] + [
            {"segment": "retail", "date": (CUTOFF + timedelta(days=1)).isoformat(), "depositRatePpm": 7_500, "policyRatePpm": 25_000}])
        self.assertEqual(_beta(on_cutoff)["status"], "estimated")
        got = deposit_behavior(after)
        self.assertEqual(got["segments"][0]["pricingBeta"]["status"], "unavailable")
        self.assertEqual(got["excludedAfterCutoff"]["rateObservations"], 1)


if __name__ == "__main__":
    unittest.main()
