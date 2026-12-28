"""GF-M44 renewable-energy-ledger-1.0.0: what outage, resource, degradation and curtailment each took, by hand in MWh."""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction
from itertools import permutations
import json
from pathlib import Path
import random
import unittest
from unittest.mock import patch

from gefi_quant import renewable_energy_ledger as module
from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable_v1_1
from gefi_quant.renewable_energy_ledger import ORDER, renewable_energy_ledger
from test_m44_renewable_acceptance import construction_case

BASE = json.loads(Path(__file__).with_name("renewable-fixtures.json").read_text())["cases"][0]["input"]
ENERGY = ("physicalEnvelopeMwh", "outageLossMwh", "resourceLossMwh", "degradationLossMwh", "curtailmentLossMwh",
          "deliveredMwh")
VALUE = "curtailedEnergyGrossValueExactMinor"
FULL = {"capacityFactorPpm": 1_000_000, "outageHours": 0, "curtailmentPpm": 0, "contractSharePpm": 500_000,
        "contractPriceMinorPerMwh": "4000", "merchantPriceMinorPerMwh": "2000", "realizedCreditCashMinor": "0"}


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def energy(row):
    return tuple(fr(row[k]) for k in ENERGY)


def plant(start, days, cod, *intervals, degradation=0, capacity=100_000):
    """A 100 MW plant without debt. The blended price is 3000 minor units per MWh unless an interval changes it."""
    c = deepcopy(BASE)
    c.update(capacityMilliMw=capacity, commercialOperationDate=cod, annualDegradationPpm=degradation,
             intervals=[{**FULL, **x} for x in intervals])
    first = date.fromisoformat(start)
    dates = [(first + timedelta(days=days * i)).isoformat() for i in range(len(intervals) + 1)]
    period = c["project"]["periods"][0]
    c["project"]["periods"] = [{**deepcopy(period), "startDate": a, "endExclusive": b} for a, b in zip(dates, dates[1:])]
    c["project"]["periodDays"] = days
    c["project"]["facilities"][0]["maturityDate"] = dates[-1]
    return c


def case():
    """Four 365-day periods: construction, first operation on 1 October 2026, a negative price, and an aged plant."""
    return plant("2025-01-01", 365, "2026-10-01", {},
                 {"outageHours": 208, "capacityFactorPpm": 400_000, "curtailmentPpm": 100_000},
                 {"outageHours": 760, "capacityFactorPpm": 500_000, "curtailmentPpm": 50_000, "contractSharePpm": 0,
                  "merchantPriceMinorPerMwh": "-500"},
                 {"outageHours": 760, "capacityFactorPpm": 500_000, "curtailmentPpm": 250_000}, degradation=20_000)


class RenewableEnergyLedger(unittest.TestCase):
    def one(self, *args, **kwargs):
        r = renewable_energy_ledger(plant(*args, **kwargs))
        self.assertEqual(len(r["periods"]), 1)
        self.assertEqual({k: v for k, v in r["periods"][0].items() if k in r["total"]}, r["total"])
        return r["periods"][0]

    def test_ten_days_by_hand(self):
        # 100 MW x 240 h = 24000. Outage 24 h x 100 = 2400, leaves 21600. Capacity factor 50% takes 10800, leaves 10800.
        # One year at 10% takes 1080, leaves 9720. Curtailment 25% takes 2430, leaves 7290.
        # The curtailed 2430 MWh at (4000 + 2000) / 2 = 3000 is 7290000.
        row = self.one("2026-01-01", 10, "2025-01-01",
                       {"outageHours": 24, "capacityFactorPpm": 500_000, "curtailmentPpm": 250_000}, degradation=100_000)
        self.assertEqual(energy(row), (24000, 2400, 10800, 1080, 2430, 7290))
        self.assertEqual((fr(row["blendedPriceMinorPerMwh"]), fr(row[VALUE])), (3000, 7_290_000))
        self.assertEqual((row["startDate"], row["endExclusive"], row["phase"], row["activeHours"]),
                         ("2026-01-01", "2026-01-11", "operation", 240))

    def test_four_periods_by_hand(self):
        value = case()
        before = deepcopy(value)
        r = renewable_energy_ledger(value)
        self.assertEqual(value, before)
        expected = [
            # Construction: no hours in operation.
            ("construction", (0, 0, 0, 0, 0, 0), 0),
            # 1 October to 31 December is 92 days, 2208 h: 220800. Outage 208 h = 20800, leaves 200000. 60% of it is
            # 120000, leaves 80000. No full year yet. 10% curtailed = 8000, leaves 72000. 8000 x 3000 = 24000000.
            ("operation", (220_800, 20_800, 120_000, 0, 8_000, 72_000), 24_000_000),
            # 8760 h: 876000. Outage 760 h = 76000, leaves 800000. Half is 400000. 5% curtailed = 20000. At -500: -10000000.
            ("operation", (876_000, 76_000, 400_000, 0, 20_000, 380_000), -10_000_000),
            # As before to 400000. One year at 2% = 8000, leaves 392000. 25% curtailed = 98000. 98000 x 3000 = 294000000.
            ("operation", (876_000, 76_000, 400_000, 8_000, 98_000, 294_000), 294_000_000)]
        self.assertEqual([(p["phase"], energy(p), fr(p[VALUE])) for p in r["periods"]], expected)
        self.assertEqual(energy(r["total"]), (1_972_800, 172_800, 920_000, 8_000, 126_000, 746_000))
        self.assertEqual(fr(r["total"][VALUE]), 308_000_000)
        self.assertEqual([(p["startDate"], p["endExclusive"], p["activeHours"]) for p in r["periods"]],
                         [("2025-01-01", "2026-01-01", 0), ("2026-01-01", "2027-01-01", 2208),
                          ("2027-01-01", "2028-01-01", 8760), ("2028-01-01", "2028-12-31", 8760)])
        self.assertEqual((r["computationStatus"], r["renewable"]), ("computed", renewable_v1_1(before)))
        self.assertEqual((r["currency"], r["minorDigits"]), ("USD", 2))

    def test_the_order_is_declared_and_another_order_changes_only_the_split(self):
        r = renewable_energy_ledger(case())
        self.assertEqual(r["attributionOrder"], ["outage", "resource", "degradation", "curtailment"])
        # The ten-day plant: 1/10 lost to outage, 1/2 to resource, 1/10 to degradation, 1/4 to curtailment.
        row = self.one("2026-01-01", 10, "2025-01-01",
                       {"outageHours": 24, "capacityFactorPpm": 500_000, "curtailmentPpm": 250_000}, degradation=100_000)
        rates = dict(zip(ORDER, (Fraction(1, 10), Fraction(1, 2), Fraction(1, 10), Fraction(1, 4))))
        curtailed = set()
        for order in permutations(ORDER):
            left, split = Fraction(24000), {}
            for name in order:
                split[name] = left * rates[name]
                left -= split[name]
            self.assertEqual(left, fr(row["deliveredMwh"]))
            curtailed.add(split["curtailment"])
            self.assertEqual(split == {n: fr(row[f"{n}LossMwh"]) for n in ORDER}, order == ORDER)
        self.assertEqual((min(curtailed), max(curtailed)), (2430, 6000))

    def test_leap_year_and_partial_commissioning(self):
        # 2024 has 366 days: 8784 h x 100 MW.
        self.assertEqual(energy(self.one("2024-01-01", 366, "2024-01-01", {"curtailmentPpm": 500_000})),
                         (878_400, 0, 0, 0, 439_200, 439_200))
        # 26 February to 3 March 2024 holds 29 February: 6 days, 144 h.
        self.assertEqual(energy(self.one("2024-02-26", 6, "2024-02-26", {}))[0], 14_400)
        # Operation starts on the last day: 24 h, and the outage can be no longer than that.
        row = self.one("2024-01-01", 10, "2024-01-10", {"outageHours": 6, "curtailmentPpm": 500_000})
        self.assertEqual((row["activeHours"], energy(row)), (24, (2400, 600, 0, 0, 900, 900)))
        with self.assertRaisesRegex(NumericalError, "INVALID_INTEGER: outageHours"):
            self.one("2024-01-01", 10, "2024-01-10", {"outageHours": 25})
        # Operation starts the day after the period.
        row = self.one("2024-01-01", 10, "2024-01-11", {"curtailmentPpm": 500_000})
        self.assertEqual((row["phase"], energy(row)), ("construction", (0,) * 6))

    def test_each_loss_at_its_limit(self):
        for change, expected in [
                ({"outageHours": 240}, (24000, 24000, 0, 0, 0, 0)), ({"capacityFactorPpm": 0}, (24000, 0, 24000, 0, 0, 0)),
                ({"curtailmentPpm": 1_000_000}, (24000, 0, 0, 0, 24000, 0)), ({}, (24000, 0, 0, 0, 0, 24000)),
                # An earlier loss leaves nothing for a later one.
                ({"outageHours": 240, "capacityFactorPpm": 0, "curtailmentPpm": 1_000_000}, (24000, 24000, 0, 0, 0, 0))]:
            row = self.one("2026-01-01", 10, "2026-01-01", change)
            self.assertEqual(energy(row), expected, change)
            self.assertEqual(fr(row[VALUE]), expected[4] * 3000)
        self.assertEqual(energy(self.one("2026-01-01", 10, "2025-01-01", {"curtailmentPpm": 1_000_000}, degradation=1_000_000)),
                         (24000, 0, 0, 24000, 0, 0))

    def test_the_value_keeps_the_sign_of_the_price(self):
        for contract, merchant, share, price in [("-7", "-7", 0, -7), ("10", "-30", 500_000, -10), ("10", "-30", 750_000, 0),
                                                 ("1", "0", 333_333, Fraction(333_333, 1_000_000))]:
            row = self.one("2026-01-01", 10, "2026-01-01", {
                "curtailmentPpm": 250_000, "contractPriceMinorPerMwh": contract, "merchantPriceMinorPerMwh": merchant,
                "contractSharePpm": share, "realizedCreditCashMinor": "99"})
            self.assertEqual((fr(row["blendedPriceMinorPerMwh"]), fr(row[VALUE])), (price, 6000 * price))

    def test_a_blocked_result_keeps_its_status_and_the_whole_ledger(self):
        # 1 MW for two periods of 30 days, 720 MWh each. The interest of the first is not paid, so the finance stops there.
        c = construction_case()
        c["commercialOperationDate"] = "2026-01-31"
        c["project"]["openingCashMinor"] = "0"
        r = renewable_energy_ledger(c)
        self.assertEqual((r["computationStatus"], len(r["renewable"]["projectFinance"]["periods"])),
                         ("blocked_default_terms_required", 1))
        self.assertEqual([energy(p) for p in r["periods"]], [(0,) * 6, (720, 0, 0, 0, 0, 720)])
        c = case()
        c["project"]["facilities"][0].update(maturityDate="2030-01-01", openingPrincipalMinor="5", commitmentMinor="5")
        r = renewable_energy_ledger(c)
        self.assertEqual((r["computationStatus"], fr(r["total"]["deliveredMwh"])), ("blocked_terminal_debt", 746_000))

    def test_random_inputs_match_a_running_balance(self):
        rng = random.Random(156)
        for _ in range(250):
            days, count = rng.randint(1, 366), rng.randint(1, 4)
            start = date(2023, 1, 1) + timedelta(days=rng.randrange(1500))
            cod = start + timedelta(days=rng.randint(-1500, days * count + 5))
            capacity, degradation = rng.randint(1, 10**9), rng.choice((0, 7, 5_000, 333_333, 1_000_000))
            hours = [max(0, (start + timedelta(days=days * (i + 1)) - max(cod, start + timedelta(days=days * i))).days * 24)
                     for i in range(count)]
            intervals = [{"outageHours": rng.choice((0, h, rng.randint(0, h))),
                          "capacityFactorPpm": rng.choice((0, 1_000_000, rng.randint(0, 1_000_000))),
                          "curtailmentPpm": rng.choice((0, 1_000_000, rng.randint(0, 1_000_000))),
                          "contractSharePpm": rng.randint(0, 1_000_000),
                          "contractPriceMinorPerMwh": str(rng.randint(-9999, 9999)),
                          "merchantPriceMinorPerMwh": str(rng.randint(-9999, 9999))} for h in hours]
            r = renewable_energy_ledger(plant(start.isoformat(), days, cod.isoformat(), *intervals, degradation=degradation,
                                              capacity=capacity))
            total, worth = [Fraction(0)] * 6, Fraction(0)
            for i, (p, h, x) in enumerate(zip(r["periods"], hours, intervals, strict=True)):
                a = start + timedelta(days=days * i)
                years = sum((cod.year + n, cod.month, cod.day) <= (a.year, a.month, a.day) for n in range(1, 20))
                balance = envelope = Fraction(capacity * h, 1000)
                keeps = (Fraction(h - x["outageHours"], h) if h else 1, Fraction(x["capacityFactorPpm"], 10**6),
                         (1 - Fraction(degradation, 10**6)) ** years, 1 - Fraction(x["curtailmentPpm"], 10**6))
                lost = []
                for keep in keeps:
                    lost.append(balance - balance * keep)
                    balance *= keep
                got = energy(p)
                self.assertEqual(got, (envelope, *lost, balance))
                self.assertEqual(got[0], sum(got[1:]))
                share = Fraction(x["contractSharePpm"], 10**6)
                price = share * int(x["contractPriceMinorPerMwh"]) + (1 - share) * int(x["merchantPriceMinorPerMwh"])
                self.assertEqual(fr(p[VALUE]), lost[3] * price)
                total, worth = [s + g for s, g in zip(total, got)], worth + lost[3] * price
            self.assertEqual((list(energy(r["total"])), fr(r["total"][VALUE])), (total, worth))
            self.assertEqual(total[0], sum(total[1:]))

    def test_a_ledger_that_does_not_add_up_is_refused(self):
        for delivered in ("71999", "72001"):  # 72000 MWh in the second period
            result = renewable_v1_1(case())
            result["generation"][1]["generationMwh"]["numerator"] = delivered
            with patch.object(module, "renewable_v1_1", return_value=result):
                with self.assertRaises(NumericalError) as caught:
                    renewable_energy_ledger(case())
            self.assertEqual(caught.exception.code, "ENERGY_LEDGER_IDENTITY")

    def test_producer_refusals_pass_through(self):
        for code, change in [("INPUT_FIELDS", lambda c: c.update(extra=1)), ("RESOURCE_POLICY", lambda c: c.update(resourcePolicy="P90")),
                             ("RENEWABLE_INTERVAL_LIMIT", lambda c: c["intervals"].pop()),
                             ("CREDIT_WITHOUT_OPERATION", lambda c: c["intervals"][0].update(realizedCreditCashMinor="1")),
                             ("INVALID_INTEGER", lambda c: c["intervals"][1].update(curtailmentPpm=1_000_001)),
                             ("DEGRADATION_HORIZON", lambda c: c.update(commercialOperationDate="1900-01-01"))]:
            c = case()
            change(c)
            with self.assertRaises(NumericalError) as caught:
                renewable_energy_ledger(c)
            self.assertEqual(caught.exception.code, code)

    def test_a_large_value_is_exact_and_not_limited_to_64_bits(self):
        # 1000000 MW x 8784 h, all curtailed. No settlement is posted, so the producer accepts the price.
        top = 2**63 - 1
        row = self.one("2024-01-01", 366, "2024-01-01", {"curtailmentPpm": 1_000_000, "contractSharePpm": 1_000_000,
                                                          "contractPriceMinorPerMwh": str(top)}, capacity=10**9)
        self.assertEqual(fr(row[VALUE]), 8_784_000_000 * top)


if __name__ == "__main__":
    unittest.main()
