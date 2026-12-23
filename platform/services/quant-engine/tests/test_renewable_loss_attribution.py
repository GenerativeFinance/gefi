"""#156: attributing GF-M44's lost energy without changing any pinned output shape.

renewable-1.0.0 and 1.1.0 rows report the physical envelope, outage hours and generation, but not curtailed energy.
S07's 13 Dec finding documents the split: envelope - generation = availability (outage hours) + capacity factor
+ curtailment (applied to what is left) + degradation. These tests rebuild that split from each interval's inputs,
check that it reproduces the producer's generation exactly, and keep the row shape as it is. A per-row
curtailedMwh field would be a new version (owner decision); nothing here adds one.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.renewable import renewable, renewable_v1_1

QE = Path(__file__).resolve().parents[1]
PLATFORM = QE.parents[1]
FIXTURES = json.loads((QE / "tests/renewable-fixtures.json").read_text())["cases"]
PUBLIC = json.loads((PLATFORM / "apps/web/public/evidence/renewable/negative-price-250000.json").read_text())
ROW_KEYS = {"startDate", "endExclusive", "activeHours", "outageHours", "completedDegradationYears",
            "retainedCapacityFraction", "energyUnit", "physicalEnvelopeMwh", "generationMwh", "generationEnvelopeExcessMwh"}


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def split(config, interval, row):
    """Sequential attribution from the interval inputs and the row's active hours and retained fraction."""
    capacity, hours = config["capacityMilliMw"], row["activeHours"]
    envelope = Fraction(capacity * hours, 1000)
    available = Fraction(capacity * (hours - interval["outageHours"]), 1000)
    rated = available * Fraction(interval["capacityFactorPpm"], 1_000_000)
    delivered = rated * Fraction(1_000_000 - interval["curtailmentPpm"], 1_000_000)
    generated = delivered * fr(row["retainedCapacityFraction"])
    return {"envelope": envelope, "availability": envelope - available, "capacityFactor": available - rated,
            "curtailment": rated - delivered, "degradation": delivered - generated, "generation": generated}


def cases():
    for case in FIXTURES:
        yield case["id"], renewable, case["input"]
    yield "public-negative-price-250000", renewable_v1_1, PUBLIC["input"]
    hand = copy.deepcopy(PUBLIC["input"]); hand["intervals"][0]["outageHours"] = 6
    yield "public-hand-outage-6", renewable_v1_1, hand


class RenewableLossAttribution(unittest.TestCase):
    def test_split_reproduces_generation_exactly_for_every_interval(self):
        rows = 0
        for name, producer, config in cases():
            out = producer(copy.deepcopy(config))
            self.assertEqual(len(out["generation"]), len(config["intervals"]), name)
            for k, (interval, row) in enumerate(zip(config["intervals"], out["generation"])):
                with self.subTest(name, interval=k):
                    s = split(config, interval, row)
                    self.assertEqual(s["envelope"], fr(row["physicalEnvelopeMwh"]))
                    self.assertEqual(s["generation"], fr(row["generationMwh"]))
                    losses = [s[key] for key in ("availability", "capacityFactor", "curtailment", "degradation")]
                    self.assertTrue(all(x >= 0 for x in losses))
                    self.assertEqual(s["envelope"] - s["generation"], sum(losses))
                    self.assertEqual(row["outageHours"], interval["outageHours"])
                    rows += 1
        self.assertGreater(rows, 3)

    def test_documented_hand_case_splits_6_mwh_availability_and_4_5_mwh_curtailment(self):
        (_, producer, config), = [c for c in cases() if c[0] == "public-hand-outage-6"]
        row = producer(copy.deepcopy(config))["generation"][0]
        s = split(config, config["intervals"][0], row)
        self.assertEqual((s["envelope"], s["availability"], s["curtailment"], s["generation"]),
                         (24, 6, Fraction(9, 2), Fraction(27, 2)))
        self.assertEqual((s["capacityFactor"], s["degradation"]), (0, 0))
        self.assertEqual(row["electricitySettlementMinor"], "-68")  # 13.5 MWh x -5, half-even

    def test_rows_keep_their_pinned_shape_without_a_curtailment_field(self):
        for name, producer, config in cases():
            for row in producer(copy.deepcopy(config))["generation"]:
                self.assertTrue(ROW_KEYS <= set(row), name)
                self.assertFalse({k for k in row if "curtail" in k.lower()}, name)


if __name__ == "__main__":
    unittest.main()
