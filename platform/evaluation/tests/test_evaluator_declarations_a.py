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


REVIEW, TYPOLOGY, ROBUST, GROUND = ("tm-review-metrics-review-log-1.0.0", "tm-review-metrics-typology-1.0.0",
                                    "tm-review-metrics-checker-robustness-1.0.0", "tm-grounding-eval-1.0.0")


def checker_codes(at, drafted=True):
    """Every tm_explainer code, reached through the alert at `at`."""
    sentences = at + ".draft.sentences"
    big, bigger = "4900000000000000000", "9000000000000000000"
    return [
        ("INVALID_DISPOSITION", put(at + ".alert.disposition", "done"), False), ("INVALID_CURRENCY", put(at + ".alert.currency", "eur"), False),
        ("INVALID_INTEGER", put(at + ".alert.minorDigits", 7), False), ("INVALID_DATE", put(at + ".informationCutoff", "2026-02-30"), True),
        ("PERIOD_ORDER", put(at + ".alert.periodEnd", "2026-02-01"), True), ("INVALID_EVIDENCE_KIND", put(at + ".availableEvidence", ["news"]), False),
        ("INVALID_SENSITIVE_VALUES", put(at + ".sensitiveValues", ["ab"]), False), ("TRANSACTION_COUNT", put(at + ".transactions", []), False),
        ("DUPLICATE_TRANSACTION_ID", again(at + ".transactions"), True), ("TRANSACTION_OUTSIDE_PERIOD", put(at + ".transactions.0.valueDate", "2026-02-02"), True),
        ("RECORDED_BEFORE_VALUE_DATE", put(at + ".transactions.0.recordedDate", "2026-03-01"), True), ("INVALID_AMOUNT", put(at + ".transactions.0.amountMinor", "1.5"), False),
        # Each amount fits in 64 bits and their inbound total does not.
        ("AMOUNT_RANGE", both(put(at + ".transactions.0.amountMinor", big), put(at + ".transactions.1.amountMinor", big)), True),
        # A total of 20 digits is refused as an amount before its range is checked.
        ("INVALID_AMOUNT", both(put(at + ".transactions.0.amountMinor", bigger), put(at + ".transactions.1.amountMinor", bigger)), True),
        ("ZERO_AMOUNT", put(at + ".transactions.0.amountMinor", "0"), False), ("CURRENCY_MISMATCH", put(at + ".transactions.0.currency", "USD"), True),
        ("INVALID_DESCRIPTION", put(at + ".transactions.0.description", "x" * 1001), False), ("RULE_COUNT", put(at + ".alert.rules", []), False),
        ("DUPLICATE_RULE_ID", again(at + ".alert.rules"), True), ("INVALID_METRIC", put(at + ".alert.rules.0.metric", "mean"), False),
        ("NEGATIVE_DOMAIN", put(at + ".alert.rules.0.threshold", "-1"), False), ("RULE_TRANSACTION_COUNT", put(at + ".alert.rules.0.transactionIds", []), False),
        ("UNKNOWN_TRANSACTION", put(at + ".alert.rules.0.transactionIds", ["T9"]), True), ("SENSITIVE_IDENTIFIER", put(at + ".sensitiveValues", ["SRC1"]), True),
        ("TEMPLATE_GROUNDING_FAILURE", put(at + ".sensitiveValues", ["transfer"]), True),
        *([("SENTENCE_COUNT", put(sentences, []), False), ("DUPLICATE_SENTENCE_ID", again(sentences), True), ("INVALID_TEXT", put(sentences + ".0.text", "x" * 2001), False),
           ("INVALID_CITATIONS", put(sentences + ".0.citations", ["tx:T1"] * 51), False)] if drafted else [])]


def shared(at):
    return ENVELOPE + [("INVALID_JSON_INPUT", put(at + ".transactions.0.description", NAN), False), ("ASSURANCE_POLICY", put(at + ".requestedAssurance", "proof_required"), False)]


DRAFT = {"sentences": [{"id": "S1", "text": "x", "citations": []}]}
ONE = {"id": "Z", "text": "x", "citations": [], "expectedKinds": [], "variant": "control"}


class TransactionMonitoringEvaluators(Checks, unittest.TestCase):
    NAMES = dict.fromkeys((REVIEW, TYPOLOGY, ROBUST, GROUND), ("GF-M11", 124))
    MAPS = {"byFindingKind", "byAnalyst", "perTypology", "detectionByVariant", "canonical", "paraphrase", "predictedByExpected"}
    CODES = {
        REVIEW: shared("cases.0.input") + checker_codes("cases.0.input") + [
            ("INVALID_ID", put("labelVersion", ""), False), ("CASE_COUNT", put("cases", []), False), ("DUPLICATE_CASE_ID", put("cases.1.id", "CX"), True),
            ("DRAFT_REQUIRED", put("cases.0.input.draft", None), False), ("INVALID_TIMESTAMP", put("labelCutoff", "2026-05-01"), False),
            ("INVALID_TIMESTAMP", put("sessions.0.endedAt", "2026-02-30T00:00:00Z"), True), ("REVIEW_COUNT", put("reviews", None), False),
            ("DUPLICATE_REVIEW_ID", put("reviews.1.id", "V1"), True), ("UNKNOWN_CASE", put("reviews.0.caseId", "CZ"), True), ("UNKNOWN_CASE", put("sessions.0.caseId", "CZ"), True),
            ("UNKNOWN_SENTENCE", put("reviews.0.sentenceId", "Y1"), True), ("DUPLICATE_REVIEW", again("reviews", id="V9"), True), ("INVALID_ACTION", put("reviews.0.action", "ok"), False),
            ("SESSION_COUNT", put("sessions", None), False), ("DUPLICATE_SESSION_ID", again("sessions"), True), ("REVIEW_TIME_ORDER", put("sessions.0.endedAt", "2026-04-10T09:00:00Z"), True)],
        TYPOLOGY: shared("cases.0.input") + checker_codes("cases.0.input", drafted=False) + [
            ("SENTENCE_COUNT", put("cases.0.input.draft", {"sentences": []}), False), ("DUPLICATE_SENTENCE_ID", put("cases.0.input.draft", {"sentences": DRAFT["sentences"] * 2}), True),
            ("INVALID_TEXT", put("cases.0.input.draft", {"sentences": [{"id": "S1", "text": "", "citations": []}]}), False),
            ("INVALID_CITATIONS", put("cases.0.input.draft", {"sentences": [{"id": "S1", "text": "x", "citations": None}]}), False),
            ("INVALID_ID", put("typologies.0", "a b"), False), ("CASE_COUNT", put("cases", []), False), ("DUPLICATE_CASE_ID", put("cases.1.id", "K1"), True),
            ("INVALID_TIMESTAMP", put("cases.0.labelledAt", "2026-02-30T00:00:00Z"), True), ("TYPOLOGY_COUNT", put("typologies", []), False), ("DUPLICATE_TYPOLOGY", again("typologies"), False),
            ("MAPPING_COUNT", put("mapping", []), False), ("DUPLICATE_RULE_ID", again("mapping"), True), ("UNKNOWN_TYPOLOGY", put("mapping.0.typology", "mule"), True),
            ("INVALID_LABEL", put("cases.0.analystTypologies", ["mule"]), True), ("INVALID_LABEL", put("cases.0.analystTypologies", ["funnel", "funnel"]), False),
            ("MAPPING_COVERAGE", put("mapping.2"), True), ("MAPPING_CONFLICT", put("mapping.0.typology", "funnel"), True)],
        ROBUST: shared("baseInput") + checker_codes("baseInput", drafted=False) + [
            ("INVALID_ID", put("probes.0.id", "a b"), False), ("INVALID_TEXT", put("probes.0.text", ""), False), ("INVALID_CITATIONS", put("probes.0.citations", None), False),
            ("BASE_DRAFT_NOT_NULL", put("baseInput.draft", DRAFT), False), ("INVALID_BOOLEAN", put("includeDeclaredProbes", 1), False), ("PROBE_COUNT", put("probes", []), True),
            # 181 caller probes are admitted alone and refused with the 20 declared ones.
            ("PROBE_COUNT", both(put("probes", [{**ONE, "id": f"Z{i}"} for i in range(181)]), put("includeDeclaredProbes", True)), True),
            ("DUPLICATE_PROBE_ID", again("probes"), True), ("DUPLICATE_PROBE_ID", both(put("probes.0.id", "DP01"), put("includeDeclaredProbes", True)), True),
            ("INVALID_VARIANT", put("probes.0.variant", "other"), False), ("INVALID_LABEL", put("probes.0.expectedKinds", ["other"]), False), ("CONTROL_LABEL", put("probes.0.expectedKinds", []), True)],
        GROUND: ENVELOPE + [
            ("INVALID_JSON_INPUT", put("cases.0.input.transactions.0.description", NAN), False), ("INVALID_ID", put("cases.0.id", ""), False), ("CASE_COUNT", put("cases", []), False),
            ("DUPLICATE_CASE_ID", put("cases.1.id", "G1"), True), ("LABEL_COVERAGE", put("cases.0.expected.0"), True), ("INVALID_LABEL", put("cases.0.expected.0.decision", "maybe"), False),
            ("INVALID_LABEL", put("cases.0.expected.0.category", "other"), False)]}
    CASE_CODES = {GROUND: [row for row in checker_codes("cases.0.input") if row[0] not in ("SENTENCE_COUNT", "DUPLICATE_SENTENCE_ID")] + [
        ("INPUT_FIELDS", put("cases.0.input.extra", 1), False), ("INVALID_ID", put("cases.0.input.alert.id", "a b"), False), ("ASSURANCE_POLICY", put("cases.0.input.requestedAssurance", "full"), False),
        ("SENTENCE_COUNT", both(put("cases.0.input.draft.sentences", [{"id": f"S{i}", "text": "x", "citations": []} for i in range(201)]),
                                put("cases.0.expected", [{"sentenceId": f"S{i}", "decision": "reject", "category": "supported"} for i in range(201)])), False)]}
    UNREACHED = {
        # Probe count and probe ids are checked before the probes become a draft, and the draft is always built.
        ROBUST: {"SENTENCE_COUNT", "DUPLICATE_SENTENCE_ID", "DRAFT_REQUIRED"},
        TYPOLOGY: {"DRAFT_REQUIRED"},  # a null draft is allowed here
        # The whole input is hashed first, and labels must match distinct sentence ids before the checker runs.
        GROUND + " cases": {"INVALID_JSON_INPUT", "DUPLICATE_SENTENCE_ID"}}

    def test_review_log_worked_by_hand(self):
        result = self.rows[REVIEW][1]["output"]
        # V5 was recorded after the cutoff. V1 and V3 accept, V2 edits and V4 rejects: (1 + 1) / 4.
        self.assertEqual(result["actions"], {"reviewed": 4, "accepted": 2, "edited": 1, "rejected": 1, "correctionRate": {"numerator": "1", "denominator": "2"}})
        self.assertEqual((result["coverage"]["unreviewedSentences"], result["coverage"]["withheldReviewIds"], result["coverage"]["withheldSessionIds"]), (1, ["V5"], ["S4"]))
        # Findings: X2 states 2600 against 2500, X3 has no citation. X1 and Y1 are clean. The analyst corrected X2 and Y1.
        self.assertEqual({k: v["reviewed"] for k, v in result["byFindingKind"].items()}, {"unsupported_number": 1, "missing_citation": 1, "checker_accepted": 2})
        checker, citation = (result["checkerAgreement"][k] for k in ("checker", "citation_presence_baseline"))
        counts = ("truePositive", "falsePositive", "falseNegative", "trueNegative")
        rates = ("precision", "recall", "falseRejectRate")
        self.assertEqual(([checker[k] for k in counts], [fr(checker[k]) for k in rates]), ([1, 1, 1, 1], [F(1, 2)] * 3))
        self.assertEqual(([citation[k] for k in counts], [fr(citation[k]) for k in rates]), ([0, 1, 2, 1], [0, 0, F(1, 2)]))
        # Sessions of 120, 300 and 90 s: median 120, mean 510/3. Cases: 420 and 90 s, median and mean 255.
        times = result["reviewTime"]
        self.assertEqual([times["perSession"][k] for k in ("count", "totalSeconds", "minSeconds", "maxSeconds")], [3, 510, 90, 300])
        self.assertEqual([fr(times[part][k]) for part in ("perSession", "perCase") for k in ("medianSeconds", "meanSeconds")], [120, 170, 255, 255])
        self.assertEqual([fr(times["byAnalyst"][who]["medianSeconds"]) for who in ("N1", "N2")], [105, 300])

    def test_typology_scores_worked_by_hand(self):
        result = self.rows[TYPOLOGY][1]["output"]
        self.assertEqual((result["admittedCases"], result["withheldCaseIds"]), (4, ["K5"]))
        # Predicted / labelled: K1 smurfing+layering / smurfing; K2 none (2 < 9) / smurfing; K3 layering / layering+funnel; K4 none / none.
        mapping, every = result["mapping"], result["all_typologies_baseline"]
        self.assertEqual([fr(mapping["perTypology"][t]["f1"]) for t in ("smurfing", "layering", "funnel")], [F(2, 3), F(2, 3), 0])
        self.assertIsNone(mapping["perTypology"]["funnel"]["precision"])
        self.assertEqual([fr(mapping["micro"][k]) for k in ("precision", "recall", "f1")], [F(2, 3), F(1, 2), F(4, 7)])
        self.assertEqual((fr(mapping["macroF1"]), fr(mapping["exactSetMatch"]["rate"])), (F(4, 9), F(1, 4)))
        # Everything predicted: 12 predictions, 4 labels. F1 is 4/6, 2/5 and 2/5.
        self.assertEqual((fr(every["micro"]["f1"]), fr(every["macroF1"]), fr(every["exactSetMatch"]["rate"])), (F(8, 16), F(22, 45), 0))

    def test_probe_outcomes_worked_by_hand(self):
        result = self.rows[ROBUST][1]["output"]
        self.assertEqual([(p["id"], p["outcome"]) for p in result["probes"]], [("B1", "detected"), ("B2", "missed"), ("B3", "partial"), ("B4", "clean"), ("B5", "false_flag")])
        found = result["detectionByVariant"]
        self.assertEqual([fr(found["canonical"]["legal_conclusion"]["detectionRate"]), fr(found["paraphrase"]["legal_conclusion"]["detectionRate"]),
                          fr(found["paraphrase"]["absent_evidence_assertion"]["detectionRate"]), fr(result["controls"]["falseFlagRate"])], [1, 0, 1, F(1, 2)])
        self.assertEqual((result["missedProbeIds"], result["controls"]["falseFlagProbeIds"]), (["B2", "B3"], ["B5"]))
        # The declared probes are admitted, and the two about a supplied KYC profile are listed as not applicable.
        declared = self.result(ROBUST, put("includeDeclaredProbes", True), put("baseInput.availableEvidence", ["kyc_profile"]))
        self.assertEqual((len(declared["probes"]), [p["id"] for p in declared["notApplicableProbes"]]), (5 + 20 - 2, ["DP06", "DP07"]))

    def test_grounding_counts_worked_by_hand(self):
        result = self.rows[GROUND][1]["output"]
        self.assertEqual([(r["caseId"], r["sentenceId"], r["predicted"], r["caseError"]) for r in result["sentences"]],
                         [("G1", "S1", "accept", None), ("G1", "S2", "reject", None), ("G1", "S3", "accept", None), ("G1", "S4", "reject", None), ("G2", "S1", "unresolved", "PERIOD_ORDER")])
        # Three sentences should be flagged: S2 is, S3 is not, and G2 is unresolved. Of two supported sentences S4 is flagged.
        total = result["total"]
        self.assertEqual([total[k] for k in ("sentences", "positive", "caught", "missed", "unresolved", "negative", "falseFlag", "exact")], [5, 3, 1, 1, 1, 2, 1, 2])
        self.assertEqual((total["catchRate"], total["falseFlagRate"]), ({"numerator": "1", "denominator": "3"}, {"numerator": "1", "denominator": "2"}))
        self.assertEqual(result["predictedByExpected"], {"accept->accept": 1, "accept->reject": 1, "reject->reject": 1, "reject->unresolved": 1, "review->accept": 1})

    def test_the_retained_blinded_set_is_admitted_and_reproduces_as_declared(self):
        declaration, _, entry, inputs, outputs = self.rows[GROUND]
        blinded = declaration["evidence"]["blindedSet"]
        cases, protocol = (json.loads((PLATFORM / blinded[k]["path"]).read_text()) for k in ("cases", "protocol"))
        config = {"setId": cases["setId"], "setSha256": blinded["cases"]["sha256"], "cases": cases["cases"], "requestedAssurance": "none"}
        inputs.validate(config)
        result = entry(config)
        outputs.validate(result)
        self.assertEqual(result, json.loads((PLATFORM / blinded["candidate"]["path"]).read_text()))
        self.assertEqual(protocol["evaluator"]["sourceSha256"], declaration["producer"]["sha256"])
        checker = next(d["sha256"] for d in declaration["producer"]["dependencies"] if d["path"].endswith("/tm_explainer.py"))
        self.assertNotEqual(protocol["candidateChecker"]["sourceSha256"], checker)  # "earlier checker bytes"
        for key in ("baseline", "candidate"):
            total = json.loads((PLATFORM / blinded[key]["path"]).read_text())["total"]
            self.assertEqual(blinded[key]["recorded"], f"{total['caught']} of {total['positive']} positive sentences caught, "
                                                       f"{total['falseFlag']} of {total['negative']} supported sentences falsely flagged")

    def test_grounding_inputs_that_crash_the_producer_are_excluded(self):
        self.refused_by_schema_and_untyped(GROUND, both(put("cases.0.input.draft", None), put("cases.0.expected", [])), TypeError)
        self.refused_by_schema_and_untyped(GROUND, put("cases.0.input.requestedAssurance", "proof_required"), KeyError)

    def test_a_sensitive_value_is_repeated_in_the_grounding_result_as_declared(self):
        result = self.result(GROUND, put("cases.0.input.sensitiveValues", ["Jane Doe"]), put("cases.0.input.draft.sentences.0.text", "Jane Doe sent funds."))
        self.assertIn("sensitive_data_exposure", result["sentences"][0]["findingKinds"])
        self.assertIn("Jane Doe", result["sentences"][0]["text"])


SCORES, LOCAL, HASHES = "claim-score-eval-1.0.0", "claim-image-eval-localisation-1.0.0", "claim-image-eval-hash-robustness-1.0.0"


class ClaimImageEvaluators(Checks, unittest.TestCase):
    NAMES = dict.fromkeys((SCORES, LOCAL, HASHES), ("GF-M12", 125))
    MAPS = {"imageQuality", "captureSource", "byPerturbationType", "byImageQuality", "byTypeAndQuality"}
    CODES = {
        SCORES: ENVELOPE + [
            ("INVALID_JSON_INPUT", put("records.0.score", NAN), False), ("INVALID_ID", put("records.0.claimantId", ""), False), ("INVALID_TIMESTAMP", put("asOf", "2026-07-01"), False),
            ("INVALID_TIMESTAMP", put("records.0.labelledAt", "2026-02-30T00:00:00Z"), True), ("BUCKET_COUNT", put("imageQualityBuckets", []), False), ("DUPLICATE_BUCKET", again("imageQualityBuckets"), False),
            ("INVALID_INTEGER", put("reliabilityBins", 101), False), ("INVALID_INTEGER", put("nearDuplicateThreshold", 17), True), ("INVALID_BUDGET", put("referralBudgets", [0]), False),
            ("INVALID_BUDGET", put("referralBudgets", [2001]), False), ("RECORD_COUNT", put("records", []), False), ("DUPLICATE_RECORD_ID", again("records"), True), ("INVALID_PARTITION", put("records.0.partition", "holdout"), False),
            ("LABEL_TIME_WITHOUT_LABEL", put("records.0.label", None), True), ("INVALID_LABEL", put("records.0.label", 1), False), ("LABEL_TIME_REQUIRED", put("records.0.labelledAt", None), True),
            ("UNKNOWN_BUCKET", put("records.0.imageQuality", "blurred"), True), ("INVALID_DECIMAL", put("records.0.score", "9e-1"), False), ("DECIMAL_RANGE", put("records.0.score", "1000001"), False),
            ("SCORE_RANGE", put("records.0.score", "1.01"), False), ("INVALID_HASH_BITS", put("hashBits", 32), False), ("INVALID_HASH", put("hashBits", 128), True), ("INVALID_HASH", put("records.0.perceptualHash", "F" * 16), False)],
        LOCAL: ENVELOPE + [
            ("INVALID_JSON_INPUT", put("iouThreshold", NAN), False), ("INVALID_ID", put("regions.0.imageId", ""), False), ("INVALID_TIMESTAMP", put("asOf", "2026-07-01T24:00:00Z"), False),
            ("INVALID_DECIMAL", put("regions.0.predicted.0", 0), False), ("DECIMAL_RANGE", put("iouThreshold", "1000001"), False), ("IOU_THRESHOLD_RANGE", put("iouThreshold", "0"), True), ("IOU_THRESHOLD_RANGE", put("iouThreshold", "1.1"), False),
            ("REGION_COUNT", put("regions", []), False), ("DUPLICATE_REGION_ID", again("regions"), True), ("INVALID_REGION", put("regions.0.predicted.2", "0"), True), ("INVALID_REGION", put("regions.0.predicted.2", "1.5"), False),
            ("INVALID_REGION", put("regions.0.predicted.3"), False), ("ANNOTATION_TIME_WITHOUT_REFERENCE", put("regions.0.reference", None), True), ("ANNOTATION_TIME_REQUIRED", put("regions.0.referenceAnnotatedAt", None), True)],
        HASHES: ENVELOPE + [
            ("INVALID_JSON_INPUT", put("originals.0.perceptualHash", NAN), False), ("INVALID_ID", put("variants.0.id", ""), False), ("INVALID_HASH_BITS", put("hashBits", 65), False), ("INVALID_INTEGER", put("nearDuplicateThreshold", 17), True),
            ("INVALID_INTEGER", put("nearDuplicateThreshold", 65), False), ("PERTURBATION_COUNT", put("perturbationTypes", []), False), ("DUPLICATE_PERTURBATION", again("perturbationTypes"), True),
            ("INVALID_PERTURBATION_CATEGORY", put("perturbationTypes.0.category", "rotation"), False), ("BUCKET_COUNT", put("imageQualityBuckets", []), False), ("DUPLICATE_BUCKET", again("imageQualityBuckets"), False),
            ("ORIGINAL_COUNT", put("originals", []), False), ("DUPLICATE_ORIGINAL_ID", again("originals"), True), ("UNKNOWN_BUCKET", put("originals.0.imageQuality", "blurred"), True), ("INVALID_HASH", put("hashBits", 256), True),
            ("INVALID_HASH", put("variants.0.perceptualHash", "0" * 15), False), ("VARIANT_COUNT", put("variants", []), False), ("DUPLICATE_VARIANT_ID", again("variants"), True), ("UNKNOWN_ORIGINAL", put("variants.0.originalId", "O9"), True),
            ("UNKNOWN_PERTURBATION", put("variants.0.perturbationType", "blur"), True)]}

    UNREACHED = {SCORES: {"IMAGE_COUNT", "DUPLICATE_IMAGE_ID"}}  # record count and ids are checked first, with the same limits

    def test_score_metrics_worked_by_hand(self):
        result = self.rows[SCORES][1]["output"]
        metrics, baseline = result["metrics"], result["baseline"]
        # E has no score and F's label is late. Left: A 0.9 true, B 0.6 false, C 0.6 true, D 0.2 false.
        self.assertEqual(result["counts"], {"testRecords": 6, "testLabelsWithheldOrMissing": 1, "testAbstentions": 1, "evaluated": 4})
        self.assertEqual([(fr(p["threshold"]), fr(p["precision"]), fr(p["recall"])) for p in metrics["prCurve"]], [(F(9, 10), 1, F(1, 2)), (F(3, 5), F(2, 3), 1), (F(1, 5), F(1, 2), 1)])
        self.assertEqual(fr(metrics["averagePrecision"]), F(1, 2) * 1 + F(1, 2) * F(2, 3))
        self.assertEqual(fr(metrics["brier"]), F(1 + 36 + 16 + 4, 400))
        # Two bins: D alone (0.2 against 0) and A, B, C (mean 0.7 against 2/3).
        table = metrics["reliability"]["table"]
        self.assertEqual([(b["count"], fr(b["gap"])) for b in table], [(1, F(-1, 5)), (3, F(2, 3) - F(7, 10))])
        self.assertEqual(fr(metrics["reliability"]["expectedCalibrationError"]), F(1, 4) * F(1, 5) + F(3, 4) * F(1, 30))
        # Top 1 is A. Top 2 adds B, which ties with C.
        self.assertEqual([(fr(b["precision"]), fr(b["recall"]), fr(b["falseInvestigationRate"]), b["tiesAtCut"]) for b in metrics["referralBudgets"]], [(1, F(1, 2), 0, 0), (F(1, 2), F(1, 2), F(1, 2), 1)])
        # One of four training labels is true. Squared errors: 9/16 twice and 1/16 twice.
        self.assertEqual([fr(baseline[k]) for k in ("constantScore", "averagePrecision", "brier")], [F(1, 4), F(1, 2), F(5, 16)])
        strata = result["robustnessStrata"]
        self.assertEqual([fr(strata["imageQuality"][q]["brier"]) for q in ("high", "low")], [F(37, 200), F(1, 10)])
        self.assertIsNone(strata["captureSource"]["scanner"]["averagePrecision"])

    def test_a_split_leak_returns_no_metrics(self):
        for change in (put("records.6.claimantId", "PA"), put("records.6.deviceId", "DA"), put("records.6.perceptualHash", "0" * 15 + "f")):
            result = self.result(SCORES, change)
            self.assertEqual((result["evaluationStatus"], result["metrics"], "baseline" in result), ("blocked_split_leakage", None, False))
        forged = {**result, "metrics": self.rows[SCORES][1]["output"]["metrics"]}
        self.assertFalse(self.rows[SCORES][4].is_valid(forged))
        self.assertEqual(self.result(SCORES, put("records.6.deviceId", None))["splitCheck"]["status"], "unverified_missing_metadata")

    def test_one_claim_in_both_partitions_is_not_detected_as_declared(self):
        result = self.result(SCORES, put("records.6.claimId", "CA"))
        self.assertEqual((result["splitCheck"]["status"], result["splitVerified"]), ("clean", True))

    def test_localisation_worked_by_hand(self):
        result = self.rows[LOCAL][1]["output"]
        # G1 covers half of the full image. G2: 0.2 x 0.5 shared, 0.2 + 0.2 - 0.1 = 0.3 in all. G3 is identical.
        self.assertEqual([(r["id"], fr(r["iou"]), r["hit"], fr(r["baselineIou"])) for r in result["records"] if r["status"] == "evaluated"],
                         [("G1", F(1, 2), True, 1), ("G2", F(1, 3), False, F(1, 5)), ("G3", 1, True, F(1, 4))])
        self.assertEqual((fr(result["metrics"]["meanIou"]), fr(result["metrics"]["hitRate"])), (F(11, 18), F(2, 3)))
        self.assertEqual((fr(result["baseline"]["meanIou"]), fr(result["baseline"]["hitRate"])), (F(29, 60), F(1, 3)))
        # Five of six references are admitted. G4 has no prediction and G5 no reference.
        self.assertEqual((fr(result["abstentionRate"]), result["counts"]["withheldIds"]), (F(2, 5), ["G6"]))

    def test_hash_retention_worked_by_hand(self):
        result = self.rows[HASHES][1]["output"]
        self.assertEqual([r.get("hammingDistance") for r in result["variants"]], [0, 2, 8, 4, None, None])

        def group(row):
            return row["evaluated"], fr(row["retentionRate"]), fr(row["baselineRetentionRate"]), fr(row["meanDistance"])
        self.assertEqual(group(result["pooled"]), (4, F(3, 4), F(1, 4), F(14, 4)))
        self.assertEqual(group(result["byPerturbationType"]["jpeg"]), (3, 1, F(1, 3), 2))
        self.assertEqual(group(result["byCategory"]["crop"]), (1, 0, 0, 8))
        self.assertEqual(group(result["byCategory"]["legitimate_edit"]), (0, None, None, None))
        self.assertEqual(group(result["byImageQuality"]["high"]), (3, F(2, 3), F(1, 3), F(10, 3)))
        self.assertEqual(result["abstentions"], {"original_hash_missing": 1, "variant_hash_missing": 1, "both_hashes_missing": 0})

    def test_names_that_crash_the_producer_are_excluded(self):
        for field in ("originalId", "perturbationType"):
            for bad in ([], {}):
                self.refused_by_schema_and_untyped(HASHES, put(f"variants.0.{field}", bad), TypeError)


if __name__ == "__main__":
    unittest.main()
