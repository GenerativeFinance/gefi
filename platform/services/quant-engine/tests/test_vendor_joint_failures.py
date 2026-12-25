import copy
from fractions import Fraction as F
from itertools import combinations
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vendor_joint_failures import joint_failures
from test_vendor_dependencies import graph


def run(g, limit=1000):
    return joint_failures({"graph": g, "maxPairs": limit, "requestedAssurance": "none"})


def brute(g, failed):
    """Critical processes down when `failed` parties fail, straight from the declared records."""
    subs = {s["id"]: s["subProcessorIds"] for s in g["subProcessors"]}

    def down_sub(x):
        return x in failed or any(down_sub(y) for y in subs[x])

    down = {s["id"]: s["vendorId"] in failed or any(down_sub(x) for x in s["subProcessorIds"]) for s in g["services"]}
    return {p["id"] for p in g["processes"] if p["critical"] and
            any(all(down[s] for s in r["serviceIds"]) for r in p["requirements"])}


def random_graph(r):
    vendors, subs = [f"V{i}" for i in range(4)], [f"S{i}" for i in range(4)]
    services = [{"id": f"X{i}", "vendorId": r.choice(vendors), "subProcessorIds": r.sample(subs, r.randint(0, 2))} for i in range(6)]
    return {"graphVersion": "g", "requestedAssurance": "none", "vendors": [{"id": v} for v in vendors],
            "subProcessors": [{"id": s, "subProcessorIds": r.sample(subs[i + 1:], r.randint(0, min(1, 3 - i)))} for i, s in enumerate(subs)],
            "services": services,
            "processes": [{"id": f"P{i}", "critical": r.random() < 0.8, "requirements": [
                {"id": f"r{j}", "serviceIds": r.sample([s["id"] for s in services], r.randint(1, 3))} for j in range(r.randint(1, 2))]}
                for i in range(4)]}


class VendorJointFailureTests(unittest.TestCase):
    def test_hand_pairs_for_the_shared_dependency_graph(self):
        # P4 needs B1 or C2. B1 fails with VB, SX or SY; C2 fails only with VC. P1 and P2 already have single points.
        r = run(graph())
        p4 = next(p for p in r["processes"] if p["processId"] == "P4")
        self.assertEqual([x["partyIds"] for x in p4["minimalPairs"]], [["SX", "VC"], ["SY", "VC"], ["VB", "VC"]])
        self.assertEqual(p4["status"], "fails_with_two")
        pair = next(x for x in r["pairs"] if x["partyIds"] == ["VB", "VC"])
        self.assertEqual((pair["addedCriticalProcesses"], pair["alreadyDisruptedByOneAlone"]), (["P4"], ["P1"]))
        self.assertEqual(pair["criticalDisruptionShare"], {"numerator": "2", "denominator": "3"})

    def test_matches_brute_force_over_every_pair_of_seeded_graphs(self):
        r, checked = random.Random(122), 0
        for _ in range(120):
            g = random_graph(r)
            result = run(g)
            got = {tuple(p["partyIds"]): p for p in result["pairs"]}
            names = sorted(x["id"] for x in g["vendors"] + g["subProcessors"])
            for a, b in combinations(names, 2):
                either, both = brute(g, {a}) | brute(g, {b}), brute(g, {a, b})
                added = sorted(both - either)
                self.assertEqual(got.get((a, b), {}).get("addedCriticalProcesses", []), added)
                if added:
                    checked += 1
                    share = got[(a, b)]["criticalDisruptionShare"]
                    self.assertEqual(F(int(share["numerator"]), int(share["denominator"])), F(len(both), result["criticalProcesses"]))
        self.assertGreater(checked, 100)

    def test_three_independent_services_survive_any_two(self):
        g = graph()
        g["processes"] = [{"id": "P", "critical": True, "requirements": [{"id": "r", "serviceIds": ["A2", "B1", "C2"]}]}]
        r = run(g)
        self.assertEqual((r["pairs"], r["criticalProcessesSurvivingAnyTwo"]), ([], ["P"]))

    def test_limit_refuses_instead_of_truncating(self):
        with self.assertRaises(NumericalError) as raised:
            run(graph(), 1)
        self.assertEqual(raised.exception.code, "PAIR_LIMIT")

    def test_refusals_proof_order_and_immutability(self):
        cyclic = graph()
        cyclic["subProcessors"][1]["subProcessorIds"] = ["SX"]
        for g, code in ((cyclic, "DEPENDENCY_CYCLE"), ({**graph(), "requestedAssurance": "proof_required"}, "ASSURANCE_POLICY")):
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                run(g)
            self.assertEqual(raised.exception.code, code)
        g = graph()
        original = copy.deepcopy(g)
        first = run(g)
        self.assertEqual(g, original)
        for key in ("vendors", "subProcessors", "services", "processes"):
            g[key].reverse()
        self.assertEqual(run(g)["pairs"], first["pairs"])
        self.assertEqual(joint_failures({"graph": g, "maxPairs": 9, "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
