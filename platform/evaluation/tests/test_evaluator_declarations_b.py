"""Eleven evaluator declarations held to their producers (#127, #128, #151).

Every record is synthetic. Expected values are worked out by hand in the comments, not read from the producer.
"""
import ast
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
from importlib import import_module
import inspect
import json
from pathlib import Path
import random
import re
import subprocess
import sys
from types import FunctionType, ModuleType
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
SCHEDULE, ARRIVALS = "payment-calendar-schedule-1.0.0", "payment-calendar-arrivals-1.0.0"
AVAILABILITY, SETTLEMENT = "payment-route-eval-availability-1.0.0", "payment-route-eval-settlement-1.0.0"
CONTROL, PATHS = "kyb-review-metrics-control-1.0.0", "kyb-review-metrics-paths-1.0.0"
REVIEWERS = "kyb-review-metrics-reviewers-1.0.0"
FRESHNESS, FRESH_CASES = "kyb-source-freshness-assessment-1.0.0", "kyb-source-freshness-cases-1.0.0"
FORECAST, RECONCILIATION = "fund-cash-scenarios-forecast-error-1.0.0", "fund-cash-stress-reconciliation-1.0.0"
# Declaration name -> (entry, experiment, issue). The name differs from the version where entries share one version.
ENTRIES = {
    SCHEDULE: ("payment_calendar.schedule_payments", "GF-M14", 127),
    ARRIVALS: ("payment_calendar.evaluate_arrivals", "GF-M14", 127),
    AVAILABILITY: ("payment_route_eval.evaluate_route_availability", "GF-M14", 127),
    SETTLEMENT: ("payment_route_eval.evaluate_settlement_calibration", "GF-M14", 127),
    CONTROL: ("kyb_review_metrics.analyse_control_links", "GF-M15", 128),
    PATHS: ("kyb_review_metrics.evaluate_path_completeness", "GF-M15", 128),
    REVIEWERS: ("kyb_review_metrics.evaluate_reviewer_disagreement", "GF-M15", 128),
    FRESHNESS: ("kyb_source_freshness.assess_source_freshness", "GF-M15", 128),
    FRESH_CASES: ("kyb_source_freshness.evaluate_freshness_cases", "GF-M15", 128),
    FORECAST: ("fund_cash_scenarios.fund_cash_forecast_error", "GF-M39", 151),
    RECONCILIATION: ("fund_cash_stress.fund_cash_reconciliation", "GF-M39", 151),
}
FUZZ_ROUNDS = 300


def q(numerator, denominator=1):
    value = Fraction(numerator, denominator)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def pins(value):
    """Every {path, sha256} object anywhere in a value."""
    if isinstance(value, dict):
        if {"path", "sha256"} <= set(value):
            yield value
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from pins(item)


def places(value, at=()):
    yield at, value
    children = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    for key, child in children:
        yield from places(child, (*at, key))


def get(value, at):
    for key in at:
        value = value[key]
    return value


def put(value, at, new):
    value = deepcopy(value)
    get(value, at[:-1])[at[-1]] = new
    return value


def raisable(module, entry):
    """Codes that `entry` can raise, read from the source: (raised in its module, raised in the modules it calls)."""
    own, inner, seen, todo = set(), set(), set(), [getattr(module, entry)]
    while todo:
        function = todo.pop()
        if function in seen:
            continue
        seen.add(function)
        scope = function.__globals__
        for node in ast.walk(ast.parse(inspect.getsource(function))):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("NumericalError", "_err"):
                if isinstance(node.args[0], ast.Constant):
                    (own if function.__module__ == module.__name__ else inner).add(node.args[0].value)
            target = None
            if isinstance(node, ast.Name):
                target = scope.get(node.id)
            elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and isinstance(scope.get(node.value.id), ModuleType):
                target = getattr(scope[node.value.id], node.attr, None)
            if isinstance(target, FunctionType) and target.__module__.startswith("gefi_quant."):
                todo.append(target)
    return own, inner


# Replacement values by the shape of the value they replace. They include boundary and out-of-range values.
SHAPES = (
    (re.compile(r"\d{4}-\d\d-\d\dT.*Z"), ("1001-01-01T00:00:00Z", "9998-12-31T23:59:59Z", "2026-03-04T09:00:00Z", "2026-03-06T21:00:00Z",
                                         "2026-03-07T12:00:00Z", "2026-03-31T23:30:00Z", "2026-02-30T00:00:00Z", "2026-03-10T08:00:01Z")),
    (re.compile(r"\d{4}-\d\d-\d\d"), ("1001-01-01", "9998-12-31", "2025-12-01", "2026-01-01", "2026-02-15", "2026-03-01", "2026-03-09",
                                     "2026-04-01", "2026-07-01", "2026-02-30")),
    (re.compile(r"\d\d:\d\d"), ("00:00", "09:00", "10:00", "16:00", "23:59")),
    (re.compile(r"0\.\d+"), ("0", "0.000000000001", "0.2", "0.5", "0.999999999999", "1")),
    (re.compile(r"-?\d+"), ("0", "1", "0.3", "7", "50", "100", "600", "9223372036854775807", "9999999999999999999")),
)
INTEGERS = (0, 1, 2, 3, 7, 30, 119, 840, -720, 36600, 500000, 604800)


def mutate(value, rng):
    """One random change: a new scalar, a value copied from the same field elsewhere, or a removed, repeated or swapped row."""
    spots = [(at, old) for at, old in places(value) if at]
    at, old = rng.choice(spots)
    if isinstance(old, list) and old:
        rows, i = deepcopy(old), rng.randrange(len(old))
        action = rng.randrange(3)
        if action == 0:
            rows.pop(i)
        elif action == 1:
            rows.insert(i, deepcopy(rng.choice(rows)))
        else:
            rng.shuffle(rows)
        return put(value, at, rows)
    same_field = [other for where, other in spots if where[-1] == at[-1] or (isinstance(at[-1], int) and where[:-2] == at[:-2])]
    if rng.random() < 0.4 or isinstance(old, (dict, list)) or old is None:
        return put(value, at, deepcopy(rng.choice(same_field)))
    if isinstance(old, bool):
        return put(value, at, not old)
    if isinstance(old, int):
        return put(value, at, rng.choice((*INTEGERS, old + 1, old - 1)))
    for shape, choices in SHAPES:
        if shape.fullmatch(old):
            return put(value, at, rng.choice(choices))
    texts = sorted({other for _, other in spots if isinstance(other, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", other)})
    return put(value, at, rng.choice([*texts, "unknown"]))


class EvaluatorDeclarations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = {}
        for name, (entry, *_) in ENTRIES.items():
            declaration = json.loads((QUANT / f"declarations/{name}.json").read_text())
            example = json.loads((QUANT / f"declarations/{name}-example.json").read_text())
            module = import_module("gefi_quant." + entry.split(".")[0])
            for key in ("inputSchema", "outputSchema"):
                Draft202012Validator.check_schema(declaration[key])
            inputs, outputs = (Draft202012Validator(declaration[key], format_checker=FormatChecker()) for key in ("inputSchema", "outputSchema"))
            cls.rows[name] = (declaration, example, getattr(module, entry.split(".")[1]), inputs, outputs)

    def example(self, name):
        return deepcopy(self.rows[name][1]["input"])

    def run_entry(self, name, value):
        """Run schema-valid input and check the output against outputSchema."""
        _, _, entry, inputs, outputs = self.rows[name]
        inputs.validate(value)
        result = entry(deepcopy(value))
        outputs.validate(result)
        return result

    def refused(self, name, value, code, schema_valid=True):
        declaration, _, entry, inputs, _ = self.rows[name]
        self.assertEqual(inputs.is_valid(value), schema_valid, (name, code))
        with self.assertRaises(NumericalError) as raised:
            entry(deepcopy(value))
        self.assertEqual(raised.exception.code, code)
        self.assertIn(code, declaration["errors"]["modelCodes"] + declaration["errors"]["innerProducerCodes"])

    # ---- identity, pins and declared text

    def test_identity_pins_and_import_closure(self):
        paths = sorted({d["producer"]["path"].removeprefix("services/quant-engine/") for d, *_ in self.rows.values()})
        report = json.loads(subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), *paths],
                                           check=True, capture_output=True, text=True).stdout)
        for name, (declaration, _, entry, *_) in self.rows.items():
            with self.subTest(name):
                producer, module = declaration["producer"], import_module(entry.__module__)
                self.assertEqual((producer["entry"], declaration["experimentId"], declaration["issue"]),
                                 ("gefi_quant." + ENTRIES[name][0], *ENTRIES[name][1:]))
                self.assertEqual((producer["version"], producer["modelVersionId"]), (module.VERSION, module.VERSION.replace(".", "_")))
                self.assertEqual(producer["path"], "services/quant-engine/" + producer["module"].replace(".", "/") + ".py")
                self.assertEqual([d["path"] for d in producer["dependencies"]],
                                 ["services/quant-engine/" + p for p in report[producer["path"].removeprefix("services/quant-engine/")]])
                for pin in pins([producer, declaration["evidence"]]):
                    self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"], pin["path"])
                for path in declaration["evidence"]["tests"]:
                    self.assertTrue((PLATFORM / path).is_file(), path)

    def test_owner_evidence_and_study_claims_match_the_records(self):
        for name, (declaration, *_) in self.rows.items():
            evidence = declaration["evidence"]
            self.assertTrue(declaration["owner"].startswith("unassigned: "), name)
            self.assertEqual((declaration["dataRequirement"], evidence["experimentStatus"]), ("none", "not_run"), name)
            self.assertEqual(not evidence["retainedStudies"], "noRetainedStudy" in evidence, name)
            for study in evidence["retainedStudies"]:
                record = json.loads((PLATFORM / study["result"]["path"]).read_text())
                receipt = json.loads((PLATFORM / study["receipt"]["path"]).read_text()) if "receipt" in study else record
                if "recordedStatus" in study:
                    self.assertEqual(study["recordedStatus"], receipt["status"], name)
                if "recordedStates" in study:
                    self.assertEqual(study["recordedStates"], receipt["contract"]["states"], name)
                if "receipt" in study:
                    producer = declaration["producer"]
                    self.assertEqual(receipt["sourceFilesSha256"]["platform/" + producer["path"]], producer["sha256"], name)
            if "unitTestReceipt" in evidence:
                receipt = json.loads((PLATFORM / evidence["unitTestReceipt"]["path"]).read_text())
                producer, tests = declaration["producer"], Path(evidence["tests"][0]).name
                self.assertEqual(receipt["sourceFilesSha256"]["platform/" + producer["path"]], producer["sha256"], name)
                (suite,) = [s for s in receipt["suites"] if s["pattern"] == tests]
                counts = suite["counts"]
                self.assertIn(f"{counts['passed']} of {counts['collected']} passing unit tests in {tests}", evidence["noRetainedStudy"])
        record = json.loads((PLATFORM / self.rows[FORECAST][0]["evidence"]["retainedStudies"][0]["result"]["path"]).read_text())
        self.assertIn("forecast-error", record["unavailableMetrics"])
        claimed = self.rows[RECONCILIATION][0]["evidence"]["retainedStudies"][0]["recordedCriterion"]
        (metric,) = [m for m in record["metrics"] if m["id"] == "stress-reconciliation-violations"]
        self.assertEqual((claimed["outcome"], claimed["violations"], claimed["checks"]),
                         (record["criterionOutcomes"][claimed["id"]], metric["value"], metric["denominator"]))

    def test_every_code_an_entry_can_raise_is_declared(self):
        for name, (declaration, _, entry, *_) in self.rows.items():
            own, inner = raisable(import_module(entry.__module__), entry.__name__)
            errors = declaration["errors"]
            self.assertEqual(errors["modelCodes"], sorted(own), name)
            self.assertEqual(errors["innerProducerCodes"], sorted(inner - own), name)
            self.assertLessEqual(set(declaration["errorNotes"]), own | inner, name)

    # ---- replay and hand arithmetic

    def test_examples_replay_conform_and_leave_the_input_unchanged(self):
        for name, (_, example, entry, inputs, outputs) in self.rows.items():
            with self.subTest(name):
                self.assertEqual(set(example), {"input", "output"})
                value = self.example(name)
                self.assertEqual(self.run_entry(name, value), example["output"])
                outputs.validate(example["output"])
                entry(value)
                self.assertEqual(value, example["input"])
                blocked = self.run_entry(name, {**value, "requestedAssurance": "proof_required"})
                self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_schedule_by_hand(self):
        # Sender UTC-5, cut-off 16:00, opening 09:00. Receiver UTC+1, credit 10:00 = 09:00Z, holiday Tuesday 10 March.
        out = self.rows[SCHEDULE][1]["output"]
        rows = {r["paymentId"]: r for r in out["payments"]}
        shown = {p: (r["rolloverReasons"], r["skippedNonBusinessDates"], r["executionTime"], r["valueDate"], r["creditTimePassedDates"],
                     r["predictedArrival"]) for p, r in rows.items() if r["status"] == "scheduled"}
        self.assertEqual(shown, {
            # Wednesday 10:00 local: same day; one joint business day later is Thursday.
            "P1": ([], [], "2026-03-04T15:00:00Z", "2026-03-05", [], "2026-03-05T09:00:00Z"),
            # Friday 16:30 local: rolls over the weekend to Monday 09:00 = 14:00Z; Tuesday is a receiver holiday, so Wednesday.
            "P2": (["after_cutoff"], ["2026-03-07", "2026-03-08"], "2026-03-09T14:00:00Z", "2026-03-11", [], "2026-03-11T09:00:00Z"),
            # Lag 0: the credit time 09:00Z is before execution at 15:00Z, so the next joint day.
            "P4": ([], [], "2026-03-04T15:00:00Z", "2026-03-05", ["2026-03-04"], "2026-03-05T09:00:00Z"),
            # Saturday request: Sunday is skipped. Monday 09:00Z is before the 14:00Z execution; Tuesday is a holiday; so Wednesday.
            "P5": (["non_business_day"], ["2026-03-08"], "2026-03-09T14:00:00Z", "2026-03-11", ["2026-03-09"], "2026-03-11T09:00:00Z")})
        # 31 March 17:00 local rolls to 1 April, which the calendar does not cover.
        self.assertEqual(rows["P3"]["coverageGap"], {"calendarId": "SEND", "date": "2026-04-01"})
        # Q1 expires one hour after execution. Q2 expires at midnight, before Monday.
        self.assertEqual((rows["P1"]["quote"]["status"], rows["P1"]["quote"]["secondsRemainingAtExecution"]), ("valid_at_execution", 3600))
        self.assertEqual((rows["P2"]["quote"]["status"], rows["P2"]["quote"]["rolloverCausesExpiry"]), ("expires_before_execution", True))
        # Without rollover P2 starts on Friday and the next joint day is Monday.
        self.assertEqual(rows["P2"]["noRolloverBaseline"]["predictedArrival"], "2026-03-09T09:00:00Z")
        self.assertEqual(out["counts"], {"payments": 5, "scheduled": 4, "coverageExceeded": 1, "rolled": 2, "requoteRequired": 1, "rolloverCausesExpiry": 1})

    def test_arrivals_by_hand(self):
        out = self.rows[ARRIVALS][1]["output"]
        # P1 arrives at 09:10 against 09:00: +600. P2 arrives at 08:30 against 09:00: -1800. P4 is exact: 0.
        # Baseline: P2 was predicted on 9 March 09:00, so 47.5 hours late = 171000. P1 and P4 did not roll.
        self.assertEqual({r["paymentId"]: (r["latenessSeconds"], r["baselineLatenessSeconds"]) for r in out["payments"]},
                         {"P1": (600, 600), "P2": (-1800, 171000), "P3": (None, None), "P4": (0, 0), "P5": (None, None)})

        def shown(group):
            keys = ("onTimeRate", "medianSeconds", "meanSeconds", "meanAbsoluteSeconds")
            return [tuple(group[side][k] for k in keys) for side in ("model", "baseline")] + [tuple(group["modelMinusBaseline"].values())]
        # LAG1 model [-1800, 600], tolerance 300: 1 of 2 on time, mean -1200/2, absolute 2400/2. Baseline [600, 171000].
        self.assertEqual(shown(out["byCorridor"]["LAG1"]), [(q(1, 2), q(-600), q(-600), q(1200)), (q(0), q(85800), q(85800), q(85800)), (q(1, 2), q(-84600))])
        # Pooled model [-1800, 0, 600]: 2 of 3, mean -1200/3, absolute 2400/3. Baseline [0, 600, 171000]: 1 of 3, 171600/3.
        self.assertEqual(shown(out["pooled"]), [(q(2, 3), q(0), q(-400), q(800)), (q(1, 3), q(600), q(57200), q(57200)), (q(1, 3), q(-56400))])
        lag1, lag0 = out["byCorridor"]["LAG1"], out["byCorridor"]["LAG0"]
        self.assertEqual([(g["payments"], g["unobserved"], g["notPredicted"], g["rolledObserved"]) for g in (lag1, lag0)], [(3, 0, 1, 1), (2, 1, 0, 0)])

    def test_availability_by_hand(self):
        out = self.rows[AVAILABILITY][1]["output"]
        rows = {r["caseId"]: r for r in out["cases"]}
        self.assertEqual({k: (r["chosenRouteWithoutOutages"], r["chosenRouteUnderOutages"], r["statusUnderOutages"]) for k, r in rows.items()}, {
            # Two hops cost 20 + 30 = 50, the direct hop 100. H2 runs 09:10 to 09:30, inside its provider's outage from 09:00 to 10:00.
            "A": ("H1>H2", "D", "available"),
            # The outage on E ends at 09:00, when the hop starts. The end is not part of the outage.
            "B": ("E", "E", "available"),
            # F arrives at 09:30, when the outage starts. The start is part of the outage.
            "C": ("F", None, "unavailable"),
            # maxPaths 1 stops the search after G1, which an outage removes. G2 was never tried.
            "T": ("G1", None, "undetermined_search_truncated")})
        self.assertEqual([h["hopId"] for h in rows["A"]["routesRemovedByOutages"][0]["affectedHops"]], ["H2"])
        shares = {k: (g["underOutages"]["availabilityShare"], g["noOutageBaseline"]["availabilityShare"], g["modelMinusBaselineShare"], g["casesLosingAllRoutes"],
                      g["casesRerouted"], g["routesRemovedByOutages"]) for k, g in (*out["byCorridor"].items(), ("pooled", out["pooled"]))}
        # K1: A and B keep a route. K2: C and T lose theirs. Pooled: 2 of 4 against 4 of 4.
        self.assertEqual(shares, {"K1": (q(1), q(1), q(0), 0, 1, 1), "K2": (q(0), q(1), q(-1), 2, 0, 2), "pooled": (q(1, 2), q(1), q(-1, 2), 2, 1, 3)})

    def test_settlement_by_hand(self):
        out = self.rows[SETTLEMENT][1]["output"]
        self.assertEqual({r["paymentId"]: (r["status"], r["position"]) for r in out["payments"]}, {
            "P1": ("scored", "inside"), "P2": ("scored", "late"), "P3": ("scored", "early"),
            "P4": ("withheld_declared_after_request", None), "P5": ("scored", "inside"), "P6": ("unobserved", None)})
        c1, pooled = out["byCorridor"]["C1"], out["pooled"]
        # C1 scores P1, P2 (11:20 against 11:00: 1200 s late) and P3 (09:50 against 10:00: 600 s early).
        # Coverage 1/3; 1/3 - 9/10 = -17/30. One-sided baseline 2/3. Widths 3600 + 3600 + 1800 over 3.
        self.assertEqual((c1["coverageRate"], c1["coverageMinusNominal"], c1["baseline"]["coverageRate"], c1["modelMinusBaselineCoverage"]), (q(1, 3), q(-17, 30), q(2, 3), q(-1, 3)))
        self.assertEqual((c1["latenessBeyondIntervalSeconds"], c1["meanLatenessAllScoredSeconds"], c1["earlinessBeforeIntervalSeconds"], c1["meanIntervalWidthSeconds"]), ([1200], q(400), [600], q(3000)))
        # Pooled adds P5, settled exactly at the latest instant: 2 of 4; 1/2 - 9/10; baseline 3 of 4; widths 12600 / 4.
        self.assertEqual((pooled["coverageRate"], pooled["coverageMinusNominal"], pooled["baseline"]["coverageRate"], pooled["modelMinusBaselineCoverage"]), (q(1, 2), q(-2, 5), q(3, 4), q(-1, 4)))
        self.assertEqual((pooled["meanLatenessAllScoredSeconds"], pooled["meanIntervalWidthSeconds"], pooled["withheld"], pooled["unobserved"]), (q(300), q(3150), 1, 1))

    def test_control_links_by_hand(self):
        out = self.rows[CONTROL][1]["output"]
        # H has 0.6 of S's votes and P appoints 3 of 5 seats at H; both are above 1/2. Q's 0.4 is not. X holds an agreement.
        # B's share of H is declared as 0.3 and as 0.2, so it is undetermined. The link dated 20 February is after the cutoff.
        self.assertEqual({(k["controller"], k["controlled"]): k["status"] for k in out["controlLinks"]},
                         {("H", "S"): "controls", ("P", "H"): "controls", ("Q", "S"): "not_controlling", ("X", "S"): "controls", ("B", "H"): "undetermined"})
        self.assertEqual({k["entityId"]: [p["entities"] for p in k["controlPaths"]] for k in out["controllers"]}, {"H": [["H", "S"]], "P": [["P", "H", "S"]], "X": [["X", "S"]]})
        self.assertEqual((out["ultimateControllers"], out["controlCoverage"], out["withheld"]["linkCount"]), (["P", "X"], "undetermined_links_present", 1))
        # Ownership: P has 1/2 of H, H has 4/5 of S, so P has 2/5. Q has 1/5. Unresolved: 1 - 2/5 - 1/5 = 2/5.
        self.assertEqual({k["entityId"]: (k["relation"], k["effectiveOwnership"]) for k in out["controlVsOwnership"]}, {
            "H": ("ownership_and_control", q(4, 5)), "P": ("ownership_and_control", q(2, 5)), "Q": ("ownership_without_control", q(1, 5)), "X": ("control_without_economic_ownership", None)})
        self.assertEqual(out["economicOwnership"]["unresolvedExposureShare"], q(2, 5))

    def test_path_completeness_by_hand(self):
        out = self.rows[PATHS][1]["output"]
        # The graph returns H-S, P-H-S and Q-S. The labels give H-S, P-H-S (twice, one path) and B-S. The label for Q-S is too late.
        # Completeness 2/3 and precision 2/3. Hops labelled: HS, PH, BS; two of three found.
        model, baseline = out["model"], out["baseline"]
        self.assertEqual((model["pathCompleteness"], model["pathPrecision"], model["hopRecall"]), (q(2, 3), q(2, 3), q(2, 3)))
        # Direct holdings are H-S and Q-S: one of three labels, one of two paths.
        self.assertEqual((baseline["pathCompleteness"], baseline["pathPrecision"]), (q(1, 3), q(1, 2)))
        self.assertEqual(out["modelMinusBaseline"], {"pathCompleteness": q(1, 3), "pathPrecision": q(1, 6)})
        self.assertEqual((out["unlabelledModelPaths"], [(m["entities"], m["reason"]) for m in out["missingPaths"]]), ([["Q", "S"]], [(["B", "S"], "hop_not_in_declared_edges")]))

    def test_reviewer_agreement_by_hand(self):
        out = self.rows[REVIEWERS][1]["output"]
        # A: match, match, no, no. B: match, no, no, no. C: no on item 1 only; the second C review is too late.
        # A-B: 3 of 4 agree. Chance = 1/2 * 1/4 + 1/2 * 3/4 = 1/2. Kappa = (3/4 - 1/2) / (1 - 1/2) = 1/2.
        # A-C and B-C: one shared item, no agreement, chance 1 * 0 + 0 * 1 = 0, kappa 0.
        self.assertEqual({(p["reviewerA"], p["reviewerB"]): (p["observedAgreement"], p["chanceAgreement"], p["kappa"]) for p in out["pairs"]},
                         {("A", "B"): (q(3, 4), q(1, 2), q(1, 2)), ("A", "C"): (q(0), q(0), q(0)), ("B", "C"): (q(0), q(0), q(0))})
        # Pooled: 3 agreements over 4 + 1 + 1 shared labels. Items 1 and 2 of 4 have two different labels.
        self.assertEqual((out["pooledPairwiseAgreement"], out["disagreementRate"], [c["itemId"] for c in out["disagreementCases"]]), (q(1, 2), q(1, 2), ["i1", "i2"]))

    def test_freshness_by_hand(self):
        out = self.rows[FRESHNESS][1]["output"]
        # Ages at 1 March: from 1 February 28, from 30 January 2 + 28 = 30, from 1 November 30 + 31 + 31 + 28 = 120. The limit is 90.
        self.assertEqual({r["recordId"]: (r["ageDays"], r["status"]) for r in out["records"]},
                         {"S": (28, "fresh"), "P1": (30, "fresh"), "P2": (120, "stale"), "Z": (None, "withheld_after_cutoff")})
        # P1 has 0.6 and P2 0.4. Without P2, 2/5 is unresolved. With P2, nothing is.
        self.assertEqual(out["unresolvedExposure"], {"freshOnly": q(2, 5), "baselineIgnoringFreshness": q(0), "freshMinusBaseline": q(2, 5)})
        self.assertEqual((out["coverageStatus"], out["baseline"]["coverageStatus"], out["beneficialOwnerOutcome"], out["staleGuardApplied"]),
                         ("incomplete_unattributed", "complete", "identified_coverage_incomplete", True))
        registry = {r["registry"]: r for r in out["byRegistry"]}
        self.assertEqual((registry["REG"]["freshShare"], registry["REG"]["oldestAgeDays"], registry["REG"]["newestAgeDays"], registry[None]["freshShare"]), (q(2, 3), 120, 28, None))

    def test_freshness_cases_by_hand(self):
        out = self.rows[FRESH_CASES][1]["output"]
        self.assertEqual({r["caseId"]: (r["label"], r["predictedClean"], r["baselineClean"]) for r in out["cases"]},
                         {"c1": (False, False, True), "c2": (True, True, True), "c3": (True, False, True)})
        # The model is wrong on c3 and the baseline on c1, so each has 2 of 3. Only the baseline calls the one not-clean case clean.
        self.assertEqual([(out[k]["agreementRate"], out[k]["falseCleanRateOnLabelledNotClean"]) for k in ("model", "baseline")], [(q(2, 3), q(0)), (q(2, 3), q(1))])
        # All four cases count here, including withheld c4: fresh 2 + 2 + 2 + 2, stale 1 + 0 + 1 + 0.
        self.assertEqual(out["withheldLabelCaseIds"], ["c4"])
        self.assertEqual({r["registry"]: (r["fresh"], r["stale"], r["freshShare"]) for r in out["freshnessByRegistryPooled"]}, {None: (0, 0, None), "REG": (8, 2, q(4, 5))})

    def test_forecast_error_by_hand(self):
        out = self.rows[FORECAST][1]["output"]
        # Planned calls 100 and 50, realised 90 and 60. Planned distributions 0 and 30, realised 0 and 20.
        self.assertEqual([(p["calledErrorMinor"], p["cumulativeCalledErrorMinor"], p["distributedErrorMinor"], p["cumulativeDistributedErrorMinor"]) for p in out["periods"]],
                         [("-10", "-10", "0", "0"), ("10", "0", "-10", "-10")])
        # Mean absolute error (10 + 10) / 2 and (0 + 10) / 2.
        self.assertEqual((out["meanAbsoluteError"], out["cumulativeError"]), ({"calledMinor": q(10), "distributedMinor": q(5)}, {"calledMinor": "0", "distributedMinor": "-10"}))
        self.assertEqual(out["unmatchedForecastPeriods"], [{"period": "2026-07-01", "reason": "not_observable_before_cutoff"}])
        self.assertEqual([p["period"] for p in out["unmatchedRealisedPeriods"]], ["2025-12-01"])

    def test_reconciliation_by_hand(self):
        value, out = self.example(RECONCILIATION), self.rows[RECONCILIATION][1]["output"]
        first, second, _ = value["plan"]["periods"]
        # Call 100 splits 60/40; lp-b pays half, so 60 + 20 = 80 comes in and 50 is invested: cash 30. The plan says 35.
        self.assertEqual([(r["ordinaryCallMinor"], r["actualContributionMinor"]) for r in first["lps"]], [("60", "60"), ("40", "20")])
        self.assertEqual((first["actualContributionsMinor"], first["closingCashMinor"], second["openingCashMinor"]), ("80", "35", "30"))
        # Call 50 splits 30/20; lp-b pays 10. It has been called 60 and has paid 30, so 30 is unpaid. The plan says 27.
        self.assertEqual([(r["ordinaryCallMinor"], r["actualContributionMinor"], r["unpaidCallsMinor"]) for r in second["lps"]], [("30", "30", "0"), ("20", "10", "27")])
        failed = {c["check"]: c["absoluteResidualMinor"] for c in out["reconciliation"]["checks"] if c["status"] == "failed"}
        self.assertEqual((out["reconciliationStatus"], failed), ("failed", {"cash_roll_forward": "5", "called_paid_unpaid_reconciliation": "3"}))
        first["closingCashMinor"], second["lps"][1]["unpaidCallsMinor"] = "30", "30"
        self.assertEqual(self.run_entry(RECONCILIATION, value)["reconciliationStatus"], "passed")

    # ---- schemas

    def test_closed_schemas_reject_unknown_and_missing_fields(self):
        for name, (_, example, _, inputs, outputs) in self.rows.items():
            for side, checker in (("input", inputs), ("output", outputs)):
                value = example[side]
                for at, node in places(value):
                    if not isinstance(node, dict):
                        continue
                    if at and at[-1] == "byCorridor":  # keyed by corridor id
                        self.assertFalse(checker.is_valid(put(value, (*at, "added"), {})), (name, at))
                        continue
                    self.assertFalse(checker.is_valid(put(value, (*at, "unknownField"), "x")), (name, side, at))
                    if at and at[-1] == "currencies":  # keyed by currency code
                        continue
                    for key in node:
                        short = deepcopy(value)
                        get(short, at).pop(key)
                        self.assertFalse(checker.is_valid(short), (name, side, at, key))

    def test_every_object_is_closed_and_every_input_array_is_bounded(self):
        # Row limits by field name, read from the producers' checks.
        limits = {"calendars": 50, "weekendDays": 6, "holidays": 2000, "corridors": 100, "payments": 1000, "observations": 1000, "outages": 500, "cases": 200, "hops": 500,
                  "intervals": 1000, "legalFormTokens": 100, "records": 300, "ownershipEdges": 1000, "controlLinks": 1000, "expertPaths": 1000, "recordPath": 50, "categories": 20,
                  "reviews": 5000, "freshnessPolicy": 100, "lps": 100, "periods": 120}
        for name, (declaration, *_) in self.rows.items():
            for side in ("inputSchema", "outputSchema"):
                for at, node in places(declaration[side]):
                    if not isinstance(node, dict) or "const" in at:
                        continue
                    if node.get("type") == "object" and "properties" in node:
                        self.assertIs(node.get("additionalProperties"), False, (name, side, at))
                        self.assertEqual(set(node["required"]), set(node["properties"]), (name, side, at))
                    if side == "inputSchema" and node.get("type") == "array":
                        limit = 240 if (name, at[-1]) == (FORECAST, "observations") else limits[at[-1]]
                        self.assertEqual(node.get("maxItems"), limit, (name, at))

    def test_input_limits_match_the_producer(self):
        # Each value is one step outside a declared limit. The schema rejects it and the producer refuses it.
        cases = (
            (SCHEDULE, ("calendars", 0, "utcOffsetMinutes"), 841, "INVALID_INTEGER"), (SCHEDULE, ("calendars", 0, "weekendDays"), [1, 2, 3, 4, 5, 6, 7], "WEEKEND_POLICY"),
            (SCHEDULE, ("corridors", 0, "settlementBusinessDays"), 31, "INVALID_INTEGER"), (SCHEDULE, ("corridors", 0, "cutoffLocalTime"), "24:00", "INVALID_TIME"),
            (SCHEDULE, ("payments",), [], "PAYMENT_COUNT"), (ARRIVALS, ("onTimeToleranceSeconds",), 604801, "INVALID_INTEGER"), (ARRIVALS, ("baseline",), "other", "BASELINE_POLICY"),
            (ARRIVALS, ("schedule", "requestedAssurance"), "proof_required", "ASSURANCE_POLICY"), (AVAILABILITY, ("cases",), [], "CASE_COUNT"),
            (AVAILABILITY, ("cases", 0, "router", "search", "maxHops"), 7, "INVALID_INTEGER"), (AVAILABILITY, ("cases", 0, "router", "hops", 0, "percentageFee"), "1", "FEE_RANGE"),
            (AVAILABILITY, ("cases", 0, "router", "hops", 0, "settlementMinutes"), 43201, "INVALID_INTEGER"), (AVAILABILITY, ("outages", 0, "targetKind"), "node", "OUTAGE_TARGET_KIND"),
            (SETTLEMENT, ("nominalCoverage",), "0", "NOMINAL_COVERAGE_RANGE"), (SETTLEMENT, ("intervals",), [], "INTERVAL_COUNT"),
            (CONTROL, ("controlPolicy", "votingThreshold"), "0", "THRESHOLD_RANGE"), (CONTROL, ("controlLinks", 0, "votingShare"), "1.1", "SHARE_RANGE"),
            (CONTROL, ("controlLinks", 0, "votingShare"), None, "LINK_VALUE_FIELDS"), (CONTROL, ("controlLinks", 1, "seatsTotal"), 101, "INVALID_INTEGER"),
            (CONTROL, ("controlPolicy", "comparison"), "=", "INVALID_COMPARISON"), (PATHS, ("expertPaths", 0, "recordPath"), ["S"], "EXPERT_PATH_LENGTH"),
            (PATHS, ("expertPaths",), [], "EXPERT_PATH_COUNT"), (REVIEWERS, ("categories",), ["match"], "CATEGORY_COUNT"), (REVIEWERS, ("categories",), ["match", "match"], "DUPLICATE_CATEGORY"),
            (REVIEWERS, ("reviews",), [], "REVIEW_COUNT"), (FRESHNESS, ("freshnessPolicy", 0, "maxAgeDays"), 36601, "INVALID_INTEGER"), (FRESHNESS, ("freshnessPolicy",), [], "FRESHNESS_POLICY_COUNT"),
            (FRESH_CASES, ("cases",), [], "CASE_COUNT"), (FRESH_CASES, ("cases", 0, "label", "cleanCoverage"), 1, "INVALID_FLAG"),
            (FRESH_CASES, ("cases", 0, "analysis", "requestedAssurance"), "proof_required", "ASSURANCE_POLICY"), (FORECAST, ("forecast", "kind"), "other", "FORECAST_SOURCE"),
            (FORECAST, ("observations", 0, "calledMinor"), "-1", "NEGATIVE_DOMAIN"), (FORECAST, ("forecast", "value", "minorDigits"), 7, "INVALID_INTEGER"),
            (RECONCILIATION, ("config", "lps", 0, "callFulfillmentPpm"), 1000001, "INVALID_INTEGER"), (RECONCILIATION, ("plan", "modelVersion"), "fund-cash-1.0.1", "PLAN_STRUCTURE"))
        for name, at, bad, code in cases:
            with self.subTest(name, at=at):
                self.refused(name, put(self.example(name), at, bad), code, schema_valid=False)
        for name, at, limit in ((SCHEDULE, ("calendars",), 50), (SCHEDULE, ("corridors",), 100), (SCHEDULE, ("payments",), 1000), (ARRIVALS, ("observations",), 1000), (AVAILABILITY, ("cases",), 200),
                                (AVAILABILITY, ("outages",), 500), (AVAILABILITY, ("cases", 0, "router", "hops"), 500), (SETTLEMENT, ("intervals",), 1000), (SETTLEMENT, ("observations",), 1000),
                                (CONTROL, ("records",), 300), (CONTROL, ("ownershipEdges",), 1000), (CONTROL, ("controlLinks",), 1000), (PATHS, ("expertPaths",), 1000),
                                (REVIEWERS, ("reviews",), 5000), (FRESHNESS, ("freshnessPolicy",), 100), (FRESH_CASES, ("cases",), 200), (FORECAST, ("observations",), 240),
                                (RECONCILIATION, ("config", "lps"), 100), (RECONCILIATION, ("config", "periods"), 120)):
            value = self.example(name)
            long = put(value, at, [deepcopy(get(value, at)[0])] * (limit + 1))
            with self.subTest(name, at=at, limit=limit):
                errors = list(self.rows[name][3].iter_errors(long))
                self.assertTrue(any(e.validator == "maxItems" and tuple(e.absolute_path) == at for e in errors))
                with self.assertRaises(NumericalError):
                    self.rows[name][2](long)

    def test_cross_field_refusals_use_declared_codes(self):
        def changed(name, *changes):
            value = self.example(name)
            for at, new in changes:
                value = put(value, at, new)
            return value
        for name, code, *changes in (
                (SCHEDULE, "OPENING_AFTER_CUTOFF", (("corridors", 0, "openingLocalTime"), "17:00")), (SCHEDULE, "UNKNOWN_CALENDAR", (("corridors", 0, "sendCalendarId"), "NONE")),
                (SCHEDULE, "HOLIDAY_OUTSIDE_COVERAGE", (("calendars", 1, "holidays"), ["2026-04-01"])), (ARRIVALS, "DUPLICATE_OBSERVATION", (("observations", 1, "paymentId"), "P1")),
                (AVAILABILITY, "OUTAGE_UNKNOWN_TARGET", (("outages", 1, "target"), "none")), (AVAILABILITY, "OUTAGE_WINDOW", (("outages", 1, "endsAt"), "2026-03-04T08:00:00Z")),
                (AVAILABILITY, "REFERENCE_RATE_POLICY", (("cases", 0, "router", "payment", "referenceRate"), "1.1")), (SETTLEMENT, "SETTLEMENT_BEFORE_REQUEST", (("observations", 0, "settledAt"), "2026-03-04T08:59:59Z")),
                (SETTLEMENT, "INTERVAL_ORDER", (("intervals", 0, "latestSettlement"), "2026-03-04T09:59:59Z")), (CONTROL, "PERSON_CONTROLLED", (("controlLinks", 0, "controlled"), "P")),
                (CONTROL, "INVALID_INTEGER", (("controlLinks", 1, "seatsAppointed"), 6)), (PATHS, "EXPERT_PATH_SUBJECT", (("expertPaths", 0, "recordPath"), ["P", "H"])),
                (REVIEWERS, "UNKNOWN_CATEGORY", (("reviews", 0, "label"), "other")), (REVIEWERS, "DUPLICATE_REVIEW", (("reviews", 1, "itemId"), "i1")),
                (FRESHNESS, "AS_OF_BEFORE_CUTOFF", (("asOfDate",), "2026-02-14")), (FRESHNESS, "MISSING_FRESHNESS_POLICY", (("freshnessPolicy", 0, "registry"), "OTHER")),
                (FRESH_CASES, "DUPLICATE_CASE_ID", (("cases", 1, "caseId"), "c1")), (FORECAST, "LOOK_AHEAD", (("observationCutoffExclusive",), "2026-06-30")),
                (FORECAST, "CURRENCY_MISMATCH", (("currency",), "EUR")), (RECONCILIATION, "PLAN_STRUCTURE", (("plan", "periods", 0, "startDate"), "2026-01-02")),
                (RECONCILIATION, "PERIOD_BOUNDARY", (("config", "periods", 1, "startDate"), "2026-04-02"))):
            with self.subTest(name, code=code):
                self.refused(name, changed(name, *changes), code)

    def test_forged_outputs_fail_the_schema(self):
        for name, at, bad in ((SCHEDULE, ("payments", 0, "status"), "settled"), (SCHEDULE, ("paymentInitiation",), "initiated"), (ARRIVALS, ("thresholds",), "passed"),
                              (AVAILABILITY, ("cases", 2, "statusUnderOutages"), "ok"), (SETTLEMENT, ("payments", 5, "position"), "inside"), (CONTROL, ("controlLinks", 0, "status"), "met"),
                              (PATHS, ("missingPaths", 0, "reason"), "ignored"), (REVIEWERS, ("pairs", 0, "kappa"), None), (FRESHNESS, ("records", 3, "ageDays"), 9),
                              (FRESH_CASES, ("cases", 0, "predictedClean"), None), (FORECAST, ("forecastSource",), "audited"), (RECONCILIATION, ("reconciliation", "checks", 0, "absoluteResidualMinor"), "1"),
                              *((name, ("experimentStatus",), "passed") for name in ENTRIES), *((name, ("modelVersion",), "other-1.0.0") for name in ENTRIES)):
            value = self.rows[name][1]["output"]
            get(value, at)  # the place exists
            self.assertFalse(self.rows[name][4].is_valid(put(value, at, bad)), (name, at))

    # ---- behaviour that the declarations state as a limitation

    def limitation(self, name, text):
        self.assertTrue(any(text in item for item in self.rows[name][0]["limitations"]), (name, text))

    def test_out_of_range_years_are_excluded_by_the_schema(self):
        # The producers raise OverflowError at the ends of the calendar and print year 999 with three digits.
        for name, at, day in ((SCHEDULE, ("payments", 0, "requestTime"), "9999-12-31T23:30:00Z"), (SCHEDULE, ("payments", 0, "requestTime"), "0001-01-01T00:00:00Z"),
                              (SCHEDULE, ("calendars", 0, "coverageEnd"), "9999-12-31"), (ARRIVALS, ("observations", 0, "observedArrival"), "0999-01-01T00:00:00Z"),
                              (AVAILABILITY, ("cases", 0, "router", "payment", "requestTime"), "9999-12-31T23:55:00Z"), (SETTLEMENT, ("observations", 0, "settledAt"), "9999-12-31T23:55:00Z")):
            self.assertFalse(self.rows[name][3].is_valid(put(self.example(name), at, day)), (name, day))
            self.limitation(name, "years 1001 to 9998")
        value = self.example(AVAILABILITY)
        value["cases"], value["outages"] = value["cases"][1:2], []
        value["cases"][0]["router"]["payment"]["requestTime"] = "9999-12-31T09:00:00Z"
        value["cases"][0]["router"]["hops"][0]["settlementMinutes"] = 43200
        with self.assertRaises(OverflowError):
            self.rows[AVAILABILITY][2](value)
        # The widest admitted dates and offsets work.
        value = self.example(SCHEDULE)
        for offset, start, end, request in ((840, "1001-01-01", "1001-12-31", "1001-01-01T00:00:00Z"), (-720, "9998-01-01", "9998-12-31", "9998-12-31T23:59:59Z")):
            value["calendars"] = [{**c, "utcOffsetMinutes": offset, "coverageStart": start, "coverageEnd": end, "holidays": []} for c in value["calendars"]]
            value["payments"] = [{"paymentId": "P1", "corridorId": "LAG1", "requestTime": request, "quote": None}]
            self.run_entry(SCHEDULE, value)

    def test_an_arrival_before_the_request_counts_as_on_time(self):
        value = self.example(ARRIVALS)
        value["observations"] = [{"paymentId": "P1", "observedArrival": "2026-03-01T00:00:00Z"}]
        self.assertEqual(self.run_entry(ARRIVALS, value)["pooled"]["model"]["onTimeRate"], q(1))
        self.limitation(ARRIVALS, "before the payment request is accepted")

    def test_removing_a_stale_record_can_make_coverage_complete(self):
        # R (stale, id 1) merges with A first and blocks B (id 2). Without R, A and B merge and P's full ownership of B reaches S.
        def record(i, name, registry=None, number=None, date="2026-02-01", kind="organisation"):
            return {"id": i, "type": kind, "name": name, "jurisdiction": "SYN", "registry": registry, "registryId": number, "sourceId": "source-1", "observedDate": date}
        value = self.example(FRESHNESS)
        value["records"] = [record("S", "Subject"), record("A", "Holding"), record("AR", "Holding", "REG", "1", "2025-01-01"), record("B", "Holding", "REG", "2"), record("P", "Person", kind="person")]
        edge = value["ownershipEdges"][0]
        value["ownershipEdges"] = [{**edge, "id": "e1", "owner": "A", "owned": "S", "share": "1"}, {**edge, "id": "e2", "owner": "P", "owned": "B", "share": "1"}]
        out = self.run_entry(FRESHNESS, value)
        self.assertEqual((out["baseline"]["coverageStatus"], out["coverageStatus"], out["staleGuardApplied"]), ("incomplete_unattributed", "complete", False))
        for name in (FRESHNESS, FRESH_CASES):
            self.limitation(name, "Removing a stale record can also raise coverage")

    def test_a_supplied_plan_with_a_repeated_period_is_scored_twice(self):
        plan = deepcopy(self.rows[RECONCILIATION][1]["input"]["plan"])
        plan["periods"][0]["endExclusive"] = "2026-12-31"
        plan["periods"][1].update(startDate="2026-01-01", endExclusive="2026-02-01")
        value = {**self.example(FORECAST), "forecast": {"kind": "plan_output", "value": plan}, "observationCutoffExclusive": "2026-02-01"}
        value["observations"] = value["observations"][:1]
        out = self.run_entry(FORECAST, value)
        # One observation of 90 is scored against 100 and against 50. The first period ends after the cutoff.
        self.assertEqual([(p["endExclusive"], p["calledErrorMinor"]) for p in out["periods"]], [("2026-12-31", "-10"), ("2026-02-01", "40")])
        self.limitation(FORECAST, "one observation is scored once per repeat")

    def test_reconciliation_can_pass_a_changed_plan(self):
        value = self.example(RECONCILIATION)
        value["plan"]["periods"][0]["closingCashMinor"], value["plan"]["periods"][1]["lps"][1]["unpaidCallsMinor"] = "30", "30"
        value["plan"].update(currency="EUR", computationStatus="unfunded_plan", endingUnfundedOriginalCommitmentMinor="7")
        value["plan"]["periods"][0].update(fundingGapMinor="999", endExclusive="2026-03-01")
        self.assertEqual(self.run_entry(RECONCILIATION, value)["reconciliationStatus"], "passed")
        # Both LPs now pay in full. Ten of the last call moves from lp-a to lp-b, and every other row follows.
        value["config"]["lps"][1]["callFulfillmentPpm"] = 1000000
        value["plan"]["periods"] = [
            {**p, "actualContributionsMinor": paid, "openingCashMinor": opening, "closingCashMinor": closing,
             "lps": [{**r, "ordinaryCallMinor": call, "actualContributionMinor": call, "unpaidCallsMinor": "0", "uncalledOriginalCommitmentMinor": left, "unfundedOriginalCommitmentMinor": left}
                     for r, call, left in zip(p["lps"], calls, lefts)]}
            for p, paid, opening, closing, calls, lefts in zip(value["plan"]["periods"], ("100", "50", "0"), ("0", "50", "100"), ("50", "100", "100"),
                                                              (("60", "40"), ("20", "30"), ("0", "0")), (("540", "360"), ("520", "330"), ("520", "330")))]
        self.assertEqual(self.run_entry(RECONCILIATION, value)["reconciliationStatus"], "passed")
        self.limitation(RECONCILIATION, "A plan with a wrong funding gap can pass")
        self.limitation(RECONCILIATION, "not per LP")

    # ---- seeded fuzz

    def test_schema_valid_input_gives_a_valid_output_or_a_declared_code(self):
        bases = [(name, self.example(name)) for name in ENTRIES]
        plan = deepcopy(self.rows[RECONCILIATION][1]["input"]["plan"])
        bases.append((FORECAST, {**self.example(FORECAST), "forecast": {"kind": "plan_output", "value": plan}}))
        for number, (name, base) in enumerate(bases):
            declaration, _, entry, _, outputs = self.rows[name]
            inputs = Draft202012Validator(declaration["inputSchema"])  # without format checks, so 30 February gets through
            codes = set(declaration["errors"]["modelCodes"] + declaration["errors"]["innerProducerCodes"])
            rng, tried, computed, refused = random.Random(20261223 + number), 0, 0, set()
            for _ in range(20 * FUZZ_ROUNDS):
                if tried == FUZZ_ROUNDS:
                    break
                value = base
                for _ in range(rng.randint(1, 3)):
                    value = mutate(value, rng)
                if value == base or not inputs.is_valid(value):
                    continue
                tried += 1
                try:
                    result = entry(deepcopy(value))
                except NumericalError as error:
                    self.assertIn(error.code, codes, name)
                    refused.add(error.code)
                    continue
                except Exception as error:  # noqa: BLE001 - an untyped error is the finding
                    self.fail(f"{name}: {type(error).__name__}: {error} on {json.dumps(value)}")
                computed += 1
                problem = next(outputs.iter_errors(result), None)
                self.assertIsNone(problem, (name, problem and problem.message[:300], json.dumps(value)))
            self.assertEqual(tried, FUZZ_ROUNDS, name)
            self.assertGreater(computed, 60, name)
            self.assertGreaterEqual(len(refused), 3, (name, refused))


if __name__ == "__main__":
    unittest.main()
