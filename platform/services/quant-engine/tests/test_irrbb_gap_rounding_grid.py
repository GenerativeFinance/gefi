"""#194: the recorded rounding grid matches the pinned irrbb-1.0.0 producer and an independent exact-fraction gap.

The API reader test (apps/api/src/model-results/irrbb-readback.test.ts) reads these outputs; this keeps the fixture
honest. Synthetic books built to hit half-even ties; not a reference study and not an incidence estimate.
"""
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

QE = Path(__file__).resolve().parents[1]
GRID = json.loads((QE / "tests/irrbb-gap-rounding-observed.json").read_text())
DECLARATION = json.loads((QE / "declarations/irrbb-1.0.0.json").read_text())


def half_even(x: Fraction) -> int:
    q, r = divmod(x.numerator, x.denominator)
    return q + (1 if 2 * r > x.denominator or (2 * r == x.denominator and q % 2) else 0)


def expected_gap(c):
    """Exact allocation written from the input alone: floaters at period 1, fixed linear/bullet repayments, NMD
    run-off shares with the residual in the last period; each field rounded once from its own exact value."""
    edges = c["gapBucketsPeriods"]
    cells = [[Fraction(0), Fraction(0)] for _ in range(len(edges) + 1)]
    def bucket(t):
        return next((k for k, e in enumerate(edges) if t <= e), len(edges))
    for i in c["instruments"]:
        n, T = Fraction(int(i["notionalMinor"])), i["maturityPeriods"]
        if i["kind"] == "floating":
            flows = [(1, n)]
        elif i["kind"] == "fixed":
            flows = [(T, n)] if i["amortisation"] == "bullet" else [(t, n / T) for t in range(1, T + 1)]
        else:
            shares = [Fraction(s) for s in i["nmd"]["runOffProfile"]]
            flows = [(t + 1, n * s) for t, s in enumerate(shares)]
            flows[-1] = (len(shares), flows[-1][1] + n - sum(p for _, p in flows))
        for t, p in flows:
            cells[bucket(t)][0 if i["side"] == "asset" else 1] += p
    out, cumulative = [], Fraction(0)
    for (a, l), e in zip(cells, edges + [None]):
        cumulative += a - l
        out.append({"upToPeriod": e, "assetsMinor": str(half_even(a)), "liabilitiesMinor": str(half_even(l)),
                    "gapMinor": str(half_even(a - l)), "cumulativeGapMinor": str(half_even(cumulative))})
    return out


class IrrbbGapRoundingGrid(unittest.TestCase):
    def test_fixture_is_current_for_the_pinned_producer(self):
        self.assertEqual(sha256((QE / "gefi_quant/irrbb.py").read_bytes()).hexdigest(), DECLARATION["producer"]["sha256"])
        self.assertEqual(GRID["producer"]["sha256"], DECLARATION["producer"]["sha256"])
        run = subprocess.run([sys.executable, str(QE / "tests/build_irrbb_gap_rounding_grid.py"), "--check"], capture_output=True)
        self.assertEqual(run.returncode, 0, run.stderr)

    def test_producer_gap_equals_independent_exact_fraction_gap(self):
        groups = {}
        for c in GRID["cases"]:
            groups[c["group"]] = groups.get(c["group"], 0) + 1
            self.assertEqual(c["observed"]["repricingGap"], expected_gap(c["input"]), c["id"])
        self.assertEqual(groups, {"grid": 384, "floating": 2, "nmd": 2, "misaligned": 2})

    def test_grid_keeps_books_where_rows_do_not_sum_to_totals(self):
        def row_sums(gap):
            running = 0
            for g in gap:
                running += int(g["assetsMinor"]) - int(g["liabilitiesMinor"])
                if g["gapMinor"] != str(int(g["assetsMinor"]) - int(g["liabilitiesMinor"])) or g["cumulativeGapMinor"] != str(running):
                    return False
            return True
        grid = [c for c in GRID["cases"] if c["group"] == "grid"]
        # The 13 Dec research counts on this grid: the old row-sum reader accepted 100 and refused 284.
        self.assertEqual(sum(row_sums(c["observed"]["repricingGap"]) for c in grid), 100)


if __name__ == "__main__":
    unittest.main()
