"""Declarations of the GF-M09, GF-M11 and GF-M12 evaluators, held to their producers (#122, #124, #125)."""
import ast
from copy import deepcopy
from fractions import Fraction as F
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import random
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
SEED, MUTANTS = 122124125, 300


def fr(value):
    return None if value is None else F(int(value["numerator"]), int(value["denominator"]))


def objects(value, at=()):
    """Every place in a JSON value, with its parent container."""
    for key, child in list(value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()):
        yield (*at, key), value, key, child
        yield from objects(child, (*at, key))


def pins(value):
    return [x for x in [value, *(child for *_, child in objects(value))] if isinstance(x, dict) and {"path", "sha256"} <= set(x)]


def _step(target, key):
    return target[int(key)] if isinstance(target, list) else target[key]


def put(path, *value):
    """A change that sets `path` ("cases.0.id") to a value, or deletes it when no value is given."""
    def change(config):
        *parents, last = path.split(".")
        target = config
        for key in parents:
            target = _step(target, key)
        last = int(last) if isinstance(target, list) else last
        if value:
            target[last] = deepcopy(value[0])
        else:
            del target[last]
    return change


def again(path, **updates):
    """A change that appends a copy of the first item of a list, with some fields replaced."""
    def change(config):
        target = config
        for key in path.split("."):
            target = _step(target, key)
        first = target[0]
        target.append({**deepcopy(first), **updates} if isinstance(first, dict) else first)
    return change


def both(*changes):
    return lambda config: [change(config) for change in changes]


def raised_codes(module, entry, stop=()):
    """The NumericalError codes in the source of an entry and of every gefi_quant function it can reach."""
    sources, found, seen, pending = {}, set(), set(), [(module, entry)]

    def load(name):
        if name not in sources:
            functions, names = {}, {}
            for node in ast.parse((QUANT / "gefi_quant" / f"{name}.py").read_text()).body:
                if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                    functions[node.name] = node
                elif isinstance(node, ast.ImportFrom) and node.level:
                    for alias in node.names:
                        names[alias.asname or alias.name] = (node.module, alias.name)
            sources[name] = functions, names
        return sources[name]

    while pending:
        name, function = pending.pop()
        if (name, function) in seen or function in stop:
            continue
        seen.add((name, function))
        functions, names = load(name)
        if function not in functions:
            if function in names and names[function][0]:
                pending.append(names[function])
            continue
        for node in ast.walk(functions[function]):
            if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "NumericalError":
                found.add(node.args[0].value)
            if isinstance(node, ast.Name):
                pending.append((name, node.id))
            elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and names.get(node.value.id, ("",))[0] is None:
                pending.append((names[node.value.id][1], node.attr))
    return found - {"FX_REQUIRED"}  # raised only for a display currency, which no entry passes


SPECIAL = (None, True, False, 0, 1, 2, 3660, "", "0", "1", "-0", "0.5", "1.0", "0.000000000001", "-1", "9223372036854775807", "9999999999999999999",
           "0001-01-01", "9999-12-31", "2026-02-30", "0001-01-01T00:00:00Z", "9999-12-31T23:59:59Z", "2026-02-30T00:00:00Z", "transfer", [], {}, "~")


def mutate(rng, config):
    """One to three random changes: a value from the same field elsewhere, an edge value, or a changed list or object."""
    for _ in range(rng.choice((1, 1, 2, 3))):
        places = list(objects(config))
        _, parent, key, child = rng.choice(places)
        kind = rng.random()
        if kind < 0.45:
            field = key if isinstance(key, str) else None
            pool = [c for _, p, k, c in places if (k == field if field else isinstance(p, list) and type(c) is type(child))]
            parent[key] = deepcopy(rng.choice(pool))
        elif kind < 0.65:
            parent[key] = deepcopy(rng.choice(SPECIAL))
        elif isinstance(parent, list):
            if kind < 0.8:
                parent.insert(rng.randrange(len(parent) + 1), deepcopy(child))
            elif kind < 0.92:
                del parent[key]
            else:
                rng.shuffle(parent)
        elif isinstance(child, list) and child and kind < 0.92:
            rng.choice((child.pop, child.reverse))()
        elif kind > 0.97:
            parent.pop(key) if rng.random() < 0.5 else parent.update({"~": 1})


FREE_TEXT = {"legalName", "text", "description"}
SIGNED = {"missedMaterialIncidentsDelta", "materialIncidentsDelta"}


class Checks:
    """The checks every declaration here must pass. Each issue class supplies its names, codes and hand-worked values."""
    NAMES = {}      # declaration name -> experiment, issue
    CODES = {}      # declaration name -> rows of (code, change to the example, whether inputSchema admits the changed input)
    CASE_CODES = {}  # the same for codes returned inside the result
    UNREACHED = {}  # declaration name -> codes in the source that an earlier check in the same entry always prevents
    MAPS = set()    # output fields whose keys come from the caller or may be absent

    @classmethod
    def setUpClass(cls):
        cls.rows = {}
        for name in cls.NAMES:
            declaration, example = (json.loads((QUANT / "declarations" / f"{name}{end}.json").read_text()) for end in ("", "-example"))
            module, entry = declaration["producer"]["entry"].rsplit(".", 1)
            cls.rows[name] = (declaration, example, getattr(import_module(module), entry),
                              *(Draft202012Validator(declaration[key]) for key in ("inputSchema", "outputSchema")))

    def test_pins_versions_and_the_import_closure_are_current(self):
        modules = sorted({d["producer"]["path"].removeprefix("services/quant-engine/") for d, *_ in self.rows.values()})
        report = json.loads(subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), *modules],
                                           check=True, capture_output=True, text=True).stdout)
        for name, (declaration, _, entry, *_) in self.rows.items():
            producer = declaration["producer"]
            with self.subTest(name):
                self.assertEqual((declaration["experimentId"], declaration["issue"]), self.NAMES[name])
                self.assertEqual(producer["version"], import_module(entry.__module__).VERSION)
                self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
                self.assertEqual((producer["module"], producer["path"]), (entry.__module__, f"services/quant-engine/{entry.__module__.replace('.', '/')}.py"))
                for pin in pins([producer, declaration["evidence"]]):
                    self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"], pin["path"])
                closure = [f"services/quant-engine/{p}" for p in report[producer["path"].removeprefix("services/quant-engine/")]]
                self.assertEqual([d["path"] for d in producer["dependencies"]], closure)
                for test in declaration["evidence"]["tests"]:
                    self.assertTrue((PLATFORM / test).is_file(), test)

    def test_no_result_is_claimed_and_no_owner_is_invented(self):
        for name, (declaration, example, *_) in self.rows.items():
            with self.subTest(name):
                self.assertEqual(declaration["evidence"]["experimentStatus"], "not_run")
                self.assertEqual(example["output"]["experimentStatus"], "not_run")
                self.assertTrue(declaration["owner"].startswith("unassigned: "))
                # Each retained file that states its own status is quoted with that status.
                for pin in pins(declaration["evidence"]):
                    body = json.loads((PLATFORM / pin["path"]).read_text())
                    if "recordedStatus" in pin and "status" in body:
                        self.assertEqual(body["status"], pin["recordedStatus"], pin["path"])

    def test_the_examples_replay_and_conform(self):
        for name, (_, example, entry, inputs, outputs) in self.rows.items():
            with self.subTest(name):
                given = deepcopy(example["input"])
                inputs.validate(given)
                outputs.validate(example["output"])
                self.assertEqual(entry(given), example["output"])
                self.assertEqual(given, example["input"])
                blocked = {**example["input"], "requestedAssurance": "proof_required"}
                inputs.validate(blocked)
                self.assertEqual(entry(blocked)["code"], "UNSUPPORTED_CAPABILITY")
                outputs.validate(entry(blocked))

    def test_the_declared_codes_are_the_codes_the_source_can_raise(self):
        for name, (declaration, _, entry, *_) in self.rows.items():
            errors, module = declaration["errors"], entry.__module__.rsplit(".", 1)[1]
            with self.subTest(name):
                stop = ("explain_alert",) if "caseCodes" in errors else ()
                self.assertEqual(set(errors["codes"]), raised_codes(module, entry.__name__, stop) - self.UNREACHED.get(name, set()))
                if stop:
                    self.assertEqual(set(errors["caseCodes"]), raised_codes("tm_explainer", "explain_alert") - self.UNREACHED[name + " cases"])

    def test_each_declared_code_is_reached(self):
        for name, (declaration, example, entry, inputs, outputs) in self.rows.items():
            self.assertEqual({code for code, *_ in self.CODES[name]}, set(declaration["errors"]["codes"]), name)
            for code, change, admitted in self.CODES[name]:
                config = deepcopy(example["input"])
                change(config)
                with self.subTest(name, code=code):
                    with self.assertRaises(NumericalError) as error:
                        entry(deepcopy(config))
                    self.assertEqual(error.exception.code, code)
                    self.assertEqual(inputs.is_valid(config), admitted)
            self.assertEqual({code for code, *_ in self.CASE_CODES.get(name, ())}, set(declaration["errors"].get("caseCodes", ())), name)
            for code, change, admitted in self.CASE_CODES.get(name, ()):
                config = deepcopy(example["input"])
                change(config)
                with self.subTest(name, caseCode=code):
                    result = entry(deepcopy(config))
                    self.assertEqual(result["sentences"][0]["caseError"], code)
                    self.assertEqual(inputs.is_valid(config), admitted)
                    if admitted:
                        outputs.validate(result)

    def test_random_changes_give_a_conforming_result_or_a_declared_code(self):
        for name, (declaration, example, entry, inputs, outputs) in self.rows.items():
            rng, computed, refused = random.Random(f"{SEED}:{name}"), 0, 0
            for trial in range(MUTANTS):
                config = deepcopy(example["input"])
                mutate(rng, config)
                if not inputs.is_valid(config):
                    continue
                try:
                    result = entry(deepcopy(config))
                except NumericalError as error:
                    self.assertIn(error.code, declaration["errors"]["codes"], (name, trial))
                    refused += 1
                    continue
                except Exception as error:  # noqa: BLE001 - an untyped error is the defect this test looks for
                    self.fail(f"{name} trial {trial}: untyped {type(error).__name__}: {error}")
                computed += 1
                error = next(outputs.iter_errors(result), None)
                self.assertIsNone(error, (name, trial, error and error.message[:300]))
            self.assertGreater(computed, 40, name)
            self.assertGreater(refused, 10, name)

    def test_the_schemas_are_closed_and_bounded(self):
        for name, (declaration, example, _, inputs, outputs) in self.rows.items():
            for part in ("inputSchema", "outputSchema"):
                for at, _, _, schema in [((), None, None, declaration[part]), *objects(declaration[part])]:
                    if not isinstance(schema, dict) or "const" in at or "enum" in at or "properties" in at[-1:]:
                        continue
                    kind = schema.get("type")
                    with self.subTest(name, part=part, at=at):
                        if kind == "object":
                            self.assertTrue(schema.get("additionalProperties") is False or "propertyNames" in schema)
                        elif part == "inputSchema" and kind == "string":
                            self.assertTrue("pattern" in schema or "maxLength" in schema)
                        elif kind == "array":
                            self.assertTrue({"minItems", "maxItems"} <= set(schema))
                        elif part == "inputSchema" and kind == "integer":
                            self.assertTrue({"minimum", "maximum"} <= set(schema))
            for value, validator in ((example["input"], inputs), (example["output"], outputs)):
                for at, parent, key, child in [((), None, None, value), *objects(value)]:
                    if isinstance(child, dict):
                        with self.subTest(name, unknown=at):
                            child["~"] = 1
                            self.assertFalse(validator.is_valid(value))
                            del child["~"]
                    if isinstance(parent, dict) and not self.MAPS & set(at[-3:-1]):
                        with self.subTest(name, missing=at):
                            kept = parent.pop(key)
                            self.assertFalse(validator.is_valid(value))
                            parent[key] = kept

    def test_every_example_value_is_constrained(self):
        for name, (_, example, entry, inputs, outputs) in self.rows.items():
            blocked = entry({**example["input"], "requestedAssurance": "proof_required"})
            for value, validator in ((deepcopy(example["input"]), inputs), (deepcopy(example["output"]), outputs), (blocked, outputs)):
                for at, parent, key, child in objects(value):
                    if isinstance(child, (dict, list)) and child or key in FREE_TEXT:
                        continue
                    for bad in ("~",) if type(child) is not int or key in SIGNED else ("~", -1):
                        with self.subTest(name, at=at, bad=bad):
                            parent[key] = bad
                            self.assertFalse(validator.is_valid(value))
                            parent[key] = child

    def refused_by_schema_and_untyped(self, name, change, kind):
        """A known producer defect: the schema excludes the input, and the producer raises an untyped error on it."""
        _, example, entry, inputs, _ = self.rows[name]
        config = deepcopy(example["input"])
        change(config)
        self.assertFalse(inputs.is_valid(config))
        with self.assertRaises(kind):
            entry(config)

    def result(self, name, *changes):
        _, example, entry, inputs, outputs = self.rows[name]
        config = deepcopy(example["input"])
        both(*changes)(config)
        inputs.validate(config)
        result = entry(config)
        outputs.validate(result)
        return result


ENVELOPE = [("INPUT_FIELDS", put("extra", 1), False), ("ASSURANCE_POLICY", put("requestedAssurance", "full"), False)]
NAN = float("nan")


MERGES, ALIAS = "vendor-identity-eval-merges-1.0.0", "vendor-identity-eval-alias-replay-1.0.0"
SLICE, NAME = "slice1_candidate_groups", "exact_normalised_name_baseline"
VENDOR_CODES = ENVELOPE + [
    ("INVALID_JSON_INPUT", put("vendors.0.annualSpendMinor", NAN), False), ("INVALID_ID", put("vendors.0.id", "a b"), False),
    ("RECORD_COUNT", put("labelledPairs", []), False), ("DUPLICATE_VENDOR_ID", again("vendors"), True),
    ("INVALID_NAME", put("vendors.0.legalName", "  "), True), ("INVALID_TAX_ID", put("vendors.0.taxId", "GB_1"), False),
    ("INVALID_COUNTRY", put("vendors.0.country", "gb"), False), ("INVALID_APPROVAL_STATUS", put("vendors.0.approvalStatus", "ok"), False),
    ("INVALID_AMOUNT", put("vendors.0.annualSpendMinor", "1.5"), False), ("AMOUNT_RANGE", put("vendors.0.annualSpendMinor", "9999999999999999999"), True),
    ("NEGATIVE_DOMAIN", put("vendors.0.annualSpendMinor", "-1"), False), ("DUPLICATE_PAIR_ID", again("labelledPairs"), True),
    ("PAIR_SHAPE", put("labelledPairs.0.vendorIds.1"), False), ("UNKNOWN_VENDOR", put("labelledPairs.0.vendorIds.1", "ZZ"), True),
    ("DUPLICATE_PAIR", again("labelledPairs", id="L99"), True), ("INVALID_PAIR_LABEL", put("labelledPairs.0.label", "maybe"), False)]


class VendorIdentityEvaluators(Checks, unittest.TestCase):
    NAMES = {MERGES: ("GF-M09", 122), ALIAS: ("GF-M09", 122)}
    MAPS = {"keys"}
    CODES = {
        MERGES: VENDOR_CODES + [
            ("SELF_PAIR", put("labelledPairs.0.vendorIds.1", "N1"), False),
            # N1-N2, O1-O2 and N2-O2 are the same supplier, so N1-O1 cannot be different.
            ("INCONSISTENT_LABELS", again("labelledPairs", id="L99", vendorIds=["N2", "O2"]), True)],
        ALIAS: VENDOR_CODES + [
            ("SELF_PAIR", put("labelledPairs.0.vendorIds.1", "A1"), False),
            ("INCONSISTENT_LABELS", again("labelledPairs", id="L99", vendorIds=["A2", "B2"]), True),
            ("INVALID_INTEGER", put("horizonDays", 0), False), ("INVALID_INTEGER", put("minorDigits", 7), False),
            ("INVALID_INTEGER", put("ruleSet.incidentLookbackDays", 3661), False), ("INVALID_CURRENCY", put("currency", "gbp"), False),
            ("INVALID_DECIMAL", put("evidence.0.riskScore", "1e-1"), False), ("DECIMAL_RANGE", put("ruleSet.weights.cyber", "1000001"), True),
            ("WEIGHT_RANGE", put("ruleSet.weights.cyber", "-1"), False),
            ("WEIGHTS_ZERO", put("ruleSet.weights", dict.fromkeys(("financial", "operational", "cyber", "concentration"), "0")), True),
            ("CHANGE_DELTA_RANGE", put("ruleSet.materialChangeDelta", "0"), True), ("SCORE_RANGE", put("evidence.0.riskScore", "1.1"), False),
            ("INVALID_DATE", put("incidents.0.occurredOn", "2025-02-30"), True), ("DUPLICATE_EVIDENCE_ID", again("evidence"), True),
            ("INVALID_COMPONENT", put("evidence.0.component", "legal"), False), ("EVIDENCE_DATE_CONFLICT", again("evidence", id="E9"), True),
            ("DUPLICATE_INCIDENT_ID", again("incidents"), True), ("INVALID_SEVERITY", put("incidents.0.severity", "major"), False),
            ("REPORTED_BEFORE_OCCURRED", put("incidents.0.reportedOn", "2025-12-14"), True),
            ("CHECKPOINT_ORDER", put("checkpoints", ["2026-02-01", "2026-01-01"]), True)]}

    def test_pair_scores_worked_by_hand(self):
        result = self.rows[MERGES][1]["output"]
        rule, name = result["policies"][SLICE], result["policies"][NAME]
        # Same supplier: N (one name and country after dropping Ltd), O (one tax id FR200), R (different names, one tax id
        # missing), S (one name, two countries). Different: P (one name, two countries and tax ids), Q (one name and
        # country after dropping Inc and LLC), N1-O1.
        self.assertEqual([rule[k] for k in ("truePositives", "falseMerges", "missedMerges", "trueNegatives")], [2, 1, 2, 2])
        self.assertEqual((rule["truePositivePairIds"], [x["pairId"] for x in rule["missedMergeList"]]), (["L1", "L2"], ["L5", "L6"]))
        self.assertEqual([(x["pairId"], x["matchedOn"], x["conflicts"]) for x in rule["falseMergeList"]], [("L4", ["nameCountry"], ["conflicting_tax_ids"])])
        self.assertEqual([fr(rule[k]) for k in ("precision", "recall", "falseMergeRate")], [F(2, 3), F(2, 4), F(1, 3)])
        # The baseline keeps Ltd, Inc and LLC and ignores the country, so it pairs only P and S.
        self.assertEqual([name[k] for k in ("truePositives", "falseMerges", "missedMerges", "trueNegatives")], [1, 1, 3, 2])
        self.assertEqual([fr(name[k]) for k in ("precision", "recall", "falseMergeRate")], [F(1, 2), F(1, 4), F(1, 3)])

    def test_alias_replay_worked_by_hand(self):
        result = self.rows[ALIAS][1]["output"]
        self.assertEqual(result["pairScores"][SLICE], {"truePositives": 1, "falseMerges": 0, "missedMerges": 1, "precision": {"numerator": "1", "denominator": "1"},
                                                       "recall": {"numerator": "1", "denominator": "2"}})

        def seen(scenario, policy="model"):
            row = result["scenarios"][scenario]["policies"][policy]
            return row["materialIncidents"], row["missedIncidentIds"], row["alerts"], fr(row["alertPrecision"])
        # Score = (0.4 + operational) / 2 against 0.5: an alert needs operational >= 0.6, so one material incident (0.8).
        # Material incidents after 1 January and up to 1 February + 31 days = 4 March count.
        # As recorded, 1 January has no alert, and on 1 February A1 (I2) and B1 (J2) alert with nothing after them.
        self.assertEqual(seen("as_recorded"), (2, ["I2", "J2"], 2, F(0)))
        # Merged, I1 and J1 alert A1 and B1 on 1 January, before I2 and J2. A1's 1 February alert comes before I3. B1's does not.
        self.assertEqual(seen("all_labelled_merges"), (3, [], 4, F(3, 4)))
        # The rule finds A but not B: B1's 1 January alert is lost.
        self.assertEqual(seen("confirmed_slice1_candidate_merges"), (3, ["J2"], 3, F(2, 3)))
        # The name baseline confirms nothing.
        self.assertEqual(seen("confirmed_baseline_merges"), seen("as_recorded"))
        # Any reported incident alerts the history baseline, so the minor M1 already alerts B1 on 1 January.
        self.assertEqual(seen("as_recorded", "incident_history_baseline"), (2, ["I2"], 3, F(1, 3)))
        rule, name = result["missedMergeEffect"][SLICE], result["missedMergeEffect"][NAME]
        fields = ("missedMerges", "incidentIdsLostToMissedMerges", "notEvaluatedUnderScenario", "missedMaterialIncidentsDelta", "materialIncidentsDelta")
        self.assertEqual([rule[k] for k in fields], [1, ["J2"], [], 1, 0])
        self.assertEqual([name[k] for k in fields], [2, ["I2", "I3", "J2"], ["I3"], 2, -1])
        self.assertEqual([(x["incidentId"], x["canonicalVendorId"]) for x in result["aliasIncidents"]], [("I1", "A1"), ("I3", "A1"), ("J1", "B1")])

    def test_checkpoints_that_leave_the_calendar_are_excluded(self):
        for day in ("0001-01-01", "9999-12-31"):
            self.refused_by_schema_and_untyped(ALIAS, put("checkpoints", [day]), OverflowError)
        # The first and last admitted dates compute with the longest lookback and horizon.
        self.result(ALIAS, put("checkpoints", ["0012-01-01", "9988-12-31"]), put("horizonDays", 3660), put("ruleSet.incidentLookbackDays", 3660))

    def test_placeholder_tax_ids_pair_unrelated_vendors_as_declared(self):
        result = self.result(MERGES, put("vendors.0.taxId", "-"), put("vendors.2.taxId", "."))
        self.assertIn(("L7", ["taxId"]), [(x["pairId"], x["matchedOn"]) for x in result["policies"][SLICE]["falseMergeList"]])


if __name__ == "__main__":
    unittest.main()
