"""#162: per-period roll-forwards and trigger-date priority behaviour of securitization-1.0.0 on its four synthetic
fixtures (S07's 10 Dec offline recompute, made a test). Independent arithmetic over the producer's output; no
producer, declaration or fixture change. Synthetic and hand-solvable; not held-out evidence (a held-out case needs
its own registered protocol first).
"""
import json
from pathlib import Path
import unittest

from gefi_quant.securitization import model_securitization

CASES = json.loads(Path(__file__).with_name("securitization-fixtures.json").read_text())["cases"]
i = int


class SecuritizationRollForward(unittest.TestCase):
    def runs(self):
        for case in CASES:
            yield case["id"], case["input"], model_securitization(case["input"])

    def test_pool_and_tranche_balances_roll_forward_every_period(self):
        tranche_periods = 0
        for cid, config, out in self.runs():
            pool_opening = i(config["pool"]["openingBalanceMinor"])
            opening = {t["id"]: i(t["openingBalanceMinor"]) for t in config["tranches"]}
            for p in out["periods"]:
                pool = p["pool"]
                with self.subTest(case=cid, period=p["index"]):
                    self.assertEqual(i(pool["openingBalanceMinor"]), pool_opening)
                    self.assertEqual(i(pool["endingBalanceMinor"]), pool_opening - i(pool["scheduledPrincipalMinor"])
                                     - i(pool["prepaymentMinor"]) - i(pool["defaultMinor"]))
                    self.assertEqual(p["conservationResidualMinor"], "0")
                    for t in p["tranches"]:
                        tranche_periods += 1
                        self.assertEqual(i(t["openingBalanceMinor"]), opening[t["trancheId"]])
                        # A writedown reimbursement is paid in cash and never re-opens the balance.
                        self.assertEqual(i(t["closingBalanceMinor"]),
                                         i(t["openingBalanceMinor"]) - i(t["principalPaidMinor"]) - i(t["writedownMinor"]))
                        self.assertGreaterEqual(i(t["closingBalanceMinor"]), 0)
                        opening[t["trancheId"]] = i(t["closingBalanceMinor"])
                pool_opening = i(pool["endingBalanceMinor"])
        self.assertEqual(tranche_periods, 18)

    def test_reimbursements_never_exceed_earlier_writedowns(self):
        reimbursed_rows = 0
        for cid, _, out in self.runs():
            written, paid = {}, {}
            for p in out["periods"]:
                for t in p["tranches"]:
                    k = t["trancheId"]
                    written[k] = written.get(k, 0) + i(t["writedownMinor"])
                    paid[k] = paid.get(k, 0) + i(t["writedownReimbursedMinor"])
                    reimbursed_rows += i(t["writedownReimbursedMinor"]) > 0
                    self.assertLessEqual(paid[k], written[k], (cid, p["index"], k))
        self.assertEqual(reimbursed_rows, 3)

    def test_reserve_rolls_forward_within_its_target(self):
        for cid, config, out in self.runs():
            closing, target = i(config["reserve"]["openingMinor"]), i(config["reserve"]["targetMinor"])
            for p in out["periods"]:
                r = p["reserve"]
                closing += i(r["depositMinor"]) - i(r["drawMinor"]) - i(r["releaseMinor"])
                self.assertEqual(i(r["closingMinor"]), closing, (cid, p["index"]))
                self.assertTrue(0 <= closing <= target, (cid, p["index"]))

    def test_diversion_starts_in_the_period_a_trigger_fails_and_pro_rata_locks_sequential(self):
        for cid, config, out in self.runs():
            locked = False
            for p in out["periods"]:
                failed = [t["id"] for t in p["triggerTests"] if t["state"] == "failed"]
                with self.subTest(case=cid, period=p["index"]):
                    if failed:
                        self.assertIsNotNone(p["diversion"])
                        self.assertEqual(p["diversion"]["cause"], failed[0])
                    else:
                        self.assertIsNone(p["diversion"])
                    if config["waterfallVersion"] == "pro_rata_until_trigger_v1":
                        locked = locked or bool(failed)
                        self.assertEqual(p["principalMode"], "sequential" if locked else "pro_rata")
                    else:
                        self.assertEqual(p["principalMode"], "sequential")


if __name__ == "__main__":
    unittest.main()
