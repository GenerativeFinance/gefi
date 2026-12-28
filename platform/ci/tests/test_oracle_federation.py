"""Federation verification fixtures (#1645, GEFI-INT-08.07).

Positive and adversarial rounds over synthetic participants, checked against
hand-written expectations. Prototype cryptography: no security or privacy claim.
"""
import ast
import copy
import importlib.util
import json
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "ci" / "financial-oracle" / "federation"
sys.path.insert(0, str(HERE))


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


# Load by path: reports/ also ships a module named build_fixtures.
build_fixtures = _load("federation_build_fixtures", HERE / "build_fixtures.py")
import secagg_oracle as o  # noqa: E402

ROUNDS = {f["fixture_id"]: f for f in json.loads((HERE / "fixtures" / "rounds.json").read_text())["rounds"]}
EXPECTED = json.loads((HERE / "fixtures" / "expected.json").read_text())["cases"]


def is_prime(n: int) -> bool:
    """Deterministic Miller-Rabin for n < 3.3e24 (first 13 prime bases)."""
    if n < 2:
        return False
    bases = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41)
    if n in bases:
        return True
    if any(n % b == 0 for b in bases):
        return False
    d, s = n - 1, 0
    while d % 2 == 0:
        d, s = d // 2, s + 1
    for a in bases:
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


class FixtureSet(unittest.TestCase):
    def test_committed_fixtures_are_reproduced_byte_for_byte(self):
        self.assertEqual((HERE / "fixtures" / "rounds.json").read_text(), build_fixtures.render())

    def test_every_fixture_has_a_hand_written_expectation_and_vice_versa(self):
        self.assertEqual(set(ROUNDS), set(EXPECTED))

    def test_fixtures_are_synthetic_and_flagged_as_prototype(self):
        document = json.loads((HERE / "fixtures" / "rounds.json").read_text())
        self.assertTrue(document["prototype_cryptography"])
        self.assertEqual(document["data_scope"], "public_synthetic")
        for fixture in ROUNDS.values():
            self.assertEqual(fixture["data_scope"], "public_synthetic")
            self.assertTrue(all(p["participant"].startswith("synthetic-") for p in fixture["roster"]))

    def test_issue_required_failure_classes_are_all_covered(self):
        reasons = {e.get("reason") for e in EXPECTED.values()}
        for required in ("malformed_share", "invalid_share", "replayed_submission", "round_binding_mismatch",
                         "duplicate_submission", "participant_dropout", "release_threshold_unmet",
                         "proof_rejected", "proof_unavailable", "proof_statement_mismatch",
                         "privacy_budget_exhausted"):
            self.assertIn(required, reasons)


class Outcomes(unittest.TestCase):
    def test_each_round_matches_its_independent_expectation(self):
        for fixture_id, fixture in ROUNDS.items():
            with self.subTest(fixture_id):
                expected, result = EXPECTED[fixture_id], o.evaluate_round(fixture)
                self.assertEqual(result["outcome"], expected["outcome"])
                self.assertEqual(result["privacy"]["state"], expected["privacy"])
                if expected["outcome"] == "refused":
                    self.assertEqual((result["reason"], result["detail"]), (expected["reason"], expected["detail"]))
                    continue
                aggregate = result["aggregate"]
                self.assertEqual((aggregate["weighted_sum"], aggregate["weight_total"], aggregate["exact"], aggregate["released_value"]),
                                 (expected["weighted_sum"], expected["weight_total"], expected["exact"], expected["released_value"]))
                self.assertEqual(result["privacy"]["charged"], expected["charged"])
                self.assertTrue(result["privacy"]["epsilon_bound"].startswith(expected["epsilon_bound"]))
                self.assertEqual(result["rejected_release_shares"], expected["rejected_release_shares"])
                self.assertEqual(result["privacy"]["differential_privacy"], "accounting_only_no_sampler")

    def test_no_refusal_reports_any_success_signal(self):
        for fixture_id, fixture in ROUNDS.items():
            result = o.evaluate_round(fixture)
            if result["outcome"] == "refused":
                with self.subTest(fixture_id):
                    self.assertTrue(result["reason"])
                    self.assertEqual(result["accepted_cohort"], 0)
                    self.assertIsNone(result["aggregate"])
                    self.assertNotIn(result["privacy"]["state"], ("reserved", "possible", "disclosed"))

    def test_every_result_carries_the_prototype_limitations(self):
        for fixture in ROUNDS.values():
            self.assertIn("prototype_67_bit_group_no_security_claim", o.evaluate_round(fixture)["limitations"])

    def test_structural_garbage_is_refused_not_raised(self):
        base = ROUNDS["positive-reference"]
        for label, value in (("none", None), ("list", []), ("number", 7), ("missing-key", {"participant": "synthetic-p1"})):
            with self.subTest(label):
                fixture = copy.deepcopy(base)
                fixture["submissions"][0] = value
                self.assertEqual(o.evaluate_round(fixture)["reason"], "malformed_submission")
        fixture = copy.deepcopy(base)
        fixture["submissions"][0]["nonce"] = "zz"
        self.assertEqual(o.evaluate_round(fixture)["reason"], "malformed_nonce")

    def test_released_value_rounds_ties_to_even(self):
        for updates, expected in (((1, 2), 2), ((1, 4), 2), ((3, 4), 4), ((-1, -2), -2)):
            with self.subTest(updates):
                fixture = copy.deepcopy(ROUNDS["positive-reference"])
                weights = {"synthetic-p1": 1, "synthetic-p2": 1, "synthetic-p3": 2}
                fixture["roster"] = [p | {"weight": weights[p["participant"]]} for p in fixture["roster"]]
                contributions = (*updates, 0)  # the weights total 4, so doubling the first two gives a half
                fixture["submissions"] = [build_fixtures.submission(pid, 2 * u, w, tag="ties")
                                          for (pid, w), u in zip(weights.items(), contributions)]
                fixture["previously_seen_nonces"] = []
                result = o.evaluate_round(fixture)
                self.assertEqual(result["aggregate"]["released_value"], expected)
                self.assertEqual(result["aggregate"]["exact"], f"{sum(updates)}/2")


class PrototypeGroup(unittest.TestCase):
    def test_parameters_are_prime_and_generators_have_order_p(self):
        self.assertTrue(is_prime(o.P))
        self.assertTrue(is_prime(o.Q))
        self.assertEqual((o.Q - 1) % o.P, 0)
        for generator in (o.G, o.H):
            self.assertNotEqual(generator, 1)
            self.assertEqual(pow(generator, o.P, o.Q), 1)
        self.assertNotEqual(pow(2, o.P, o.Q), 1, "the malformed-commitment fixture relies on 2 being outside the subgroup")

    def test_group_is_documented_as_too_small_for_any_security_claim(self):
        self.assertLess(o.Q.bit_length(), 128)
        self.assertIn("PROTOTYPE CRYPTOGRAPHY", o.__doc__)


class Privacy(unittest.TestCase):
    def test_rdp_bound_agrees_with_an_independent_float_computation(self):
        for sigmas, delta in (([2.0, 2.0], 1e-5), ([1.1] * 3, 1e-6), ([5.0], 1e-5), ([0.8, 3.0, 9.0], 1e-7)):
            with self.subTest(sigmas=sigmas, delta=delta):
                inverse = sum(1 / s ** 2 for s in sigmas)
                reference = min(a * inverse / 2 + math.log(1 / delta) / (a - 1) for a in o.RDP_ORDERS)
                self.assertAlmostEqual(float(o.rdp_epsilon(sigmas, delta)), reference, places=11)

    def test_order_grid_matches_the_published_accountant_orders(self):
        source = (ROOT / "services/privacy-accountant/gefi_privacy_accountant/__init__.py").read_text()
        tree = ast.parse(source)
        orders = next(ast.literal_eval(node.value) for node in tree.body
                      if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "ORDERS" for t in node.targets))
        self.assertEqual(tuple(orders), o.RDP_ORDERS)

    def test_exhaustion_boundary_and_no_refund(self):
        scope = {"delta": 1e-5, "max_epsilon": 3.6447036378528898}
        prior = [{"operation_key": "k1", "input_digest": "a" * 64, "noise_multiplier": 2.0, "state": "possible"}]
        self.assertEqual(o.reserve_release({"scope": scope, "releases": prior},
                                           {"operation_key": "k2", "input_digest": "b" * 64, "noise_multiplier": 2.0})["state"], "reserved")
        tighter = scope | {"max_epsilon": 3.6447036378528}
        with self.assertRaises(o.Refusal) as caught:
            o.reserve_release({"scope": tighter, "releases": prior},
                              {"operation_key": "k2", "input_digest": "b" * 64, "noise_multiplier": 2.0})
        self.assertEqual(caught.exception.reason, "privacy_budget_exhausted")
        cancelled = [prior[0] | {"state": "cancelled"}]
        self.assertEqual(o.reserve_release({"scope": tighter, "releases": cancelled},
                                           {"operation_key": "k2", "input_digest": "b" * 64, "noise_multiplier": 2.0})["state"], "reserved")

    def test_invalid_noise_multiplier_is_refused(self):
        for sigma in (0, -1.0, float("nan"), "2.0", True):
            with self.subTest(sigma=sigma), self.assertRaises(o.Refusal):
                o.reserve_release({"scope": {"delta": 1e-5, "max_epsilon": 9.0}, "releases": []},
                                  {"operation_key": "k", "input_digest": "a" * 64, "noise_multiplier": sigma})


class Isolation(unittest.TestCase):
    def setUp(self):
        self.fixture = ROUNDS["positive-reference"]
        self.result = o.evaluate_round(self.fixture)

    def test_coordinator_view_holds_no_individual_share_or_contribution(self):
        view = json.dumps(o.coordinator_view(self.fixture, self.result))
        for s in self.fixture["submissions"]:
            for share in s["shares"].values():
                self.assertNotIn(share["f"], view)
                self.assertNotIn(share["g"], view)
        for _, update, weight in build_fixtures.PARTICIPANTS:
            self.assertNotIn(f'"{update * weight}"', view)
        self.assertNotIn("shares", json.loads(view)["commitments"])

    def test_each_recipient_receives_only_its_own_shares(self):
        for recipient in o.RECIPIENTS:
            view = o.recipient_view(self.fixture["submissions"], recipient)
            self.assertEqual(set(view), {p["participant"] for p in self.fixture["roster"]})
            others = [s["shares"][r] for s in self.fixture["submissions"] for r in o.RECIPIENTS if r != recipient]
            text = json.dumps(view)
            self.assertFalse(any(share["f"] in text for share in others))

    def test_one_recipient_share_is_consistent_with_any_contribution(self):
        # Degree-one Shamir: for every alternative contribution c' there is a slope giving the same share.
        s = next(s for s in self.fixture["submissions"] if s["participant"] == "synthetic-p2")
        share = int(s["shares"]["r1"]["f"])
        for alternative in (0, 1, -7, 10 ** 6):
            slope = (share - o.encode(alternative)) * pow(o.RECIPIENT_X["r1"], o.P - 2, o.P) % o.P
            self.assertEqual((o.encode(alternative) + slope * o.RECIPIENT_X["r1"]) % o.P, share)

    def test_threat_bound_two_colluding_recipients_learn_a_contribution(self):
        # Documented assumption: at most one colluding recipient. Two together recover c = 2*10.
        s = next(s for s in self.fixture["submissions"] if s["participant"] == "synthetic-p2")
        points = [(o.RECIPIENT_X[r], int(s["shares"][r]["f"])) for r in ("r1", "r3")]
        self.assertEqual(o.decode(o._lagrange_at_zero(points)), 20)


class RustBoundaryHarness(unittest.TestCase):
    """Static drift guard for the opt-in loopback harness; the binary itself is not built here."""

    def test_every_expected_code_is_still_emitted_by_the_rust_source(self):
        import rust_boundary
        source = (ROOT / "services" / "secure-aggregation" / "src" / "main.rs").read_text()
        for name, _path, _payload, status, code in rust_boundary.CASES:
            self.assertIn(f'"{code}"', source, name)
            self.assertIn(status, (410, 422, 503), name)
        # No case in the harness table may expect an accepted aggregate.
        self.assertFalse([c for c in rust_boundary.CASES if c[3] < 400])


if __name__ == "__main__":
    unittest.main()
