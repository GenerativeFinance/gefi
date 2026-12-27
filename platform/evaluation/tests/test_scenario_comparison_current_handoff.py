"""GF-M79 current-authorized-comparison handoff for scenario-comparison 1.0.0 and 1.1.0 receipts (#191).

Model-local and test-only. It pins what a future resolver of "the current authorized scenario comparison" has to
compare before it accepts a retained 1.0.0 or 1.1.0 receipt, and it reads every cited fact back from the comparison
manifest with independent Fraction arithmetic so that a cross-run, cross-comparison or cross-version substitution is
detected. No producer, declaration, protocol, study, reference plan, API or shared adapter is changed; no upstream
stress run, language provider or human comprehension review is evaluated here.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import re
import unittest

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison
from gefi_quant.scenario_comparison_bound import scenario_comparison_bound

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
V10, V11 = "scenario-comparison-1.0.0", "scenario-comparison-1.1.0"
EXAMPLE = json.loads((QUANT / f"declarations/{V11}-example.json").read_text())
FROZEN = json.loads((QUANT / "tests/reference_studies/scenario-comparison-2026-12-04-inputs.json").read_text())
PROFILE = "scenario-comparison-2026-12-04"
DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?")

# Every completed input this handoff is checked against: the committed 1.1.0 example and each frozen GF-M79 case
# that computes. milder-cet1 keeps its retained +0.8pp contradictory residual; it is read back, never rewritten.
SOURCES = [("example", EXAMPLE["input"])] + [
    (case["id"], case["input"]) for case in FROZEN["cases"]
    if case["id"] in ("reference-adverse", "contradictory-attribution", "milder-cet1")]

# The resolver/acceptance identity of a retained comparison receipt. A resolver that names "the current authorized
# comparison" must match all four on the retained receipt and on the candidate it accepts.
RECEIPT_IDENTITY = ("modelVersion", "comparisonManifest.algorithmVersion", "comparisonManifestDigest",
                    "configurationSha256")


def results(config, side, metric):
    return next(r for r in config[side]["results"] if r["metric"] == metric)


def both(change):
    def apply(config):
        change(config["baseline"])
        change(config["scenario"])
    return apply


# (term, change, moves 1.0 digest, moves 1.1 digest, moves configurationSha256). Pinned from the producers' actual
# behaviour on the committed example; the three 1.1-only terms and currency are where the 1.0 digest is not enough.
IDENTITY_TERMS = [
    ("comparisonId", lambda c: c.update(comparisonId="cmp-2026-other"), True, True, True),
    ("baseline.runId", lambda c: c["baseline"].update(runId="run-base-2"), True, True, True),
    ("scenario.runId", lambda c: c["scenario"].update(runId="run-adverse-2"), True, True, True),
    ("baseline.scenarioManifestId", lambda c: c["baseline"].update(scenarioManifestId="manifest-base-2"),
     True, True, True),
    ("scenario.scenarioManifestId", lambda c: c["scenario"].update(scenarioManifestId="manifest-adverse-2"),
     True, True, True),
    ("numericalSemanticsId", both(lambda r: r.update(numericalSemanticsId="stress-semantics-v4")), True, True, True),
    ("period", both(lambda r: r.update(period={"start": "2026-01-01", "end": "2026-06-30"})), True, True, True),
    ("horizonMonths", both(lambda r: r.update(horizonMonths=24)), True, True, True),
    ("baseline result value", lambda c: results(c, "baseline", "cet1_ratio").update(value="14.3"), True, True, True),
    ("scenario result value", lambda c: results(c, "scenario", "cet1_ratio").update(value="11.6"), True, True, True),
    ("result value spelling", lambda c: results(c, "baseline", "net_income").update(value="1200.5"),
     True, True, True),
    ("result unit", lambda c: [results(c, s, "cet1_ratio").update(unit="ratio") for s in ("baseline", "scenario")],
     True, True, True),
    ("attributionMetric", lambda c: c.update(attributionMetric="net_income"), True, True, True),
    ("scenario thresholds", lambda c: c["scenario"]["thresholds"][0].update(limit="13"), False, True, True),
    ("scenario contributors", lambda c: c["scenario"]["contributors"][0].update(contribution="-1.7"),
     False, True, True),
    ("displayPlaces", lambda c: c.update(places=2), False, True, True),
    # Currency is checked for cross-run equality but is in neither manifest: only configurationSha256 binds it.
    ("currency", both(lambda r: r.update(currency="USD")), False, False, True),
]
ONLY_1_1_TERMS = {"scenario thresholds", "scenario contributors", "displayPlaces"}
OUTSIDE_BOTH_DIGESTS = {"currency"}


def identity(result):
    return {"modelVersion": result["modelVersion"],
            "comparisonManifest.algorithmVersion": result["comparisonManifest"]["algorithmVersion"],
            "comparisonManifestDigest": result["comparisonManifestDigest"],
            "configurationSha256": result["configurationSha256"]}


def half_even(value: Fraction, places: int) -> Fraction:
    """Independent half-even rounding of an exact rational to ``places`` decimal places."""
    scale = 10 ** places
    q, r = divmod(value.numerator * scale, value.denominator)  # floor division, r >= 0
    twice = 2 * r
    if twice > value.denominator or (twice == value.denominator and q % 2):
        q += 1
    return Fraction(q, scale)


def direction(value: Fraction) -> str:
    return "unchanged" if value == 0 else "increase" if value > 0 else "decrease"


def expected_facts(manifest, currency):
    """Facts a 1.1.0 comparison must cite, recomputed only from its manifest (and the input currency, which the
    manifest omits). Returns {payloadKey: {factId: (value Fraction or None, unit, currency, missingReason,
    required qualifiers, severity)}}."""
    places = manifest["displayPlaces"]
    base = {m: (u, Fraction(v)) for m, (u, v) in manifest["baseline"]["results"].items()}
    scen = {m: (u, Fraction(v)) for m, (u, v) in manifest["scenario"]["results"].items()}
    cur = (lambda unit: currency if unit == "currency_amount" else None)
    baseline, scenario = {}, {}
    for m in sorted(base):
        unit, b = base[m]
        s = scen[m][1]
        d = s - b
        reversal = (b > 0 and s < 0) or (b < 0 and s > 0)
        baseline[f"{m}-level"] = (b, unit, cur(unit), None, {"baseline_level", "source_precision_preserved"}, "normal")
        scenario[f"{m}-level"] = (s, unit, cur(unit), None, {"scenario_level", "source_precision_preserved"}, "normal")
        kind, dunit = ("delta_percentage_point", "percentage_point") if unit == "percent" else ("delta_absolute", unit)
        required = {kind, f"direction_{direction(d)}", "source_precision_preserved"} | (
            {"sign_reversal"} if reversal else set())
        scenario[f"{m}-{kind.replace('_', '-')}"] = (d, dunit, cur(unit), None, required,
                                                     "critical" if reversal else "normal")
        if b == 0:
            scenario[f"{m}-delta-percent"] = (None, "percent", cur(unit), "zero_baseline",
                                              {"delta_percent", "relative_change"}, "normal")
        elif reversal or b < 0:
            scenario[f"{m}-delta-percent"] = (None, "percent", cur(unit), "sign_change_or_negative_baseline",
                                              {"delta_percent", "relative_change"}, "normal")
        else:
            rel = d / b * 100
            shown = half_even(rel, places)
            required = {"delta_percent", "relative_change", f"direction_{direction(rel)}"}
            if rel != 0 and shown == 0:
                shown = half_even(rel, 32)
                required.add("precision_extended_to_preserve_direction")
            scenario[f"{m}-delta-percent"] = (shown, "percent", cur(unit), None, required, "normal")
    for t in manifest["scenarioThresholds"]:
        limit, b, s = Fraction(t["limit"]), base[t["metric"]][1], scen[t["metric"]][1]
        ok = (lambda v: v <= limit) if t["comparison"] == "max" else (lambda v: v >= limit)
        state = {(True, True): "within_both", (True, False): "breached_in_scenario",
                 (False, True): "restored_in_scenario", (False, False): "breached_in_both"}[(ok(b), ok(s))]
        unit = scen[t["metric"]][0]
        scenario[f"threshold-{t['id']}"] = (limit, unit, cur(unit), None,
                                            {"threshold", state, f"limit_{t['comparison']}"},
                                            "normal" if state == "within_both" else "critical")
    if manifest["scenarioContributors"] is not None:
        m = manifest["attributionMetric"]
        unit = scen[m][0]
        cunit = "percentage_point" if unit == "percent" else unit
        total = Fraction(0)
        for x in manifest["scenarioContributors"]:
            total += Fraction(x["contribution"])
            scenario[f"contributor-{x['id']}"] = (Fraction(x["contribution"]), cunit, cur(unit), None,
                                                  {"contributor", "source_precision_preserved"}, "normal")
        residual = (scen[m][1] - base[m][1]) - total
        scenario["attribution-residual"] = (residual, cunit, cur(unit), None,
                                            {f"attribution_of_{m}", "source_precision_preserved"}
                                            | (set() if residual == 0 else {"attribution_contradiction"}),
                                            "normal" if residual == 0 else "critical")
    return {"baselinePayload": baseline, "scenarioPayload": scenario}


def readback(output, currency):
    """Return every reason a claimed 1.1.0 comparison output does not stand on its own manifest. Empty means the
    receipt's facts, run identities, version and digest agree with each other; it is not upstream authorization."""
    problems = []
    manifest = output["comparisonManifest"]
    if output["modelVersion"] != V11 or manifest.get("algorithmVersion") != V11:
        problems.append("version")
    if not {"displayPlaces", "scenarioThresholds", "scenarioContributors"} <= set(manifest):
        return problems + ["manifest_terms"]
    if output["comparisonManifestDigest"] != domain_digest("scenario-comparison", manifest):
        problems.append("digest")
    if (output["comparisonId"], output["baselineRunId"], output["scenarioRunId"]) != (
            manifest["comparisonId"], manifest["baseline"]["runId"], manifest["scenario"]["runId"]):
        problems.append("run_identity")
    if output["baselinePayload"]["period"] != manifest["period"] or \
            output["scenarioPayload"]["period"] != manifest["period"]:
        problems.append("period")
    for key, wanted in expected_facts(manifest, currency).items():
        got = {f["id"]: f for f in output[key]["facts"]}
        if set(got) != set(wanted):
            problems.append(f"{key}:fact_set")
        for fid in sorted(set(got) & set(wanted)):
            value, unit, cur, missing, qualifiers, severity = wanted[fid]
            f = got[fid]
            shown = f["value"]
            if shown is not None and not DECIMAL.fullmatch(shown):
                problems.append(f"{key}:{fid}:text")
            if (None if shown is None else Fraction(shown)) != value or (f["unit"], f["currency"], f["missingReason"],
                                                                        f["severity"]) != (unit, cur, missing, severity):
                problems.append(f"{key}:{fid}:value")
            if not qualifiers <= set(f["qualifiers"]):
                problems.append(f"{key}:{fid}:qualifiers")
    return problems


def readback_currency(config):
    return config["baseline"]["currency"]


class CurrentComparisonIdentity(unittest.TestCase):
    """(a) Which identity terms a resolver must compare for 1.1.0 versus 1.0.0 receipts."""

    def test_each_identity_term_moves_the_pinned_identity_fields(self):
        source = EXAMPLE["input"]
        old10, old11 = scenario_comparison(deepcopy(source)), scenario_comparison_bound(deepcopy(source))
        self.assertEqual(len(IDENTITY_TERMS), len({t[0] for t in IDENTITY_TERMS}))
        for term, change, moves10, moves11, moves_config in IDENTITY_TERMS:
            with self.subTest(term=term):
                data = deepcopy(source)
                change(data)
                new10, new11 = scenario_comparison(deepcopy(data)), scenario_comparison_bound(deepcopy(data))
                self.assertEqual(new10["computationStatus"], "computed")
                self.assertEqual(new11["computationStatus"], "computed")
                self.assertEqual(new10["comparisonManifestDigest"] != old10["comparisonManifestDigest"], moves10)
                self.assertEqual(new11["comparisonManifestDigest"] != old11["comparisonManifestDigest"], moves11)
                self.assertEqual(new11["configurationSha256"] != old11["configurationSha256"], moves_config)
                self.assertEqual(new10["configurationSha256"], new11["configurationSha256"])
                # A changed term is never accepted under the full receipt identity of either version.
                self.assertNotEqual(identity(new10), identity(old10))
                self.assertNotEqual(identity(new11), identity(old11))
                self.assertEqual(readback(new11, readback_currency(data)), [])
        self.assertEqual({t[0] for t in IDENTITY_TERMS if not t[2] and t[3]}, ONLY_1_1_TERMS)
        self.assertEqual({t[0] for t in IDENTITY_TERMS if not t[2] and not t[3]}, OUTSIDE_BOTH_DIGESTS)

    def test_the_digest_alone_does_not_identify_a_1_0_receipt(self):
        source = EXAMPLE["input"]
        old = scenario_comparison(deepcopy(source))
        for term, change, moves10, _, _ in IDENTITY_TERMS:
            if moves10:
                continue
            with self.subTest(term=term):
                data = deepcopy(source)
                change(data)
                new = scenario_comparison(data)
                # Same 1.0 digest, different configuration and different cited facts: a resolver that compares only
                # comparisonManifestDigest would accept a different comparison as current.
                self.assertEqual(new["comparisonManifestDigest"], old["comparisonManifestDigest"])
                self.assertNotEqual(new["configurationSha256"], old["configurationSha256"])
                self.assertNotEqual((new["baselinePayload"], new["scenarioPayload"]),
                                    (old["baselinePayload"], old["scenarioPayload"]))

    def test_version_must_be_compared_because_configuration_hash_is_input_only(self):
        for name, source in SOURCES:
            with self.subTest(source=name):
                r10, r11 = scenario_comparison(deepcopy(source)), scenario_comparison_bound(deepcopy(source))
                self.assertEqual(r10["configurationSha256"], r11["configurationSha256"])
                self.assertNotEqual(r10["comparisonManifestDigest"], r11["comparisonManifestDigest"])
                self.assertEqual((r10["modelVersion"], r10["comparisonManifest"]["algorithmVersion"]), (V10, V10))
                self.assertEqual((r11["modelVersion"], r11["comparisonManifest"]["algorithmVersion"]), (V11, V11))
                self.assertEqual(r11["configurationSha256"],
                                 sha256(json.dumps(source, sort_keys=True, separators=(",", ":"))
                                        .encode()).hexdigest())

    def test_receipt_identity_fields_are_present_on_every_computed_output(self):
        for name, source in SOURCES:
            for producer in (scenario_comparison, scenario_comparison_bound):
                with self.subTest(source=name, producer=producer.__name__):
                    result = producer(deepcopy(source))
                    self.assertEqual(set(identity(result)), set(RECEIPT_IDENTITY))
                    self.assertTrue(all(identity(result).values()))
                    self.assertEqual(result["experimentStatus"], "not_run")
                    self.assertEqual(result["sourceIdentityStatus"], "caller_declared_not_registry_verified")
                    self.assertEqual(result["causalClaims"], "unsupported")


class IndependentReadback(unittest.TestCase):
    """(b) Every payload fact recomputed from the manifest; substitutions across runs, comparisons and versions."""

    def test_every_fact_reads_back_from_its_manifest(self):
        for name, source in SOURCES:
            with self.subTest(source=name):
                result = scenario_comparison_bound(deepcopy(source))
                self.assertEqual(readback(result, readback_currency(source)), [])
                counts = {k: len(result[k]["facts"]) for k in ("baselinePayload", "scenarioPayload")}
                wanted = expected_facts(result["comparisonManifest"], readback_currency(source))
                self.assertEqual(counts, {k: len(v) for k, v in wanted.items()})

    def test_the_committed_example_output_reads_back(self):
        self.assertEqual(readback(EXAMPLE["output"], readback_currency(EXAMPLE["input"])), [])

    def test_retained_milder_cet1_residual_stays_a_critical_contradiction(self):
        source = dict(SOURCES)["milder-cet1"]
        result = scenario_comparison_bound(deepcopy(source))
        residual = {f["id"]: f for f in result["scenarioPayload"]["facts"]}["attribution-residual"]
        self.assertEqual((Fraction(residual["value"]), residual["severity"]), (Fraction(4, 5), "critical"))
        self.assertIn("attribution_contradiction", residual["qualifiers"])
        self.assertEqual(result["attribution"]["status"], "contradictory_totals")

    def other_comparison(self, source):
        data = deepcopy(source)
        data["scenario"]["runId"] = "run-severe"
        data["scenario"]["scenarioManifestId"] = "manifest-severe"
        for r in data["scenario"]["results"]:
            r["value"] = str(Fraction(r["value"]) - 1) if "." not in r["value"] else \
                r["value"][:-1] + str((int(r["value"][-1]) + 1) % 10)
        return scenario_comparison_bound(data)

    def test_a_fact_taken_from_another_comparison_is_detected(self):
        for name, source in SOURCES:
            result, other = scenario_comparison_bound(deepcopy(source)), self.other_comparison(source)
            for fid in [f["id"] for f in other["scenarioPayload"]["facts"]]:
                theirs = next(f for f in other["scenarioPayload"]["facts"] if f["id"] == fid)
                ours = next(f for f in result["scenarioPayload"]["facts"] if f["id"] == fid)
                if theirs == ours:
                    continue  # identical citation (e.g. an unchanged contributor or threshold limit)
                with self.subTest(source=name, fact=fid):
                    forged = deepcopy(result)
                    forged["scenarioPayload"]["facts"] = [theirs if f["id"] == fid else f
                                                          for f in forged["scenarioPayload"]["facts"]]
                    # The manifest and its digest are untouched, so only the fact readback can see the substitution.
                    self.assertEqual(forged["comparisonManifestDigest"],
                                     domain_digest("scenario-comparison", forged["comparisonManifest"]))
                    self.assertIn(f"scenarioPayload:{fid}:value", readback(forged, readback_currency(source)))

    def test_whole_payload_or_run_identity_from_another_run_is_detected(self):
        for name, source in SOURCES:
            with self.subTest(source=name):
                result, other = scenario_comparison_bound(deepcopy(source)), self.other_comparison(source)
                forged = deepcopy(result)
                forged["scenarioPayload"] = deepcopy(other["scenarioPayload"])
                self.assertTrue(readback(forged, readback_currency(source)))
                forged = deepcopy(result)
                forged["scenarioRunId"] = other["scenarioRunId"]
                self.assertIn("run_identity", readback(forged, readback_currency(source)))
                forged = deepcopy(other)
                forged["comparisonManifest"] = deepcopy(result["comparisonManifest"])
                forged["comparisonManifestDigest"] = result["comparisonManifestDigest"]
                self.assertTrue(readback(forged, readback_currency(source)))

    def test_swapped_baseline_and_scenario_payloads_are_detected(self):
        for name, source in SOURCES:
            with self.subTest(source=name):
                forged = scenario_comparison_bound(deepcopy(source))
                forged["baselinePayload"], forged["scenarioPayload"] = forged["scenarioPayload"], forged["baselinePayload"]
                problems = readback(forged, readback_currency(source))
                self.assertIn("baselinePayload:fact_set", problems)
                self.assertIn("scenarioPayload:fact_set", problems)
                forged = scenario_comparison_bound(deepcopy(source))
                forged["baselineRunId"], forged["scenarioRunId"] = forged["scenarioRunId"], forged["baselineRunId"]
                self.assertIn("run_identity", readback(forged, readback_currency(source)))

    def test_a_1_0_manifest_or_digest_paired_with_1_1_facts_is_detected(self):
        for name, source in SOURCES:
            with self.subTest(source=name):
                r10, r11 = scenario_comparison(deepcopy(source)), scenario_comparison_bound(deepcopy(source))
                forged = deepcopy(r11)
                forged["comparisonManifest"], forged["comparisonManifestDigest"] = (
                    deepcopy(r10["comparisonManifest"]), r10["comparisonManifestDigest"])
                self.assertEqual(readback(forged, readback_currency(source)), ["version", "manifest_terms"])
                forged = deepcopy(r11)
                forged["comparisonManifestDigest"] = r10["comparisonManifestDigest"]
                self.assertEqual(readback(forged, readback_currency(source)), ["digest"])
                forged = deepcopy(r11)
                forged["modelVersion"] = V10
                self.assertEqual(readback(forged, readback_currency(source)), ["version"])
                # 1.0 payloads under the 1.1 manifest: at places 6 the rounded levels coincide, so the readback
                # rests on the source_precision_preserved qualifier and any rounded value.
                forged = deepcopy(r11)
                forged["baselinePayload"], forged["scenarioPayload"] = r10["baselinePayload"], r10["scenarioPayload"]
                self.assertTrue(readback(forged, readback_currency(source)))

    def test_a_different_currency_is_detected_only_by_readback_or_configuration_hash(self):
        source = EXAMPLE["input"]
        data = deepcopy(source)
        for side in ("baseline", "scenario"):
            data[side]["currency"] = "USD"
        usd = scenario_comparison_bound(data)
        eur = scenario_comparison_bound(deepcopy(source))
        self.assertEqual(usd["comparisonManifestDigest"], eur["comparisonManifestDigest"])
        self.assertNotEqual(usd["configurationSha256"], eur["configurationSha256"])
        self.assertTrue(readback(usd, "EUR"))
        self.assertEqual(readback(usd, "USD"), [])


def vector(baseline, scenario, unit="currency_amount", places=6):
    data = deepcopy(EXAMPLE["input"])
    data["places"] = places
    for side, value in (("baseline", baseline), ("scenario", scenario)):
        results(data, side, "net_income").update(value=value)
        if unit != "currency_amount":
            results(data, side, "net_income").update(unit=unit)
    return data


class SignUnitBaselineVectors(unittest.TestCase):
    """(c) Sign, unit and baseline behaviour kept by 1.1.0 and read back independently."""

    CASES = [
        # (name, baseline, scenario, unit, absolute/pp delta, relative value or None, missingReason, signReversal)
        ("positive_to_negative", "1200.50", "-300.25", "currency_amount", "-1500.75", None,
         "sign_change_or_negative_baseline", True),
        ("negative_to_positive", "-100", "50", "currency_amount", "150", None,
         "sign_change_or_negative_baseline", True),
        ("zero_baseline", "0", "450", "currency_amount", "450", None, "zero_baseline", False),
        ("zero_to_zero", "0", "0", "currency_amount", "0", None, "zero_baseline", False),
        ("negative_baseline_same_sign", "-100", "-150", "currency_amount", "-50", None,
         "sign_change_or_negative_baseline", False),
        ("positive_to_zero", "100", "0", "currency_amount", "-100", "-100", None, False),
        ("percent_level_pp_versus_relative", "14.2", "11.7", "percent", "-2.5", "-17.605634", None, False),
        ("ratio_level_absolute_versus_relative", "0.5", "0.25", "ratio", "-0.25", "-50", None, False),
    ]

    def test_vectors(self):
        for name, b, s, unit, delta, relative, missing, reversal in self.CASES:
            with self.subTest(vector=name):
                data = vector(b, s, unit)
                legacy, result = scenario_comparison(deepcopy(data)), scenario_comparison_bound(deepcopy(data))
                self.assertEqual(readback(result, readback_currency(data)), [])
                self.assertEqual(result["deltas"], legacy["deltas"])
                facts = {f["id"]: f for f in result["scenarioPayload"]["facts"]}
                kind = "delta-percentage-point" if unit == "percent" else "delta-absolute"
                change = facts[f"net_income-{kind}"]
                self.assertEqual(Fraction(change["value"]), Fraction(delta))
                self.assertEqual(change["unit"], "percentage_point" if unit == "percent" else unit)
                self.assertEqual(change["currency"], "EUR" if unit == "currency_amount" else None)
                self.assertEqual("sign_reversal" in change["qualifiers"], reversal)
                self.assertEqual(change["severity"], "critical" if reversal else "normal")
                rel = facts["net_income-delta-percent"]
                self.assertEqual(rel["unit"], "percent")
                if relative is None:
                    self.assertIsNone(rel["value"])
                    self.assertEqual(rel["missingReason"], missing)
                else:
                    self.assertEqual(Fraction(rel["value"]), Fraction(relative))
                    self.assertIsNone(rel["missingReason"])
                row = next(d for d in result["deltas"] if d["metric"] == "net_income")
                self.assertEqual(Fraction(int(row["delta"]["numerator"]), int(row["delta"]["denominator"])),
                                 Fraction(s) - Fraction(b))
                self.assertEqual(row["signReversal"], reversal)
                self.assertEqual(row["relativePercentReason"], missing)

    def test_percentage_point_change_is_never_cited_as_relative_percent(self):
        result = scenario_comparison_bound(vector("14.2", "11.7", "percent"))
        facts = {f["id"]: f for f in result["scenarioPayload"]["facts"]}
        self.assertNotIn("net_income-delta-absolute", facts)
        self.assertNotEqual(Fraction(facts["net_income-delta-percentage-point"]["value"]),
                            Fraction(facts["net_income-delta-percent"]["value"]))


class RefusalsAndFrozenCases(unittest.TestCase):
    """(d) Producer refusals stay the 1.0.0 outcomes; every frozen GF-M79 case still replays through 1.1.0."""

    REFUSALS = [
        ("SAME_RUN", "scenario.runId", lambda c: c["scenario"].update(runId=c["baseline"]["runId"])),
        ("CROSS_RUN_MIXING", "numericalSemanticsId",
         lambda c: c["scenario"].update(numericalSemanticsId="stress-semantics-v4")),
        ("CROSS_RUN_MIXING", "period",
         lambda c: c["scenario"].update(period={"start": "2026-01-01", "end": "2026-06-30"})),
        ("CROSS_RUN_MIXING", "horizonMonths", lambda c: c["scenario"].update(horizonMonths=24)),
        ("CROSS_RUN_MIXING", "currency", lambda c: c["scenario"].update(currency="USD")),
        ("METRIC_SET_MISMATCH", "results", lambda c: c["scenario"]["results"].pop()),
        ("UNIT_MISMATCH", "cet1_ratio", lambda c: results(c, "scenario", "cet1_ratio").update(unit="ratio")),
    ]

    def test_refusal_codes_and_fields_match_1_0(self):
        for code, field, change in self.REFUSALS:
            with self.subTest(code=code, field=field):
                data = deepcopy(EXAMPLE["input"])
                change(data)
                with self.assertRaises(NumericalError) as legacy:
                    scenario_comparison(deepcopy(data))
                with self.assertRaises(NumericalError) as bound:
                    scenario_comparison_bound(deepcopy(data))
                self.assertEqual((legacy.exception.code, legacy.exception.field), (code, field))
                self.assertEqual((bound.exception.code, bound.exception.field), (code, field))

    def test_blocks_match_1_0_and_carry_no_comparison(self):
        changes = [("INCOMPLETE_RUN", lambda c: c["scenario"].update(status="incomplete")),
                   ("INCOMPLETE_RUN", lambda c: c["baseline"].update(status="failed")),
                   ("UNSUPPORTED_CAPABILITY", lambda c: c.update(requestedAssurance="proof_required"))]
        for code, change in changes:
            with self.subTest(code=code):
                data = deepcopy(EXAMPLE["input"])
                change(data)
                result = scenario_comparison_bound(deepcopy(data))
                self.assertEqual((result["computationStatus"], result["code"]), ("blocked", code))
                self.assertEqual({**scenario_comparison(deepcopy(data)), "modelVersion": V11}, result)
                for key in ("comparisonManifest", "comparisonManifestDigest", "scenarioPayload", "baselinePayload"):
                    self.assertNotIn(key, result)

    def test_every_frozen_case_replays_through_1_1(self):
        rows = replay(PROFILE)
        self.assertEqual([r["id"] for r in rows], [c["id"] for c in FROZEN["cases"]])
        self.assertEqual(len(rows), 6)
        for row in rows:
            with self.subTest(case=row["id"]):
                data = deepcopy(row["input"])
                observed = row["observed"]
                self.assertEqual(observed["modelVersion"] if "modelVersion" in observed else V10, V10)
                if "errorCode" in observed:
                    with self.assertRaises(NumericalError) as raised:
                        scenario_comparison_bound(data)
                    self.assertEqual(raised.exception.code, observed["errorCode"])
                    continue
                result = scenario_comparison_bound(data)
                for key in ("computationStatus", "code", "deltas", "thresholds", "attribution", "baselineRunId",
                            "scenarioRunId", "causalClaims"):
                    if key in observed:
                        self.assertEqual(result.get(key), observed[key], key)
                if result["computationStatus"] == "computed":
                    self.assertEqual(readback(result, readback_currency(data)), [])

    def test_pinned_producer_bytes_are_unchanged(self):
        for name in (V10, V11):
            producer = json.loads((QUANT / f"declarations/{name}.json").read_text())["producer"]
            with self.subTest(version=name):
                self.assertEqual(sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest(), producer["sha256"])


if __name__ == "__main__":
    unittest.main()
