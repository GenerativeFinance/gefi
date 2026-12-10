"""GF-M48 debt-construction-capitalization-1.0.0 declaration: pins, closure, evidence replay, worked cases, refusals.

Stacked on #1115's preregistered slice. The slice and the 2026-12-07 observation are registered evidence, not admitted.
"""
import ast
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
sys.path.insert(0, str(ROOT / "evaluation"))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.debt_construction import VERSION, construction_capitalization  # noqa: E402
import gfm48_construction_capitalization as scorer  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def facility(**overrides):
    """ACT/360, 90-day periods (Y = 1/4) at 8%: 2% of drawn principal per period."""
    config = {"currency": "EUR", "minorDigits": 2, "openingCashMinor": "1000", "openingPrincipalMinor": "500000",
              "commitmentMinor": "520000", "annualCouponPpm": 80_000, "dayCount": "ACT/360",
              "maturityDate": "2027-01-01", "requestedAssurance": "none",
              "periods": [{"startDate": "2026-01-01", "endExclusive": "2026-04-01", "constructionCapexMinor": "10000",
                           "sponsorFundingMinor": "0", "requestedDrawMinor": "10000"},
                          {"startDate": "2026-04-01", "endExclusive": "2026-06-30", "constructionCapexMinor": "0",
                           "sponsorFundingMinor": "9600", "requestedDrawMinor": "5000"}]}
    config.update(overrides)
    return config


class Evidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = construction_capitalization(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((DECLARATION["experimentId"], DECLARATION["issue"]), ("GF-M48", 160))

    def test_producer_pins_are_the_complete_import_closure(self):
        producer = DECLARATION["producer"]
        pins = {p["path"]: p["sha256"] for p in [producer, *producer["dependencies"]]}
        visited = set()

        def walk(name):
            path = f"services/quant-engine/gefi_quant/{name}.py"
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1 and node.module:
                    walk(node.module.split(".")[0])

        walk("debt_construction")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_preregistered_slice_binds_this_producer_and_replays(self):
        slice_ = DECLARATION["evidence"]["preregisteredSlice"]
        for key in ("protocol", "fixtures", "scorer", "result"):
            self.assertEqual(sha(slice_[key]["path"]), slice_[key]["sha256"], key)
        protocol = json.loads((ROOT / slice_["protocol"]["path"]).read_bytes())
        result = json.loads((ROOT / slice_["result"]["path"]).read_bytes())
        producer = DECLARATION["producer"]
        self.assertIs(protocol["declaredBeforeExecution"], True)
        self.assertEqual(protocol["producer"], {"path": producer["path"], "sha256": producer["sha256"]})
        self.assertEqual(protocol["producerVersion"], VERSION)
        self.assertEqual(protocol["fixtures"]["sha256"], slice_["fixtures"]["sha256"])
        self.assertEqual(result["protocol"]["sha256"], slice_["protocol"]["sha256"])
        self.assertEqual((result["status"], result["admission"], slice_["admission"]), ("passed", "not_admitted", "not_admitted"))
        self.assertTrue(protocol["admission"].startswith("Not admitted."))
        # v1 debt evidence is preserved: the pinned debt.py is the v1 producer.
        debt = next(p for p in producer["dependencies"] if p["path"].endswith("/debt.py"))
        self.assertEqual(debt["sha256"], protocol["preserved"]["v1DebtProducerSha256"])
        fixtures = json.loads((ROOT / slice_["fixtures"]["path"]).read_bytes())
        for case in fixtures["cases"]:
            with self.subTest(case["id"]):
                self.assertEqual(list(INPUT.iter_errors(case["input"])), [])
                self.assertEqual(list(OUTPUT.iter_errors(construction_capitalization(copy.deepcopy(case["input"])))), [])
        base = next(c["input"] for c in fixtures["cases"] if c["id"] == fixtures["baseCase"])
        for refusal in fixtures["refusals"]:
            with self.subTest(refusal["id"]):
                config = scorer.mutate(base, *refusal["set"])
                expected = refusal["expected"]
                if "raises" in expected:
                    with self.assertRaises(NumericalError) as raised:
                        construction_capitalization(config)
                    self.assertEqual(str(raised.exception), expected["raises"])
                else:
                    got = construction_capitalization(config)
                    self.assertEqual({k: got[k] for k in expected["returns"]}, expected["returns"])
                    self.assertEqual(list(OUTPUT.iter_errors(got)), [])

    def test_recorded_observation_replays_at_its_source_bytes(self):
        recorded = DECLARATION["evidence"]["recordedObservation"]
        self.assertEqual(sha(recorded["observations"]["path"]), recorded["observations"]["sha256"])
        for source in recorded["studySources"]:
            self.assertEqual(sha(source["path"]), source["sha256"], source["path"])
        study = json.loads((ROOT / recorded["observations"]["path"]).read_bytes())
        for case in study["cases"]:
            with self.subTest(case["id"]):
                got = construction_capitalization(copy.deepcopy(case["input"]))
                self.assertEqual(got, case["observed"])
                self.assertEqual([r["closingPrincipalMinor"] for r in got["periods"]], case["expectedClosingPrincipalMinor"])
                self.assertEqual([r["fundingShortfallMinor"] for r in got["periods"]], case["expectedFundingShortfallMinor"])
                self.assertEqual(list(OUTPUT.iter_errors(got)), [])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(DECLARATION["producer"]["entry"], {p["producer"] for p in plans})

    def test_registered_gfm48_protocol_does_not_cover_this_producer(self):
        protocol = DECLARATION["evidence"]["registeredGfM48"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertEqual(json.loads((ROOT / protocol["path"]).read_bytes())["engine"], "gefi_quant.debt")
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")


class WorkedAndRefused(unittest.TestCase):
    def test_hand_worked_cap_then_cash_coupon(self):
        # P1: draw 10,000 -> drawn 510,000; interest 2% = 10,200; capacity 10,000 capitalizes, 200 due in cash.
        #     cash 1,000 + 10,000 - 10,000 = 1,000, pay 200 -> 800; principal 520,000 = commitment.
        # P2: requested 5,000 denied (no capacity); interest 520,000 x 2% = 10,400 all cash;
        #     cash 800 + 9,600 = 10,400, pay 10,400 -> 0. Handoff 2026-06-30: cash 0, principal 520,000.
        result = construction_capitalization(facility())
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        p1, p2 = result["periods"]
        self.assertEqual((p1["drawMinor"], p1["accruedInterestMinor"], p1["capitalizedInterestMinor"],
                          p1["cashInterestPaidMinor"], p1["closingCashMinor"], p1["closingPrincipalMinor"],
                          p1["undrawnCapacityMinor"]), ("10000", "10200", "10000", "200", "800", "520000", "0"))
        self.assertEqual((p2["drawMinor"], p2["deniedDrawMinor"], p2["accruedInterestMinor"], p2["capitalizedInterestMinor"],
                          p2["cashInterestPaidMinor"], p2["closingCashMinor"]), ("0", "5000", "10400", "0", "10400", "0"))
        self.assertEqual(result["operatingHandoff"], {"startDate": "2026-06-30", "openingCashMinor": "0",
                                                      "openingPrincipalMinor": "520000", "openingUnpaidInterestMinor": "0",
                                                      "openingUnpaidFeesMinor": "0"})
        # Start/end reconciliation across the path: principal 500,000 + draws 10,000 + capitalized 10,000.
        self.assertEqual(500_000 + sum(int(r["drawMinor"]) + int(r["capitalizedInterestMinor"]) for r in result["periods"]), 520_000)
        self.assertEqual(1_000 + sum(int(r["sponsorFundingMinor"]) + int(r["drawMinor"]) - int(r["constructionCapexMinor"])
                                     - int(r["cashInterestPaidMinor"]) for r in result["periods"]), 0)

    def test_one_unit_short_blocks_with_prefix(self):
        config = facility()
        config["periods"][1]["sponsorFundingMinor"] = "9599"
        result = construction_capitalization(config)
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((result["computationStatus"], result["code"], result["operatingHandoff"]),
                         ("blocked", "CONSTRUCTION_FUNDING_REQUIRED", None))
        self.assertEqual([(r["unpaidInterestMinor"], r["fundingShortfallMinor"]) for r in result["periods"]],
                         [("0", "0"), ("1", "1")])

    def test_interest_posts_half_even_once(self):
        # One ACT/360 day at 10%: principal / 3600. 1,800 -> 0.5 -> 0; 5,400 -> 1.5 -> 2.
        for principal, expected in (("1800", "0"), ("5400", "2")):
            with self.subTest(principal=principal):
                config = facility(openingPrincipalMinor=principal, commitmentMinor="1000000", annualCouponPpm=100_000,
                                  periods=[{"startDate": "2026-01-01", "endExclusive": "2026-01-02",
                                            "constructionCapexMinor": "0", "sponsorFundingMinor": "0",
                                            "requestedDrawMinor": "0"}])
                self.assertEqual(construction_capitalization(config)["periods"][0]["accruedInterestMinor"], expected)

    def test_proof_required_is_blocked(self):
        result = construction_capitalization(facility(requestedAssurance="proof_required"))
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])

    REFUSALS = {
        "principal_over_commitment": (lambda c: c.update(openingPrincipalMinor="520001"), "COMMITMENT_EXCEEDED: openingPrincipalMinor"),
        "gap_between_periods": (lambda c: c["periods"][1].update(startDate="2026-04-02"), "NONCONTIGUOUS_PERIODS: startDate"),
        "runs_to_maturity": (lambda c: c.update(maturityDate="2026-06-30"), "OPERATING_TERM_REQUIRED_AT_MATURITY: endExclusive"),
        "impossible_date": (lambda c: c["periods"][0].update(endExclusive="2026-02-30"), "INVALID_DATE: endExclusive"),
        "period_over_366_days": (lambda c: c.update(periods=[{**c["periods"][0], "endExclusive": "2027-01-03"}],
                                                    maturityDate="2028-01-01"), "INVALID_INTEGER: periodDays"),
        "reversed_period": (lambda c: c["periods"][0].update(endExclusive="2025-12-31"), "INVALID_INTEGER: periodDays"),
        "no_periods": (lambda c: c.update(periods=[]), "PERIOD_LIMIT: periods"),
        "thirty_360": (lambda c: c.update(dayCount="30/360"), "UNSUPPORTED_DAY_COUNT: dayCount"),
        "noncanonical_cash": (lambda c: c.update(openingCashMinor="01000"), "INVALID_AMOUNT: openingCashMinor"),
        "negative_capex": (lambda c: c["periods"][0].update(constructionCapexMinor="-1"), "NEGATIVE_DOMAIN: constructionCapexMinor"),
        "coupon_above_100pct": (lambda c: c.update(annualCouponPpm=1_000_001), "INVALID_INTEGER: annualCouponPpm"),
        "lowercase_currency": (lambda c: c.update(currency="eur"), "INVALID_CURRENCY: currency"),
        "extra_field": (lambda c: c.update(sweepPpm=0), "INPUT_FIELDS: construction_debt"),
        "period_extra": (lambda c: c["periods"][0].update(feeMinor="0"), "INPUT_FIELDS: period"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), "ASSURANCE_POLICY: requestedAssurance"),
    }
    SCHEMA_WIDER = {"principal_over_commitment", "gap_between_periods", "runs_to_maturity", "impossible_date",
                    "period_over_366_days", "reversed_period"}

    def test_typed_refusals(self):
        limitations = " ".join(DECLARATION["limitations"])
        codes = {*DECLARATION["errors"]["modelCodes"], *DECLARATION["errors"]["sharedCodes"]}
        for name, (mutate, expected) in self.REFUSALS.items():
            with self.subTest(name):
                config = facility()
                mutate(config)
                with self.assertRaises(NumericalError) as raised:
                    construction_capitalization(config)
                self.assertEqual(str(raised.exception), expected)
                code = expected.split(":")[0]
                self.assertIn(code, codes)
                errors = list(INPUT.iter_errors(config))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(errors, [])
                    self.assertIn(f"({code}", limitations)
                else:
                    self.assertNotEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
