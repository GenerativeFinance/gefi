"""#156: how GF-M44's four generation losses compound, at exact MWh, including their boundaries.

Open PR #1410 checks that a sequential availability / capacity-factor / curtailment / degradation split reproduces
each fixture row. Every fixture uses the same interval inputs and at most one completed degradation year, so it does
not pin how the losses combine. These tests do, with hand-written MWh:
- the four losses multiply (they are not added), and degradation compounds per completed year (0.9^2, not 0.8);
- the total is independent of the order the losses are applied in, but a per-loss split is not, so any future
  per-row curtailment field has to declare its order (owner decision, no output field added here);
- a completed degradation year starts on the COD anniversary, including a 29 February COD;
- operating hours start at COD inside a period, and outage hours cannot exceed them;
- each loss at 100% zeroes generation, generation never exceeds the envelope, and raising any loss never raises it.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction
from itertools import permutations
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable, renewable_v1_1

BASE = json.loads(Path(__file__).with_name("renewable-fixtures.json").read_text())["cases"][0]["input"]
PPM = 1_000_000


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def config(*, cod="2024-01-01", start="2024-01-01", end="2025-01-01", degradation=0, capacity=1000, **interval):
    c = copy.deepcopy(BASE)
    c.update(commercialOperationDate=cod, annualDegradationPpm=degradation, capacityMilliMw=capacity)
    c["project"]["periodDays"] = (date.fromisoformat(end) - date.fromisoformat(start)).days
    c["project"]["periods"][0].update(startDate=start, endExclusive=end)
    c["intervals"][0].update({"capacityFactorPpm": PPM, "outageHours": 0, "curtailmentPpm": 0, **interval})
    return c


def row(c, producer=renewable_v1_1):
    return producer(c)["generation"][0]


class RenewableLossCompounding(unittest.TestCase):
    def test_four_losses_multiply_and_degradation_compounds_per_year(self):
        # 1 MW over leap-year 2024 (8784 h), COD 2022-01-01 so two completed years at 10%/yr.
        c = config(cod="2022-01-01", degradation=100_000, outageHours=24, capacityFactorPpm=500_000,
                   curtailmentPpm=100_000)
        for producer in (renewable, renewable_v1_1):
            r = row(copy.deepcopy(c), producer)
            self.assertEqual((r["activeHours"], r["completedDegradationYears"]), (8784, 2))
            self.assertEqual(fr(r["physicalEnvelopeMwh"]), 8784)
            self.assertEqual(fr(r["retainedCapacityFraction"]), Fraction(81, 100))  # not 80/100
            # 8760 available MWh x 0.5 = 4380, x 0.9 = 3942, x 0.81 = 3193.02
            self.assertEqual(fr(r["generationMwh"]), Fraction(319302, 100))
            self.assertEqual(r["generationEnvelopeExcessMwh"], {"numerator": "0", "denominator": "1"})
        additive = 8784 * (1 - Fraction(24, 8784) - Fraction(1, 2) - Fraction(1, 10) - 2 * Fraction(1, 10))
        self.assertNotEqual(fr(row(c)["generationMwh"]), additive)

    def test_total_is_order_free_but_a_per_loss_split_is_not(self):
        c = config(cod="2023-01-01", degradation=100_000, outageHours=24, capacityFactorPpm=500_000,
                   curtailmentPpm=100_000)
        r = row(c)
        envelope = fr(r["physicalEnvelopeMwh"])
        keep = {"availability": Fraction(8760, 8784), "capacityFactor": Fraction(1, 2),
                "curtailment": Fraction(9, 10), "degradation": fr(r["retainedCapacityFraction"])}
        curtailed = set()
        for order in permutations(keep):
            energy, split = envelope, {}
            for loss in order:
                split[loss] = energy * (1 - keep[loss])
                energy -= split[loss]
            self.assertEqual(energy, fr(r["generationMwh"]), order)
            self.assertEqual(sum(split.values()), envelope - energy, order)
            curtailed.add(split["curtailment"])
        # Curtailed MWh ranges from 10% of 3942 (applied after the other three) to 10% of 8784 (applied first).
        self.assertEqual(min(curtailed), Fraction(3942, 10))
        self.assertEqual(max(curtailed), Fraction(8784, 10))
        self.assertGreater(len(curtailed), 1)

    def test_degradation_year_completes_on_the_cod_anniversary(self):
        for cod, start, years in [("2023-07-01", "2024-06-30", 0), ("2023-07-01", "2024-07-01", 1),
                                  ("2024-02-29", "2025-02-28", 0), ("2024-02-29", "2025-03-01", 1),
                                  ("2024-02-29", "2028-02-29", 4)]:
            with self.subTest(cod=cod, start=start):
                end = (date.fromisoformat(start) + timedelta(days=30)).isoformat()
                r = row(config(cod=cod, start=start, end=end, degradation=200_000))
                self.assertEqual(r["completedDegradationYears"], years)
                self.assertEqual(fr(r["retainedCapacityFraction"]), Fraction(4, 5) ** years)
                self.assertEqual(fr(r["generationMwh"]), fr(r["physicalEnvelopeMwh"]) * Fraction(4, 5) ** years)

    def test_operating_hours_start_at_cod_inside_the_period(self):
        # COD 2024-07-01: 184 days x 24 h = 4416 operating hours in the 2024 period, 2.5 MW -> 11040 MWh envelope.
        r = row(config(cod="2024-07-01", capacity=2500))
        self.assertEqual((r["activeHours"], fr(r["physicalEnvelopeMwh"]), fr(r["generationMwh"])),
                         (4416, 11040, 11040))
        full = row(config(cod="2024-07-01", capacity=2500, outageHours=4416))
        self.assertEqual((fr(full["generationMwh"]), full["electricitySettlementMinor"]), (0, "0"))
        with self.assertRaisesRegex(NumericalError, "outageHours"):
            renewable_v1_1(config(cod="2024-07-01", capacity=2500, outageHours=4417))

    def test_each_loss_at_its_bound_zeroes_generation_and_out_of_range_is_refused(self):
        zeroing = [dict(outageHours=8784), dict(capacityFactorPpm=0), dict(curtailmentPpm=PPM),
                   dict(cod="2023-01-01", degradation=PPM)]
        for case in zeroing:
            with self.subTest(case):
                r = row(config(**case))
                self.assertEqual((fr(r["generationMwh"]), fr(r["generationEnvelopeExcessMwh"])), (0, 0))
                self.assertEqual(fr(r["physicalEnvelopeMwh"]), 8784)
        # Full annual degradation before the first anniversary removes nothing yet.
        self.assertEqual(fr(row(config(degradation=PPM))["generationMwh"]), 8784)
        for case in [dict(outageHours=-1), dict(curtailmentPpm=PPM + 1), dict(degradation=PPM + 1),
                     dict(capacityFactorPpm=-1)]:
            with self.subTest(case), self.assertRaises(NumericalError):
                renewable_v1_1(config(**case))

    def test_raising_any_one_loss_never_raises_generation(self):
        base = dict(cod="2022-06-15", degradation=50_000, outageHours=100, capacityFactorPpm=400_000,
                    curtailmentPpm=50_000)
        sweeps = {"outageHours": [0, 1, 100, 4392, 8784], "capacityFactorPpm": [PPM, 999_999, 400_000, 1, 0],
                  "curtailmentPpm": [0, 1, 50_000, 999_999, PPM], "degradation": [0, 1, 50_000, 999_999, PPM]}
        for field, values in sweeps.items():
            energies = [fr(row(config(**{**base, field: v}))["generationMwh"]) for v in values]
            with self.subTest(field):
                self.assertEqual(energies, sorted(energies, reverse=True))
                self.assertLess(energies[-1], energies[0])
                self.assertTrue(all(0 <= e <= 8784 for e in energies))


if __name__ == "__main__":
    unittest.main()
