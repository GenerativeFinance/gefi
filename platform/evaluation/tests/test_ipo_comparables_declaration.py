"""GF-M30 ipo-comparables-1.0.0 declaration: pins, recorded-evidence replay, hand-derived prices and proceeds, refusals.

The retained 2026-12-07 observation is registered evidence only; it is not admitted by the financial lane.
"""
import ast
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.ipo import ipo  # noqa: E402
from gefi_quant.ipo_comparables import VERSION, ipo_comparables  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
BASE_DECLARATION = QUANT / "declarations/ipo-1.0.0.json"


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def r(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def peer(name, ev, ebitda, available="2025-12-30"):
    return {"id": name, "sourceId": f"synthetic-{name}", "availableDate": available,
            "enterpriseValueMinor": str(ev), "ltmEbitdaMinor": str(ebitda)}


def config(ebitda=150, debt=250, claims=50, peers=None):
    """The study's offering (100 pre-offering shares; 23 primary and 12 secondary incl. shoe; 7% fee; fixed 5/2)."""
    c = copy.deepcopy(EXAMPLE["input"])
    c["market"]["target"] = {"ltmEbitdaMinor": str(ebitda), "netDebtMinor": str(debt), "otherSeniorClaimsMinor": str(claims)}
    c["market"]["peers"] = peers if peers is not None else [
        peer("A", 500, 100), peer("B", 700, 100), peer("loss", 300, -10), peer("late", 9000, 100, "2026-01-01")]
    return c


class Evidence(unittest.TestCase):
    def test_closed_schemas_and_example_replay(self):
        for schema in (DECLARATION["inputSchema"], DECLARATION["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.assertIs(DECLARATION["inputSchema"]["additionalProperties"], False)
        self.assertEqual(list(INPUT.iter_errors(EXAMPLE["input"])), [])
        result = ipo_comparables(copy.deepcopy(EXAMPLE["input"]))
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((DECLARATION["experimentId"], DECLARATION["issue"]), ("GF-M30", 143))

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

        walk("ipo_comparables")
        walk("__init__")
        self.assertEqual(set(pins), visited)

    def test_recorded_observation_replays_and_is_not_admitted(self):
        evidence = DECLARATION["evidence"]["recordedObservation"]
        self.assertEqual(sha(evidence["observations"]["path"]), evidence["observations"]["sha256"])
        recorded = json.loads((ROOT / evidence["observations"]["path"]).read_bytes())
        self.assertEqual(hashlib.sha256(recorded["testLog"].encode()).hexdigest(), evidence["testLogSha256"])
        self.assertEqual((recorded["status"], recorded["experimentStatus"]), ("passed", "not_run"))
        for source in evidence["studySources"]:
            self.assertEqual(sha(source["path"]), source["sha256"], source["path"])
        producer = DECLARATION["producer"]
        self.assertIn({"path": producer["path"], "sha256": producer["sha256"]}, evidence["studySources"])
        self.assertEqual(ipo_comparables(copy.deepcopy(recorded["input"])), recorded["observed"])
        self.assertEqual(recorded["input"], EXAMPLE["input"])
        def subset(expected, observed):
            """The study states expectations as a nested subset of the observed output."""
            if isinstance(expected, dict):
                return {k: subset(v, observed[k]) for k, v in expected.items()}
            if isinstance(expected, list):
                self.assertEqual(len(expected), len(observed))
                return [subset(e, o) for e, o in zip(expected, observed)]
            return observed
        self.assertEqual(subset(recorded["expected"], recorded["observed"]), recorded["expected"])
        plans = json.loads((ROOT / "ci/financial-owner-reference-plans.json").read_bytes())
        self.assertNotIn(producer["entry"], {p["producer"] for p in plans})

    def test_registered_protocol_measures_ipo_only(self):
        protocol = DECLARATION["evidence"]["registeredGfM30"]["protocol"]
        self.assertEqual(sha(protocol["path"]), protocol["sha256"])
        self.assertNotIn("ipo_comparables", (ROOT / protocol["path"]).read_text())
        self.assertEqual(DECLARATION["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_embedded_schemas_cannot_drift_from_ipo_1_0_0(self):
        defs = DECLARATION["inputSchema"]["$defs"]
        self.assertEqual(defs, DECLARATION["outputSchema"]["$defs"])
        if BASE_DECLARATION.exists():
            base = json.loads(BASE_DECLARATION.read_bytes())
            strip = lambda schema: {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}
            self.assertEqual(defs["offering"], strip(base["inputSchema"]))
            self.assertEqual(defs["offeringResult"], strip(base["outputSchema"]))
            for name, schema in {**base["inputSchema"]["$defs"], **base["outputSchema"]["$defs"]}.items():
                self.assertEqual(defs[name], schema, name)
        else:
            self.assertIn("#1061", " ".join(DECLARATION["contracts"].values()))


class WorkedAndRefused(unittest.TestCase):
    def test_hand_derived_prices_and_proceeds(self):
        # Eligible multiples 5 and 7 (loss and late excluded); even count so the median is 6.
        # EV = multiple x 150; equity = EV - 250 - 50; price = equity / 100 posted half-even.
        # downside 750 -> 450 -> 4.5 -> 4; base 900 -> 600 -> 6; upside 1050 -> 750 -> 7.5 -> 8.
        # At price p: primary 23p, secondary 12p, fee 7% half-even each; issuer net -5, seller net -2.
        result = ipo_comparables(config())
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual(result["computationStatus"], "computed")
        self.assertEqual([(p["id"], p["status"], p["reason"]) for p in result["peers"]],
                         [("A", "included", None), ("B", "included", None),
                          ("loss", "excluded", "nonpositive_enterprise_value_or_ebitda"),
                          ("late", "excluded", "published_after_cutoff")])
        self.assertEqual(result["eligiblePeerCount"], 2)
        self.assertEqual(result["evToEbitdaRange"], {"minimum": r(5), "median": r(6), "maximum": r(7), "spread": r(2)})
        expected = {"downside": (5, 750, 450, Fraction(9, 2), 4), "base": (6, 900, 600, 6, 6),
                    "upside": (7, 1050, 750, Fraction(15, 2), 8)}
        fee = lambda gross: (gross * 7 + 50) // 100 if (gross * 7) % 100 != 50 else (gross * 7) // 100 + ((gross * 7) // 100) % 2
        for row in result["comparableScenarios"]:
            multiple, ev, equity, price, posted = expected[row["name"]]
            with self.subTest(row["name"]):
                self.assertEqual((row["evToEbitda"], row["enterpriseValueMinorExact"], row["preIssueEquityMinorExact"],
                                  row["priceMinorPerShareExact"], row["postedPriceMinorPerShare"], row["reason"]),
                                 (r(multiple), r(ev), r(equity), r(price), str(posted), None))
                primary, secondary = 23 * posted, 12 * posted
                proceeds = row["offeringAtComparablePrice"]
                self.assertEqual((proceeds["primaryGrossMinor"], proceeds["secondaryGrossMinor"]), (str(primary), str(secondary)))
                self.assertEqual((proceeds["issuerUnderwritingMinor"], proceeds["sellerUnderwritingMinor"]),
                                 (str(fee(primary)), str(fee(secondary))))
                self.assertEqual((proceeds["issuerNetProceedsMinor"], proceeds["sellerNetProceedsMinor"]),
                                 (str(primary - fee(primary) - 5), str(secondary - fee(secondary) - 2)))
        # Spot values: at 4, primary 92, fee 6.44 -> 6, issuer net 81; at 8, primary 184, fee 12.88 -> 13, issuer net 166.
        low, high = (result["comparableScenarios"][k]["offeringAtComparablePrice"] for k in (0, 2))
        self.assertEqual((low["primaryGrossMinor"], low["issuerUnderwritingMinor"], low["issuerNetProceedsMinor"]), ("92", "6", "81"))
        self.assertEqual((high["primaryGrossMinor"], high["issuerUnderwritingMinor"], high["issuerNetProceedsMinor"]), ("184", "13", "166"))
        self.assertEqual(result["offeringAtSuppliedPrices"], ipo(copy.deepcopy(config()["offering"])))

    def test_subunit_and_nonpositive_prices_are_never_posted(self):
        # Debt 660 + claims 50: downside equity 40 -> 0.4 -> posts 0 (below unit); base 190 -> 1.9 -> 2; upside 340 -> 3.4 -> 3.
        mixed = ipo_comparables(config(debt=660))
        self.assertEqual(list(OUTPUT.iter_errors(mixed)), [])
        self.assertEqual([(s["postedPriceMinorPerShare"], s["reason"]) for s in mixed["comparableScenarios"]],
                         [(None, "price_below_posting_unit"), ("2", None), ("3", None)])
        self.assertIsNone(mixed["comparableScenarios"][0]["offeringAtComparablePrice"])
        underwater = ipo_comparables(config(debt=2000))
        self.assertEqual(list(OUTPUT.iter_errors(underwater)), [])
        self.assertEqual(underwater["computationStatus"], "unavailable_positive_comparable_prices")
        self.assertEqual({s["reason"] for s in underwater["comparableScenarios"]}, {"nonpositive_preissue_equity"})
        self.assertEqual(underwater["comparableScenarios"][0]["preIssueEquityMinorExact"], r(750 - 2050))

    def test_missing_basis_is_unavailable_not_extrapolated(self):
        for name, c, reason in (("zero_target_ebitda", config(ebitda=0), "nonpositive_target_ebitda"),
                                ("only_excluded", config(peers=[peer("late", 500, 100, "2026-01-01"), peer("loss", 1, 0)]),
                                 "no_eligible_comparables")):
            with self.subTest(name):
                result = ipo_comparables(c)
                self.assertEqual(list(OUTPUT.iter_errors(result)), [])
                self.assertEqual((result["computationStatus"], result["reason"], result["evToEbitdaRange"],
                                  result["comparableScenarios"]), ("unavailable_comparable_valuation", reason, None, []))

    def test_proof_required_is_blocked(self):
        c = config()
        c["requestedAssurance"] = "proof_required"
        result = ipo_comparables(c)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])

    REFUSALS = {
        "money_context": (lambda c: c["market"].update(currency="EUR"), "IPO_COMPARABLE_MONEY_CONTEXT: market"),
        "cutoff_on_offering_date": (lambda c: c["market"].update(informationCutoff="2026-01-01"), "IPO_COMPARABLE_CUTOFF: informationCutoff"),
        "impossible_cutoff": (lambda c: c["market"].update(informationCutoff="2025-02-30"), "INVALID_DATE: informationCutoff"),
        "duplicate_peer": (lambda c: c["market"]["peers"].append(peer("A", 1, 1)), "DUPLICATE_ID: peers.id"),
        "unknown_data_class": (lambda c: c["market"].update(dataClass="paper"), "IPO_COMPARABLE_DATA_CLASS: dataClass"),
        "no_peers": (lambda c: c["market"].update(peers=[]), "IPO_COMPARABLE_PEER_LIMIT: peers"),
        "too_many_peers": (lambda c: c["market"].update(peers=[peer(f"p{i}", 1, 1) for i in range(65)]), "IPO_COMPARABLE_PEER_LIMIT: peers"),
        "negative_claims": (lambda c: c["market"]["target"].update(otherSeniorClaimsMinor="-1"), "NEGATIVE_DOMAIN: target.otherSeniorClaimsMinor"),
        "noncanonical_ev": (lambda c: c["market"]["peers"][0].update(enterpriseValueMinor="0500"), "INVALID_AMOUNT: peers.enterpriseValueMinor"),
        "bad_source": (lambda c: c["market"]["peers"][0].update(sourceId="a b"), "INVALID_ID: peers.sourceId"),
        "peer_extra": (lambda c: c["market"]["peers"][0].update(price="1"), "INPUT_FIELDS: peers"),
        "market_extra": (lambda c: c["market"].update(region="EU"), "INPUT_FIELDS: market"),
        "extra_field": (lambda c: c.update(seed=1), "INPUT_FIELDS: ipoComparables"),
        "unknown_assurance": (lambda c: c.update(requestedAssurance="audit"), "ASSURANCE_POLICY: requestedAssurance"),
    }
    SCHEMA_WIDER = {"money_context", "cutoff_on_offering_date", "impossible_cutoff", "duplicate_peer"}

    def test_typed_refusals(self):
        limitations = " ".join(DECLARATION["limitations"])
        codes = {*DECLARATION["errors"]["modelCodes"], *DECLARATION["errors"]["sharedCodes"]}
        for name, (mutate, expected) in self.REFUSALS.items():
            with self.subTest(name):
                c = config()
                mutate(c)
                with self.assertRaises(NumericalError) as raised:
                    ipo_comparables(c)
                self.assertEqual(str(raised.exception), expected)
                code = expected.split(":")[0]
                self.assertIn(code, codes)
                errors = list(INPUT.iter_errors(c))
                if name in self.SCHEMA_WIDER:
                    self.assertEqual(errors, [])
                    self.assertIn(f"({code})", limitations)
                else:
                    self.assertNotEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
