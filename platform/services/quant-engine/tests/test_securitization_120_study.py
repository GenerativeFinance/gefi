"""The frozen study of securitization-1.2.0, and what changes against 1.1.0 (#162)."""
import copy
import json
import random
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant import securitization as earlier, securitization_120 as current
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/securitization-120-2026-12-27-inputs.json").read_text())
COLLECTED = ("scheduledPrincipalMinor", "prepaymentMinor", "recoveryMinor")


def random_deal(rng, kinds, losses=True):
    pool, left, tranches = rng.choice((1000, 100_000, 10 ** 9)), None, []
    left = pool
    for i in range(rng.randint(1, 4)):
        balance = rng.randint(0, left // 2)
        left -= balance
        tranches.append({"id": f"t{i}", "priority": i + 1, "openingBalanceMinor": str(balance), "couponPpmAnnual": rng.randint(0, 150_000)})
    rng.shuffle(tranches)
    triggers = [{"id": f"g{i}", "kind": (kind := rng.choice(kinds)), "trancheId": rng.choice(tranches)["id"],
                 "thresholdPpm": rng.randint(10_000, 300_000) if kind == "cumulative_net_loss" else rng.randint(900_000, 1_600_000)} for i in range(rng.randint(0, 4))]
    balance, periods, open_losses = pool, [], []
    for k in range(rng.randint(1, 8)):
        cut = [rng.randint(0, balance // 4) for _ in range(3)]
        cut[2] *= losses
        recoveries = []
        if losses and open_losses and rng.random() < .6:
            source = rng.randrange(len(open_losses))
            amount = rng.randint(0, open_losses[source])
            open_losses[source] -= amount
            recoveries = [{"defaultPeriodIndex": source, "amountMinor": str(amount)}]
        periods.append({"date": f"2026-{k + 2:02d}-28", "interestMinor": str(rng.randint(0, balance // 30)), "scheduledPrincipalMinor": str(cut[0]),
                        "prepaymentMinor": str(cut[1]), "defaultMinor": str(cut[2]), "recoveries": recoveries})
        balance -= sum(cut)
        open_losses.append(cut[2])
    target = rng.randint(0, pool // 20)
    return {**copy.deepcopy(SPEC["cases"][0]["input"]), "closingDate": "2026-02-01", "waterfallVersion": rng.choice(earlier.VERSIONS),
            "fees": {"servicingFeePpmAnnual": rng.randint(0, 20_000), "trusteeFeeMinorPerPeriod": str(rng.randint(0, pool // 500))},
            "reserve": {"openingMinor": str(rng.randint(0, target)), "targetMinor": str(target)}, "tranches": tranches, "triggers": triggers,
            "pool": {"kind": "explicit_schedule", "openingBalanceMinor": str(pool), "periods": periods}}


def amounts(out):
    out = {k: v for k, v in copy.deepcopy(out).items() if k not in ("modelVersion", "configurationSha256", "limitations")}
    for tranche in out["tranches"]:
        del tranche["realisedYield"]
    return out


class Securitization120Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 14)

    def test_a_deal_without_a_collateral_test_is_unchanged(self):
        rng = random.Random(162)
        for _ in range(400):
            deal = random_deal(rng, ("interest_coverage", "cumulative_net_loss"))
            self.assertEqual(amounts(current.model_securitization(deal)), amounts(earlier.model_securitization(deal)))

    def test_repayments_never_break_the_cover_of_a_pool_without_losses(self):
        rng, failed = random.Random(163), {"earlier": 0, "current": 0}
        for _ in range(400):
            deal = random_deal(rng, ("overcollateralization",), losses=False)
            for name, module in (("earlier", earlier), ("current", current)):
                first = {}
                for period in module.model_securitization(deal)["periods"]:
                    for test in period["triggerTests"]:
                        # A test that holds before any payment keeps holding, because every payment removes as much from the notes as from the pool.
                        first.setdefault(test["id"], int(test["denominatorMinor"]) > 0 and Fraction(int(period["pool"]["openingBalanceMinor"]), int(test["denominatorMinor"])) * 10 ** 6 >= int(test["thresholdPpm"]))
                        failed[name] += first[test["id"]] and test["state"] == "failed"
        self.assertEqual(failed["current"], 0)
        self.assertGreater(failed["earlier"], 100)

    def test_the_numerator_is_the_pool_and_the_cash_of_the_date(self):
        rng = random.Random(164)
        for _ in range(100):
            for period in current.model_securitization(random_deal(rng, ("overcollateralization",)))["periods"]:
                held = sum(int(period["pool"][k]) for k in ("endingBalanceMinor", *COLLECTED))
                self.assertTrue(all(int(test["numeratorMinor"]) == held for test in period["triggerTests"]))

    def test_the_named_cause_does_not_depend_on_the_order_of_the_tests(self):
        deal = copy.deepcopy(SPEC["cases"][1]["input"])
        deal["triggers"].append({"id": "a-second-cover", "kind": "overcollateralization", "trancheId": "junior", "thresholdPpm": 1_100_000})
        for triggers in (deal["triggers"], deal["triggers"][::-1]):
            self.assertEqual(current.model_securitization({**deal, "triggers": triggers})["firstDiversion"]["cause"], "a-second-cover")

    def test_a_yield_is_reported_only_when_it_gives_the_price(self):
        # All cash comes 31 days after the purchase. Yearly growth is (cash / price) ** (365 / 31).
        deal = copy.deepcopy(SPEC["cases"][0]["input"])
        deal.update(tranches=[{**deal["tranches"][0], "openingBalanceMinor": "50000", "couponPpmAnnual": 0}], triggers=[])
        deal["pool"]["periods"] = [{**deal["pool"]["periods"][0], "date": "2025-02-01", "interestMinor": "0", "scheduledPrincipalMinor": "50000", "prepaymentMinor": "0"}]
        found = {}
        for price in ("50000", "60000", "300000", "1000000"):
            deal["investorPricing"] = {"settlementDate": "2025-01-01", "purchasePricesMinor": {"senior": price}}
            found[price] = current.model_securitization(deal)["tranches"][0]["realisedYield"]
        self.assertLess(abs(found["50000"]["annualRate"]), 1e-12)
        self.assertAlmostEqual(found["60000"]["annualRate"], (5 / 6) ** (365 / 31) - 1, 12)
        self.assertEqual([(found[p]["status"], found[p]["reason"], found[p]["annualRate"]) for p in ("300000", "1000000")],
                         [("inconclusive", "rate_too_close_to_total_loss", None), ("inconclusive", "root_outside_declared_log_rate_bounds", None)])


if __name__ == "__main__":
    unittest.main()
