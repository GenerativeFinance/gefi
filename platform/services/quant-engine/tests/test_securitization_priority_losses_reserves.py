"""#162 (GF-M50): payment priority, loss allocation, reserve limits and realised-yield explanation.

Seeded three-tranche deals under both waterfall versions, with fees, a funded reserve and all three trigger kinds,
check each period's output against the declared rules independently of the producer's own bookkeeping:

* fees are paid before any tranche interest, and tranche interest strictly by priority;
* a failed test pays no current interest junior to the cut tranche, makes no reserve deposit and turbo-pays principal;
* the reserve rolls forward, deposits only up to its target and only when nothing is diverted or short, never draws and
  deposits in one period, and releases only on the final date;
* sequential principal is senior-first; arrears, then write-down reimbursements, then the residual, by priority;
* note losses are written down junior-first and equal the note excess over the pool ending balance.

The realised-yield test enumerates every reachable ``realisedYield`` state of securitization-1.1.0 on hand-solvable
deals, checks each against the declared output schema and pins why it is not the promised coupon. No producer,
declaration or fixture change. Synthetic evidence only; GF-M50 stays ``not_run``.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.securitization import model_securitization

ENGINE = Path(__file__).resolve().parents[1]
DECLARATION = json.loads((ENGINE / "declarations/securitization-waterfall-1.1.0.json").read_text())
i = int


def _deal(rng, version):
    opening = rng.randint(3_000, 200_000)
    balance, periods, open_defaults = opening, [], []
    months = rng.randint(2, 9)
    for n in range(months):
        d = rng.randint(0, balance // 4)
        s = rng.randint(0, (balance - d) // 3)
        p = rng.randint(0, (balance - d - s) // 4)
        if n == months - 1:
            s = balance - d - p
        recs = []
        for j, amount in enumerate(open_defaults):
            if amount and rng.random() < 0.5:
                take = rng.randint(0, amount)
                open_defaults[j] -= take
                recs.append({"defaultPeriodIndex": j, "amountMinor": str(take)})
        # Interest is deliberately thin in some periods so fee and tranche shortfalls and reserve draws occur.
        interest = 0 if balance == 0 else rng.choice((0, rng.randint(0, balance // 200 + 1), rng.randint(0, balance // 10)))
        periods.append({"date": f"{2028 + n}-01-01", "interestMinor": str(interest), "scheduledPrincipalMinor": str(s),
                        "prepaymentMinor": str(p), "defaultMinor": str(d), "recoveries": recs})
        open_defaults.append(d)
        balance -= d + s + p
    notes = rng.randint(opening // 2, opening)
    a = rng.randint(0, notes)
    b = rng.randint(0, notes - a)
    target = rng.randint(0, 2_000)
    names = ("A", "B", "C")
    triggers = [
        {"id": "OC", "kind": "overcollateralization", "trancheId": rng.choice(names), "thresholdPpm": rng.randint(900_000, 1_500_000)},
        {"id": "IC", "kind": "interest_coverage", "trancheId": rng.choice(names), "thresholdPpm": rng.randint(500_000, 2_000_000)},
        {"id": "CNL", "kind": "cumulative_net_loss", "trancheId": rng.choice(names), "thresholdPpm": rng.randint(1, 400_000)},
    ]
    return {"currency": "EUR", "minorDigits": 2, "closingDate": "2027-01-01", "waterfallVersion": version,
            "dayCountConvention": "actual_365_fixed",
            "fees": {"servicingFeePpmAnnual": rng.randint(0, 30_000), "trusteeFeeMinorPerPeriod": str(rng.randint(0, 80))},
            "reserve": {"openingMinor": str(rng.randint(0, target)), "targetMinor": str(target)},
            "tranches": [{"id": "A", "priority": 1, "openingBalanceMinor": str(a), "couponPpmAnnual": rng.randint(0, 90_000)},
                         {"id": "B", "priority": 2, "openingBalanceMinor": str(b), "couponPpmAnnual": rng.randint(0, 150_000)},
                         {"id": "C", "priority": 3, "openingBalanceMinor": str(notes - a - b), "couponPpmAnnual": rng.randint(0, 250_000)}],
            "triggers": rng.sample(triggers, rng.randint(0, 3)), "requestedAssurance": "none",
            "pool": {"kind": "explicit_schedule", "openingBalanceMinor": str(opening), "periods": periods}}


class PriorityLossesReserves(unittest.TestCase):
    def test_seeded_three_tranche_priority_losses_and_reserve(self):
        rng = random.Random(16_250)
        seen = dict(fee_short=0, interest_short=0, diversion=0, draw=0, deposit=0, release=0, writedown=0,
                    reimbursed=0, arrears_paid=0, residual=0)
        for trial in range(240):
            version = ("sequential_pay_oc_ic_turbo_v1", "pro_rata_until_trigger_v1")[trial % 2]
            config = _deal(rng, version)
            out = model_securitization(config)
            target = i(config["reserve"]["targetMinor"])
            reserve = i(config["reserve"]["openingMinor"])
            written = {t["id"]: 0 for t in config["tranches"]}
            reimbursed = dict(written)
            last = len(out["periods"]) - 1
            for p in out["periods"]:
                ctx = (trial, p["index"])
                rows = p["tranches"]
                ids = [t["trancheId"] for t in rows]
                self.assertEqual(ids, ["A", "B", "C"], ctx)
                r = p["reserve"]
                draw, deposit, release = i(r["drawMinor"]), i(r["depositMinor"]), i(r["releaseMinor"])
                paid_now = [i(t["interestPaidMinor"]) for t in rows]
                due_now = [i(t["interestDueMinor"]) for t in rows]

                # Fees are senior to all tranche interest (reserve included).
                if i(p["feesPaidMinor"]) < i(p["feesDueMinor"]):
                    seen["fee_short"] += 1
                    self.assertEqual(sum(paid_now), 0, ctx)
                    self.assertEqual(deposit, 0, ctx)

                # Diversion: the most senior failed test sets the cut; nothing junior to it gets current interest.
                cut = 3
                if p["diversion"] is not None:
                    seen["diversion"] += 1
                    failed = [t for t in p["triggerTests"] if t["state"] == "failed"]
                    self.assertTrue(failed, ctx)
                    senior_failed = min(ids.index(t["trancheId"]) for t in failed)
                    self.assertEqual(ids.index(p["diversion"]["trancheId"]), senior_failed, ctx)
                    cut = senior_failed + 1
                    self.assertTrue(all(v == 0 for v in paid_now[cut:]), ctx)
                    self.assertEqual(deposit, 0, ctx)
                else:
                    self.assertFalse(any(t["state"] == "failed" for t in p["triggerTests"]), ctx)

                # Strict interest priority among tranches above the cut: a short tranche means nothing junior is paid
                # and the reserve was exhausted (no deposit, and the draw emptied it).
                for k in range(cut):
                    if paid_now[k] < due_now[k]:
                        seen["interest_short"] += 1
                        self.assertTrue(all(v == 0 for v in paid_now[k + 1:]), ctx)
                        self.assertEqual(deposit, 0, ctx)
                        self.assertEqual(reserve - draw, 0, ctx)
                        break

                # Reserve: roll-forward, target cap, deposit only when everything senior to it was paid, release last.
                seen["draw"] += draw > 0
                seen["deposit"] += deposit > 0
                seen["release"] += release > 0
                self.assertFalse(draw and deposit, ctx)
                self.assertLessEqual(deposit, target - (reserve - draw), ctx)
                if deposit:
                    self.assertIsNone(p["diversion"], ctx)
                    self.assertEqual(paid_now, due_now, ctx)
                    self.assertEqual(p["feeArrearsMinor"], "0", ctx)
                if p["index"] != last:
                    self.assertEqual(release, 0, ctx)
                reserve = reserve - draw + deposit - release
                self.assertEqual(i(r["closingMinor"]), reserve, ctx)
                self.assertTrue(0 <= reserve <= target, ctx)
                if p["index"] == last:
                    self.assertEqual(reserve, 0, ctx)

                # Principal: sequential is senior-first.
                principal = [i(t["principalPaidMinor"]) for t in rows]
                pre_loss = [i(t["openingBalanceMinor"]) - principal[k] for k, t in enumerate(rows)]
                if p["principalMode"] == "sequential":
                    for k in range(1, 3):
                        if principal[k]:
                            self.assertTrue(all(v == 0 for v in pre_loss[:k]), ctx)

                # After principal: arrears by priority, then write-down reimbursements, then the residual.
                arrears_paid = [i(t["arrearsPaidMinor"]) for t in rows]
                repaid = [i(t["writedownReimbursedMinor"]) for t in rows]
                arrears_left = [i(t["interestArrearsMinor"]) for t in rows]
                for k in range(3):
                    if arrears_paid[k]:
                        seen["arrears_paid"] += 1
                        self.assertTrue(all(v == 0 for v in arrears_left[:k]), ctx)
                    if repaid[k]:
                        seen["reimbursed"] += 1
                        self.assertEqual(sum(arrears_left), 0, ctx)
                        # Seniors (already credited this period) must be fully reimbursed first.
                        self.assertTrue(all(written[t] == reimbursed[t] for t in ids[:k]), ctx)
                    reimbursed[ids[k]] += repaid[k]
                    self.assertLessEqual(reimbursed[ids[k]], written[ids[k]], ctx)
                if i(p["residualMinor"]):
                    seen["residual"] += 1
                    self.assertEqual(sum(arrears_left), 0, ctx)
                    self.assertEqual(written, reimbursed, ctx)  # earlier write-downs, before this period's loss
                    if p["diversion"] is not None:  # turbo captured all interest: only surplus principal remains
                        self.assertEqual(sum(pre_loss), 0, ctx)

                # Losses: the note excess over the pool ending balance, written down junior-first.
                losses = [i(t["writedownMinor"]) for t in rows]
                excess = max(0, sum(pre_loss) - i(p["pool"]["endingBalanceMinor"]))
                self.assertEqual(sum(losses), excess, ctx)
                for k in range(3):
                    if losses[k]:
                        seen["writedown"] += 1
                        self.assertTrue(all(i(t["closingBalanceMinor"]) == 0 for t in rows[k + 1:]), ctx)
                    written[ids[k]] += losses[k]
                self.assertLessEqual(sum(i(t["closingBalanceMinor"]) for t in rows), i(p["pool"]["endingBalanceMinor"]), ctx)
                self.assertEqual(p["conservationResidualMinor"], "0", ctx)

            for row, tranche in zip(out["tranches"], config["tranches"]):
                opening = i(tranche["openingBalanceMinor"])
                self.assertEqual(i(row["writedownMinor"]), written[row["trancheId"]], trial)
                self.assertEqual(i(row["writedownReimbursedMinor"]), reimbursed[row["trancheId"]], trial)
                self.assertEqual(i(row["principalShortfallMinor"]),
                                 i(row["closingBalanceMinor"]) + i(row["writedownMinor"]) - i(row["writedownReimbursedMinor"]))
                self.assertEqual(opening, i(row["principalPaidMinor"]) + i(row["closingBalanceMinor"]) + i(row["writedownMinor"]))
        # The generator must actually reach every branch it claims to test.
        for branch, count in seen.items():
            with self.subTest(branch=branch):
                self.assertGreater(count, 0, seen)


class SamePeriodLossOrdering(unittest.TestCase):
    """Hand-solved: within a date, leftover cash reaches the residual holder BEFORE that date's note loss is written
    down (declared order: arrears, earlier write-downs, residual, then junior-first write-down). Only a coverage
    trigger keeps the excess spread in the deal."""

    def config(self, triggers):
        return {"currency": "USD", "minorDigits": 2, "closingDate": "2027-01-01",
                "waterfallVersion": "sequential_pay_oc_ic_turbo_v1", "dayCountConvention": "actual_365_fixed",
                "fees": {"servicingFeePpmAnnual": 0, "trusteeFeeMinorPerPeriod": "0"},
                "reserve": {"openingMinor": "0", "targetMinor": "0"},
                "tranches": [{"id": "A", "priority": 1, "openingBalanceMinor": "800", "couponPpmAnnual": 0},
                             {"id": "B", "priority": 2, "openingBalanceMinor": "200", "couponPpmAnnual": 0}],
                "triggers": triggers, "requestedAssurance": "none",
                "pool": {"kind": "explicit_schedule", "openingBalanceMinor": "1000", "periods": [
                    {"date": "2028-01-01", "interestMinor": "50", "scheduledPrincipalMinor": "0", "prepaymentMinor": "0",
                     "defaultMinor": "100", "recoveries": []}]}}

    def test_excess_spread_leaks_to_residual_without_a_coverage_trigger(self):
        # Pool 1000 -> 900 after a 100 default; notes stay 1000, so B is written down 100. The 50 of interest has no
        # coupon to pay and no failed test, so it is released to the residual holder in the same period.
        p = model_securitization(self.config([]))["periods"][0]
        a, b = p["tranches"]
        self.assertEqual((p["residualMinor"], b["writedownMinor"], a["principalPaidMinor"]), ("50", "100", "0"))

    def test_oc_trigger_turbo_pays_the_spread_and_halves_the_loss(self):
        # OC at 100% on B: 900 / 1000 = 0.9 fails, so the 50 turbo-pays A; notes 950 against pool 900 -> B loses 50.
        p = model_securitization(self.config([{"id": "B_OC", "kind": "overcollateralization", "trancheId": "B",
                                               "thresholdPpm": 1_000_000}]))["periods"][0]
        a, b = p["tranches"]
        self.assertEqual(p["diversion"], {"cause": "B_OC", "trancheId": "B", "divertedToPrincipalMinor": "50"})
        self.assertEqual((p["residualMinor"], a["principalPaidMinor"], b["writedownMinor"]), ("0", "50", "50"))


def _priced(periods, tranches, prices, opening):
    return {"currency": "USD", "minorDigits": 2, "closingDate": "2027-01-01",
            "waterfallVersion": "sequential_pay_oc_ic_turbo_v1", "dayCountConvention": "actual_365_fixed",
            "fees": {"servicingFeePpmAnnual": 0, "trusteeFeeMinorPerPeriod": "0"},
            "reserve": {"openingMinor": "0", "targetMinor": "0"},
            "tranches": [{"id": t, "priority": n + 1, "openingBalanceMinor": str(b), "couponPpmAnnual": c}
                         for n, (t, b, c) in enumerate(tranches)],
            "triggers": [], "requestedAssurance": "none",
            "pool": {"kind": "explicit_schedule", "openingBalanceMinor": str(opening),
                     "periods": [{"date": d, "interestMinor": str(r), "scheduledPrincipalMinor": str(s), "prepaymentMinor": "0",
                                  "defaultMinor": str(x), "recoveries": []} for d, r, s, x in periods]},
            **({} if prices is None else {"investorPricing": {"settlementDate": "2027-01-01", "purchasePricesMinor": prices}})}


class RealisedYieldExplanation(unittest.TestCase):
    """Every reachable realisedYield state, why it is not the promised coupon, and that it matches the declaration."""

    def setUp(self):
        Draft202012Validator.check_schema(DECLARATION["outputSchema"])
        self.output = Draft202012Validator(DECLARATION["outputSchema"])

    def yields(self, config):
        out = model_securitization(config)
        self.output.validate(out)
        return {row["trancheId"]: (row, row["realisedYield"]) for row in out["tranches"]}

    def test_each_reachable_state_is_explained_and_declared(self):
        one_year = "2028-01-01"  # 365 days after closing
        # 1. No price supplied: unavailable, whatever the cash path; the coupon is never reported as a yield.
        rows = self.yields(_priced([(one_year, 100, 700, 300)], [("A", 700, 50_000), ("B", 300, 50_000)], None, 1000))
        for row, y in rows.values():
            self.assertEqual(y, {"status": "unavailable", "reason": "PRICE_AND_DATED_IRR_POLICY_REQUIRED"})
        # A tranche left unpriced in a priced deal keeps the same code although 1.1.0 has a dated-IRR policy: the code
        # means "no price for this tranche" here (pinned behaviour; see SECURITIZATION-HANDOFF.md).
        rows = self.yields(_priced([(one_year, 0, 1000, 0)], [("A", 700, 0), ("B", 300, 0)], {"A": "700"}, 1000))
        self.assertEqual(rows["B"][1]["reason"], "PRICE_AND_DATED_IRR_POLICY_REQUIRED")
        self.assertEqual(rows["A"][1]["status"], "unique")

        # 2. Priced but a claim is still outstanding at the horizon: no terminal cash, so no realised IRR.
        rows = self.yields(_priced([(one_year, 0, 400, 0)], [("A", 1000, 0)], {"A": "1000"}, 1000))
        self.assertEqual(rows["A"][1], {"status": "unavailable", "reason": "OUTSTANDING_CLAIM_AT_HORIZON",
                                        "purchasePriceMinor": "1000"})

        # 3. Promised 5% coupon, junior written down 300 of 300 but paid 15 interest: the realised yield is
        # 15/300 - 1 = -95% over one year, not +5%.
        rows = self.yields(_priced([(one_year, 100, 700, 300)], [("A", 700, 50_000), ("B", 300, 50_000)],
                                   {"A": "700", "B": "300"}, 1000))
        a_row, a = rows["A"]
        b_row, b = rows["B"]
        self.assertEqual((a["status"], b["status"]), ("unique", "unique"))
        self.assertEqual((b_row["interestPaidMinor"], b_row["writedownMinor"]), ("15", "300"))
        self.assertLessEqual(Fraction(b["lowerAnnualRate"]), Fraction(-95, 100))
        self.assertGreaterEqual(Fraction(b["upperAnnualRate"]), Fraction(-95, 100))
        self.assertLessEqual(Fraction(a["lowerAnnualRate"]), Fraction(5, 100))
        self.assertGreaterEqual(Fraction(a["upperAnnualRate"]), Fraction(5, 100))
        self.assertEqual(b["basis"], "realised_path_cash_not_promised_coupon")

        # 4. Total loss with no cash at all: the economic outcome is -100%, which has no finite root on the
        # log(1+r) scale; the producer reports `undefined / no_opposite_sign_cashflows`, never a coupon.
        rows = self.yields(_priced([(one_year, 0, 700, 300)], [("A", 700, 0), ("B", 300, 0)], {"A": "700", "B": "300"}, 1000))
        b_row, b = rows["B"]
        self.assertEqual((b_row["writedownMinor"], b_row["interestPaidMinor"]), ("300", "0"))
        self.assertEqual((b["status"], b["reason"], b["annualRate"]), ("undefined", "no_opposite_sign_cashflows", None))

        # 5. Near-total loss over one day: the root lies outside the declared log-rate bounds [-32, 32].
        big = 10**15
        rows = self.yields(_priced([("2027-01-02", 0, 1, big - 1)], [("A", big, 0)], {"A": str(big)}, big))
        self.assertEqual((rows["A"][1]["status"], rows["A"][1]["reason"]),
                         ("inconclusive", "root_outside_declared_log_rate_bounds"))

    def test_tranche_cash_has_one_sign_change_so_nonconventional_is_unreachable(self):
        # Tranche cash after settlement is never negative, so -price then receipts has at most one sign change. The
        # declared `nonconventional_cashflows_require_all_root_method` branch is defensive and unreachable today.
        config = _priced([("2028-01-01", 100, 600, 0), ("2029-01-01", 50, 400, 0)], [("A", 1000, 60_000)], {"A": "990"}, 1000)
        out = model_securitization(copy.deepcopy(config))
        self.assertEqual(out["tranches"][0]["realisedYield"]["status"], "unique")
        for p in out["periods"]:
            for t in p["tranches"]:
                for k in ("interestPaidMinor", "principalPaidMinor", "arrearsPaidMinor", "writedownReimbursedMinor"):
                    self.assertGreaterEqual(i(t[k]), 0)


if __name__ == "__main__":
    unittest.main()
