"""GF-M04 per-tenor readback: every retained score recomputed from the retained origins and draws (#117).

Read-only and standard-library only. Nothing is regenerated, rescored or rewritten, and neither the study module nor its
scoring helpers are imported: the median, the 80% band, the squared error, CRPS and the energy score are recomputed
here from `generatedFullCurvesBp`, and the forward-implied baseline is rederived in exact rationals from `currentBp`.

The registered criterion is the paired joint energy score, which passed in both attempts. The per-tenor point errors
are descriptive. They are pinned as exact sums so that the worse point forecasts of the conditional joint method stay
visible beside that pass, and so that the readback table in GFM04-TENOR-READBACK.md cannot drift from the bytes.
"""
from fractions import Fraction
import hashlib
import json
import math
from pathlib import Path
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
PROTOCOL = EVALUATION / "protocols" / "gfm04-joint-scenarios-v1.json"
RESULTS = EVALUATION / "results" / "gfm04-joint-scenarios"
READBACK = EVALUATION / "GFM04-TENOR-READBACK.md"
PROTOCOL_SHA256 = "0b16194e6641bb53c4611f38acb48a443b860384527aaae51bfbe48bdce40b64"
STAGES = ("development", "final")
GENERATED = ("pooledJoint", "conditionalJoint", "conditionalIndependent")
METHODS = GENERATED + ("unchanged", "forwardImplied")
TOLERANCE = 1e-9

# Exact per-tenor sums over the retained origins, in scored-tenor order (12, 60, 120 months):
# sum of squared point errors (bp^2), origins inside the 80% band, and the summed 80% band width (bp).
PINNED = {
    "development": {
        "pooledJoint": (("31477", "23118", "19214"), (18, 19, 21), (2524, 2206, 1990)),
        "conditionalJoint": (("46751", "38091", "31808"), (22, 20, 19), (1936, 1687, 1649)),
        "conditionalIndependent": (("44838", "30568", "26660"), (20, 20, 19), (2020, 1750, 1661)),
        "unchanged": (("29949", "22217", "18409"), (1, 0, 0), (0, 0, 0)),
        "forwardImplied": (("86672/3", "66035/3", "18491"), (0, 0, 0), (0, 0, 0)),
    },
    "final": {
        "pooledJoint": (("61725", "44227", "45192"), (52, 54, 52), (6100, 5479, 5119)),
        "conditionalJoint": (("74091", "57818", "56926"), (47, 48, 49), (5017, 4361, 4062)),
        "conditionalIndependent": (("75882", "57614", "44699"), (44, 48, 49), (4989, 4315, 4116)),
        "unchanged": (("58492", "42766", "43842"), (2, 3, 1), (0, 0, 0)),
        "forwardImplied": (("180101/3", "129034/3", "44106"), (0, 0, 0), (0, 0, 0)),
    },
}


def nearest_rank(values, q):
    """Nearest-rank empirical quantile: the ceil(q * n)-th smallest value."""
    ordered = sorted(values)
    return ordered[max(1, math.ceil(Fraction(q) * len(ordered))) - 1]


def pairwise_crps(values, y):
    """CRPS by its pairwise definition E|X - y| - E|X - X'| / 2, in exact rationals."""
    n = len(values)
    spread = sum(abs(a - b) for a in values for b in values)
    return Fraction(sum(abs(x - y) for x in values), n) - Fraction(spread, 2 * n * n)


def norm(a, b):
    return math.sqrt(sum((x - z) ** 2 for x, z in zip(a, b, strict=True)))


def energy_score(paths, truth):
    """E||X - y|| - E||X - X'|| / 2 over the empirical paths, each pair taken in both orders."""
    n = len(paths)
    spread = sum(norm(a, b) for a in paths for b in paths)
    return sum(norm(path, truth) for path in paths) / n - spread / (2 * n * n)


def rate_time(current, tenors, months):
    """r*t (bp * months) at `months`: linear between knots, first knot's zero rate held flat before it."""
    if months < tenors[0]:
        return Fraction(current[0]) * months
    for (m0, r0), (m1, r1) in zip(zip(tenors, current), zip(tenors[1:], current[1:])):
        if m0 <= months <= m1:
            w = Fraction(months - m0, m1 - m0)
            return (1 - w) * r0 * m0 + w * r1 * m1
    raise ValueError("no extrapolation past the last knot")


def forward_implied(current, tenors, horizon, tenor):
    """Continuous-compounding zero rate (bp) for `tenor` months starting `horizon` months ahead."""
    return (rate_time(current, tenors, horizon + tenor) - rate_time(current, tenors, horizon)) / tenor


class TenorReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = PROTOCOL.read_bytes()
        cls.plan = json.loads(cls.raw)
        cls.indices = [cls.plan["tenors"].index(tenor) for tenor in cls.plan["scoredTenors"]]
        cls.attempts = {stage: json.loads((RESULTS / f"{stage}-attempt-1.json").read_bytes()) for stage in STAGES}
        cls.recomputed = {stage: cls.recompute(attempt) for stage, attempt in cls.attempts.items()}

    @classmethod
    def forecasts(cls, row):
        """Scored-tenor paths of every method, rebuilt from the retained origin and draws only."""
        current = row["origin"]["currentBp"]
        paths = {method: [[path[i] for i in cls.indices] for path in row["generatedFullCurvesBp"][method]]
                 for method in GENERATED}
        paths["unchanged"] = [[current[i] for i in cls.indices]]
        paths["forwardImplied"] = [[forward_implied(current, cls.plan["tenors"], cls.plan["horizonMonths"], tenor)
                                    for tenor in cls.plan["scoredTenors"]]]
        return paths

    @classmethod
    def recompute(cls, attempt):
        rows = []
        for row in attempt["observations"]:
            truth = [row["actualBp"][i] for i in cls.indices]
            scores = {}
            for method, paths in cls.forecasts(row).items():
                tenors = []
                for column, y in zip(zip(*paths, strict=True), truth, strict=True):
                    low, median, high = (nearest_rank(column, q) for q in ("0.1", "0.5", "0.9"))
                    tenors.append({"squaredErrorBp": (Fraction(median) - y) ** 2, "coverage80": int(low <= y <= high),
                                   "widthBp": Fraction(high) - Fraction(low), "crpsBp": pairwise_crps(column, y)})
                scores[method] = {"energyBp": energy_score(paths, truth), "uniquePaths": len({tuple(p) for p in paths}),
                                  "tenors": tenors}
            rows.append(scores)
        return rows

    def test_readback_binds_the_registered_protocol(self):
        self.assertEqual(hashlib.sha256(self.raw).hexdigest(), PROTOCOL_SHA256)
        self.assertEqual(self.plan["tenors"], [12, 60, 120, 240])
        self.assertEqual(self.plan["scoredTenors"], [12, 60, 120])
        self.assertEqual((self.plan["compounding"], self.plan["horizonMonths"]), ("continuous", 1))
        for stage, attempt in self.attempts.items():
            with self.subTest(stage=stage):
                self.assertEqual(attempt["protocolSha256"], PROTOCOL_SHA256)
                self.assertEqual(len(attempt["observations"]), self.plan["data"][stage]["size"])
                self.assertEqual(list(attempt["summary"]), list(METHODS))
                for row in attempt["observations"]:
                    self.assertEqual(sorted(row["generatedFullCurvesBp"]), sorted(GENERATED))
                    for paths in row["generatedFullCurvesBp"].values():
                        self.assertEqual(len(paths), self.plan["draws"])
                        self.assertTrue(all(len(path) == len(self.plan["tenors"]) for path in paths))

    def test_every_retained_row_score_recomputes_from_the_draws(self):
        for stage, attempt in self.attempts.items():
            for row, recomputed in zip(attempt["observations"], self.recomputed[stage], strict=True):
                for method in METHODS:
                    retained, expected = row["scores"][method], recomputed[method]
                    with self.subTest(stage=stage, origin=row["origin"]["id"], method=method):
                        self.assertAlmostEqual(retained["energyBp"], expected["energyBp"], delta=TOLERANCE)
                        self.assertEqual(retained["uniquePaths"], expected["uniquePaths"])
                        self.assertEqual(len(retained["tenors"]), len(expected["tenors"]))
                        for got, want in zip(retained["tenors"], expected["tenors"], strict=True):
                            self.assertEqual(got["coverage80"], want["coverage80"])
                            for name in ("squaredErrorBp", "widthBp", "crpsBp"):
                                self.assertAlmostEqual(got[name], float(want[name]), delta=TOLERANCE, msg=name)

    def test_every_summary_metric_recomputes_from_the_independent_rows(self):
        for stage, attempt in self.attempts.items():
            rows = self.recomputed[stage]
            n = len(rows)
            for method in METHODS:
                summary = attempt["summary"][method]
                with self.subTest(stage=stage, method=method):
                    self.assertAlmostEqual(summary["energyBp"], sum(r[method]["energyBp"] for r in rows) / n,
                                           delta=TOLERANCE)
                    for j, tenor in enumerate(self.plan["scoredTenors"]):
                        retained = summary["tenors"][str(tenor)]
                        column = [r[method]["tenors"][j] for r in rows]
                        self.assertAlmostEqual(retained["rmseBp"],
                                               math.sqrt(sum(c["squaredErrorBp"] for c in column) / n), delta=TOLERANCE)
                        for name in ("coverage80", "widthBp", "crpsBp"):
                            self.assertAlmostEqual(retained[name], float(sum(c[name] for c in column) / n),
                                                   delta=TOLERANCE, msg=name)

    def test_paired_energy_metric_recomputes_from_the_independent_rows(self):
        for stage, attempt in self.attempts.items():
            rows = self.recomputed[stage]
            delta = sum(r["conditionalJoint"]["energyBp"] - r["unchanged"]["energyBp"] for r in rows) / len(rows)
            (metric,) = [m for m in attempt["contract"]["metrics"] if m["id"] == "joint-energy-difference"]
            with self.subTest(stage=stage):
                self.assertAlmostEqual(metric["value"], delta, delta=TOLERANCE)
                self.assertEqual(metric["interval"], [attempt["pairedEnergyInterval"]["lower"],
                                                      attempt["pairedEnergyInterval"]["upper"]])

    def test_baseline_points_rederive_from_the_current_curve(self):
        checked = 0
        for stage, attempt in self.attempts.items():
            for row in attempt["observations"]:
                current = row["origin"]["currentBp"]
                (unchanged,) = row["benchmarksBp"]["unchanged"]
                (forward,) = row["benchmarksBp"]["forwardImplied"]
                self.assertEqual(unchanged, [current[i] for i in self.indices])
                for retained, tenor in zip(forward, self.plan["scoredTenors"], strict=True):
                    exact = forward_implied(current, self.plan["tenors"], self.plan["horizonMonths"], tenor)
                    self.assertAlmostEqual(retained, float(exact), delta=TOLERANCE,
                                           msg=f"{stage} {row['origin']['id']} {tenor}")
                    checked += 1
        self.assertEqual(checked, 3 * (24 + 60))

    def test_forward_implied_hand_check(self):
        # final-0, 12 months: r*t at 13 months is (47*(-33*12) + 1*(7*60))/48 = -379 bp-months, and the flat short
        # end gives -33 at 1 month, so the forward rate is (-379 + 33) / 12 = -173/6 bp.
        (row,) = [r for r in self.attempts["final"]["observations"] if r["origin"]["id"] == "final-0"]
        self.assertEqual(row["origin"]["currentBp"], [-33, 7, 27, 57])
        self.assertEqual(forward_implied(row["origin"]["currentBp"], self.plan["tenors"], 1, 12), Fraction(-173, 6))
        self.assertAlmostEqual(row["benchmarksBp"]["forwardImplied"][0][0], -173 / 6, delta=TOLERANCE)

    def test_negative_held_out_yields_keep_the_continuous_discount_sign_rule(self):
        # DF = exp(-r t): above one iff the zero rate is negative, exactly one at zero. Rates stay inside the
        # producer's parse domain of -2000 to 10000 bp, so no held-out curve needed a positive-yield assumption.
        self.assertIn("Negative yields are permitted.", " ".join(self.plan["limitations"]))
        counts = {"negative": 0, "zero": 0, "positive": 0}
        for attempt in self.attempts.values():
            for row in attempt["observations"]:
                curves = [row["origin"]["currentBp"], row["actualBp"]]
                curves += [path for paths in row["generatedFullCurvesBp"].values() for path in paths]
                for values in curves:
                    for tenor, rate in zip(self.plan["tenors"], values, strict=True):
                        self.assertIsInstance(rate, int)
                        self.assertTrue(-2000 <= rate <= 10000)
                        exponent = -Fraction(rate, 10_000) * Fraction(tenor, 12)
                        df = math.exp(exponent)
                        if rate < 0:
                            counts["negative"] += 1
                            self.assertGreater(exponent, 0)
                            self.assertGreater(df, 1)
                        elif rate == 0:
                            counts["zero"] += 1
                            self.assertEqual(df, 1)
                        else:
                            counts["positive"] += 1
                            self.assertLess(df, 1)
                        self.assertAlmostEqual(-math.log(df) * 12 / tenor * 10_000, rate, delta=1e-6)
        self.assertGreater(counts["negative"], 0)
        self.assertGreater(counts["zero"], 0)
        self.assertGreater(counts["positive"], 0)

    def test_pinned_per_tenor_sums(self):
        for stage, by_method in PINNED.items():
            rows = self.recomputed[stage]
            for method, (squared, covered, width) in by_method.items():
                with self.subTest(stage=stage, method=method):
                    columns = [[r[method]["tenors"][j] for r in rows] for j in range(len(self.indices))]
                    self.assertEqual([sum(c["squaredErrorBp"] for c in col) for col in columns],
                                     [Fraction(s) for s in squared])
                    self.assertEqual([sum(c["coverage80"] for c in col) for col in columns], list(covered))
                    self.assertEqual([sum(c["widthBp"] for c in col) for col in columns], list(width))

    def test_worse_point_forecasts_stay_beside_the_passed_energy_criterion(self):
        for stage, attempt in self.attempts.items():
            with self.subTest(stage=stage):
                self.assertEqual(attempt["status"], "passed")
                self.assertEqual(attempt["contract"]["criterionOutcomes"]["joint-energy-difference"], "passed")
                self.assertLess(attempt["pairedEnergyInterval"]["upper"], 0)
                squared, _, _ = zip(*(PINNED[stage][m] for m in ("conditionalJoint", "unchanged")))
                model, unchanged = ([Fraction(s) for s in sums] for sums in squared)
                self.assertTrue(all(m > u for m, u in zip(model, unchanged, strict=True)))

    def test_readback_document_matches_the_recomputed_table(self):
        text = READBACK.read_text(encoding="utf-8")
        found = {}
        for line in text.splitlines():
            cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
            if len(cells) == 7 and cells[0] in STAGES and cells[1].strip("`") in METHODS:
                found[(cells[0], cells[1].strip("`"), int(cells[2]))] = cells[3:]
        expected = {}
        for stage in STAGES:
            rows = self.recomputed[stage]
            n = len(rows)
            for method in METHODS:
                for j, tenor in enumerate(self.plan["scoredTenors"]):
                    column = [r[method]["tenors"][j] for r in rows]
                    expected[(stage, method, tenor)] = [
                        f"{math.sqrt(sum(c['squaredErrorBp'] for c in column) / n):.2f}",
                        f"{sum(c['coverage80'] for c in column)}/{n}",
                        f"{float(sum(c['widthBp'] for c in column) / n):.2f}",
                        f"{float(sum(c['crpsBp'] for c in column) / n):.2f}",
                    ]
        self.assertEqual(found, expected)
        for stage, attempt in self.attempts.items():
            interval = attempt["pairedEnergyInterval"]
            self.assertIn(f"[{interval['lower']:.2f}, {interval['upper']:.2f}]", text)


if __name__ == "__main__":
    unittest.main()
