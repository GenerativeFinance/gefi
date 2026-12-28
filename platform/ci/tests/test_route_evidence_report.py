"""The route evidence report (#2315).

The two fixtures hold the real digests of main at 1d9fd970e5 and of the draft at 57df9aac89, trimmed to the models that the
issue names. Everything that a test changes is changed on a copy.
"""
import copy
import hashlib
import json
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import route_evidence_report as report  # noqa: E402

FIXTURES = ROOT / "ci/fixtures/route-evidence"
MAIN = json.loads((FIXTURES / "main-1d9fd970e5.json").read_text())
DRAFT = json.loads((FIXTURES / "draft-57df9aac89.json").read_text())
OTHER = "0" * 64


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def edited(snap, change):
    snap = copy.deepcopy(snap)
    change(snap)
    return snap


def route(snap, route_id):
    return next(item for item in snap["routes"] if item["routeId"] == route_id)


def model(snap, experiment):
    return next(item for item in snap["register"] if item["experimentId"] == experiment)


def rows(snap):
    return {row["routeId"]: row for row in report.revision_report(snap)["routes"]}


def codes(row):
    return sorted({item["code"] for item in row["reasons"]})


def shuffled(value, rng):
    """The same content with every object's keys, and the lists whose order means nothing, in another order."""
    if isinstance(value, dict):
        keys = list(value)
        rng.shuffle(keys)
        return {key: shuffled(value[key], rng) for key in keys}
    return value


class Controls(unittest.TestCase):
    def test_the_named_models_on_main(self):
        found = rows(MAIN)
        self.assertEqual({key: row["resolution"] for key, row in found.items()}, {key: "exact" for key in found})
        runway, liquidation, fund = (found[key] for key in ("runway-1_0_0", "liquidation-1_0_0", "fund-cash-model-1_0_0"))
        # GF-M38 passed its own experiment and still has an incomplete closure: the API loads files that the declaration leaves out.
        self.assertEqual((runway["experimentId"], runway["experiment"]["result"], runway["reproducibility"]["dependencyClosure"]), ("GF-M38", "passed", "incomplete"))
        self.assertEqual(runway["reproducibility"]["loadedButNotDeclared"], ["__init__", "runway_worker"])
        self.assertIn("dependency_closure_incomplete", runway["missing"])
        self.assertIn(2260, runway["followUp"])
        self.assertEqual(liquidation["reproducibility"]["dependencyClosure"], "not_pinned")
        self.assertIn("dependency_closure_not_pinned", liquidation["missing"])
        # GF-M39 is bound through its own runtime file, and nobody ran an experiment for it. Its passed studies do not change that.
        self.assertEqual((fund["routing"]["bindingFiles"], runway["routing"]["bindingFiles"]), (["fund-cash-runtime.json"], []))
        self.assertEqual((fund["experiment"]["result"], fund["experiment"]["definitionResult"]), (None, None))
        self.assertEqual({study["outcome"]["recordedStatus"] for study in fund["studies"]}, {"passed"})
        self.assertIn("experiment_none", fund["missing"])

    def test_what_no_file_records_stays_unknown_for_every_route(self):
        for snap in (MAIN, DRAFT):
            for row in rows(snap).values():
                self.assertEqual((row["independentReview"], row["deployment"]), ("unknown", "unknown"))
                self.assertLessEqual({"independent_review_unknown", "deployment_unknown", "register_owner_unassigned"}, set(row["missing"]))

    def test_a_failed_experiment_without_a_route_stays_visible(self):
        self.assertEqual(report.revision_report(MAIN)["unroutedExperiments"], [
            {"definitionId": "model-options-vol-arb-engine", "experimentId": "GF-M64", "result": "failed",
             "measured": ["vol-arb-black76-residual-1.0.0"], "referenceStudies": ["passed"]}])

    def routed_vol_arb(self, version, module):
        """GF-M64 has no route on main. This binds one, consistently, to see what the report would say."""
        def change(snap):
            row = model(snap, "GF-M64")
            entry = next(item for item in row["declaredVersions"] if item["version"] == version)
            facts, route_id = snap["declarations"][entry["file"]], version.replace(".", "_")
            modules = {name: facts["pins"][name] for name in facts["pins"]}
            snap["modules"].update(modules)
            row["routedApiVersions"].append(route_id)
            files = {f"{report.DECLARATIONS}/{entry['file']}": entry["sha256"], f"{report.MODULES}/{module}.py": modules[module]}
            snap["atSource"]["a" * 40] = files
            snap["routes"].append({"routeId": route_id, "definitionId": row["definitionId"], "tag": version, "module": module, "entry": module,
                                   "declarationFile": entry["file"], "declarationDigest": entry["sha256"], "sourceRevision": "a" * 40,
                                   "modules": modules, "bindingFiles": [], "unreadable": []})
        return rows(edited(MAIN, change))[version.replace(".", "_")]

    def test_a_passing_reference_study_does_not_qualify_a_failed_version(self):
        row = self.routed_vol_arb("vol-arb-black76-residual-1.0.0", "vol_arb")
        self.assertEqual((row["resolution"], row["experiment"]["result"]), ("exact", "failed"))
        self.assertEqual([study["status"] for study in row["referenceStudies"]], ["passed"])
        self.assertIn("experiment_failed", row["missing"])
        self.assertIn("study_outcome_differs", row["missing"])

    def test_another_producer_neither_takes_nor_hides_the_failed_result(self):
        row = self.routed_vol_arb("vol-arb-black76-residual-1.1.0", "vol_arb_width")
        self.assertEqual((row["resolution"], row["experiment"]["relation"], row["experiment"]["result"]), ("exact", "separate_producer", None))
        self.assertLessEqual({"experiment_measured_another_version", "definition_experiment_failed"}, set(row["missing"]))


class Mismatches(unittest.TestCase):
    def only(self, change, route_id, expected, snap=MAIN):
        """The change is attributed to that route with those reasons, and every other route keeps its row."""
        before, after = rows(snap), rows(edited(snap, change))
        self.assertEqual({key for key in before if before[key] != after[key]}, {route_id})
        self.assertEqual(codes(after[route_id]), expected)
        self.assertIsNone(after[route_id]["experiment"]["result"])
        self.assertIn("experiment_unknown", after[route_id]["missing"])
        return after[route_id]

    def test_a_changed_digest(self):
        row = self.only(lambda s: route(s, "runway-1_0_0").update(declarationDigest=OTHER), "runway-1_0_0",
                        ["declaration_digest_differs", "register_declaration_missing", "source_revision_has_other_bytes"])
        actual = MAIN["declarations"]["runway-1.0.0.json"]["sha256"]
        self.assertIn({"code": "declaration_digest_differs", "file": "runway-1.0.0.json", "bound": OTHER, "actual": actual}, row["reasons"])

    def test_a_changed_module(self):
        self.only(lambda s: s["modules"].update(runway_worker=OTHER), "runway-1_0_0", ["module_digest_differs"])
        self.only(lambda s: route(s, "runway-1_0_0")["modules"].update(runway_worker=None), "runway-1_0_0", ["module_not_pinned"])

    def test_two_routes_with_swapped_producers(self):
        def swap(snap):
            one, two = route(snap, "runway-1_0_0"), route(snap, "liquidation-1_0_0")
            one["declarationDigest"], two["declarationDigest"] = two["declarationDigest"], one["declarationDigest"]
        after = rows(edited(MAIN, swap))
        for route_id, file in (("runway-1_0_0", "liquidation-1.0.0.json"), ("liquidation-1_0_0", "runway-1.0.0.json")):
            self.assertIn("digest_belongs_to_other_declaration", codes(after[route_id]))
            self.assertEqual(after[route_id]["reasons"][0]["files"], [file])
            self.assertIsNone(after[route_id]["experiment"]["result"])
        self.assertEqual(after["fund-cash-model-1_0_0"], rows(MAIN)["fund-cash-model-1_0_0"])

    def test_a_tag_id_definition_or_module_that_only_looks_right(self):
        runway = "runway-1_0_0"
        self.only(lambda s: route(s, runway).update(tag="runway-1.0.1"), runway, ["tag_differs"])
        self.only(lambda s: s["declarations"]["runway-1.0.0.json"].update(modelVersionId="runway-1.0.0"), runway, ["version_id_differs"])
        self.only(lambda s: s["declarations"]["runway-1.0.0.json"].update(definitionId="model-other"), runway, ["definition_differs"])
        self.only(lambda s: s["declarations"]["runway-1.0.0.json"].update(module="gefi_quant.cash"), runway, ["module_differs"])

    def test_the_experiment_protocol_must_be_the_recorded_one(self):
        digest = model(MAIN, "GF-M38")["experiment"]["protocolSha256"]
        self.only(lambda s: s["protocols"].pop(digest), "runway-1_0_0", ["experiment_protocol_missing"])
        self.only(lambda s: s["protocols"][digest].update(engine="gefi_quant.cash"), "runway-1_0_0", ["experiment_protocol_engine_differs"])

    def test_a_missing_input_is_unknown_and_never_good_evidence(self):
        found = rows(edited(MAIN, lambda s: s.update(register=None)))
        for row in found.values():
            self.assertEqual((row["resolution"], codes(row)), ("unknown", ["register_not_available"]))
            self.assertEqual((row["experiment"]["result"], row["reproducibility"]["dependencyClosure"]), (None, "unknown"))
            self.assertLessEqual({"dependency_closure_unknown", "experiment_unknown"}, set(row["missing"]))
        source = route(MAIN, "runway-1_0_0")["sourceRevision"]
        row = rows(edited(MAIN, lambda s: s["atSource"].pop(source)))["runway-1_0_0"]
        self.assertEqual((row["resolution"], codes(row)), ("unknown", ["source_revision_not_available"]))

    def test_orphans_and_double_bindings_get_their_own_rows(self):
        def change(snap):
            snap["routes"] = [item for item in snap["routes"] if item["routeId"] != "fund-cash-model-1_0_0"]
            snap["routes"].append({**route(snap, "runway-1_0_0"), "declarationDigest": OTHER})
        found = report.revision_report(edited(MAIN, change))
        self.assertEqual([row["routeId"] for row in found["routes"]], ["liquidation-1_0_0"])
        self.assertEqual(sorted((item["kind"], item["routeId"], item["reasons"][0]["code"]) for item in found["other"] if item["routeId"]),
                         [("ambiguous", "runway-1_0_0", "route_bound_more_than_once"), ("orphan", "fund-cash-model-1_0_0", "register_route_without_producer")])
        self.assertIn("binding_file_without_route", [item["reasons"][0]["code"] for item in found["other"]])


class TwoRevisions(unittest.TestCase):
    def test_the_routed_definitions_that_a_study_disagrees_with(self):
        built = report.build(MAIN, DRAFT)
        # Computed here from the raw register, not from a list that somebody typed.
        expected = sorted(item["experimentId"] for item in DRAFT["register"] if item["routedApiVersions"] and item["disagreements"])
        self.assertEqual([item[1] for item in built["after"]["routedWithDisagreement"]], expected)
        self.assertEqual(expected, ["GF-M02", "GF-M07", "GF-M08", "GF-M09", "GF-M49", "GF-M55", "GF-M58"])  # The audited draft.
        self.assertEqual(built["before"]["routedWithDisagreement"], [])
        self.assertEqual({item["experimentId"]: (item["change"], item["because"]) for item in built["changes"]["disagreementDrift"]},
                         {experiment: ("entered", "routing_changed") for experiment in expected})

    def test_a_later_revision_explains_why_the_list_changed(self):
        later = edited(DRAFT, lambda s: model(s, "GF-M49").update(disagreements=[]))
        drift = report.build(DRAFT, later)["changes"]["disagreementDrift"]
        self.assertEqual([(item["experimentId"], item["change"], item["because"]) for item in drift], [("GF-M49", "left", "disagreement_changed")])

    def test_the_draft_routes_whose_source_revision_does_not_hold_them(self):
        found = rows(DRAFT)
        self.assertEqual(codes(found["vendor-risk-1_2_0"]), ["source_revision_lacks_file"])
        # The measured bytes are still the bound bytes, so the experiment result stays and the fault stands beside it.
        self.assertEqual((found["vendor-risk-1_2_0"]["resolution"], found["vendor-risk-1_2_0"]["experiment"]["result"]), ("mismatch", "passed"))

    def test_the_digest_decides_between_two_declarations_with_one_tag(self):
        row = rows(DRAFT)["working-capital-1_0_0"]
        self.assertEqual((row["resolution"], row["routing"]["declaration"]), ("exact", "working-capital-accounting-1.0.0.json"))
        self.assertEqual(row["notes"], [{"code": "tag_shared_with_other_declarations", "files": ["working-capital-schedule-1.0.0.json"]}])

    def test_changes_regressions_and_improvements(self):
        def change(snap):
            route(snap, "runway-1_0_0").update(sourceRevision="b" * 40)
            snap["atSource"]["b" * 40] = MAIN["atSource"][route(MAIN, "runway-1_0_0")["sourceRevision"]]
            model(snap, "GF-M19")["experiment"]["status"] = "failed"
            model(snap, "GF-M38")["declaredVersions"][0]["importClosure"] = "complete"
            snap["routes"] = [item for item in snap["routes"] if item["routeId"] != "fund-cash-model-1_0_0"]
        changes = report.build(MAIN, edited(MAIN, change))["changes"]
        self.assertEqual((changes["added"], changes["removed"]), ([], ["fund-cash-model-1_0_0"]))
        self.assertEqual([(item["routeId"], [field["field"] for field in item["fields"]]) for item in changes["changed"]], [("runway-1_0_0", ["sourceRevision"])])
        self.assertEqual(changes["evidence"], [
            {"routeId": "liquidation-1_0_0", "kind": "regression", "newGaps": ["experiment_failed"], "closedGaps": []},
            {"routeId": "runway-1_0_0", "kind": "improvement", "newGaps": [], "closedGaps": ["dependency_closure_incomplete"]}])

    def test_the_output_does_not_depend_on_order(self):
        built = report.build(MAIN, DRAFT)
        text, page = json.dumps(built, sort_keys=True), report.markdown(built, "owner/name")
        for seed in range(5):
            rng = random.Random(seed)
            again = []
            for snap in (MAIN, DRAFT):
                snap = shuffled(copy.deepcopy(snap), rng)
                rng.shuffle(snap["routes"])
                rng.shuffle(snap["register"])
                again.append(snap)
            other = report.build(*again)
            self.assertEqual(json.dumps(other, sort_keys=True), text)
            self.assertEqual(report.markdown(other, "owner/name"), page)

    def test_the_page_links_commits_and_issues_and_claims_no_approval(self):
        page = report.markdown(report.build(MAIN, DRAFT), "owner/name")
        self.assertIn(report.STATEMENT, page)
        self.assertIn(f"https://github.com/owner/name/commit/{MAIN['revision']}", page)
        self.assertIn("https://github.com/owner/name/issues/2260", page)
        self.assertIn("GF-M64: failed", page)


TABLE = '''import runtime from "./bound-runtime.json" with { type: "json" };
const reviewed = "%(commit)s";
type Spec = { tag: string };
const catalogue: Record<string, Spec> = {
  // One comment, with a brace {.
  "plain-1_0_0": {
    sourceRevision: reviewed, definitionId: "model-plain", module: "plain", entry: "run", tag: "plain-1.0.0",
    declaration: "plain-first-1.0.0", declarationDigest: "%(plain)s", dependencies: ["helper"],
  },
  "bound-1_0_0": {
    definitionId: "model-bound", module: "bound", tag: "bound-1.0.0", declarationDigest: runtime.declarationDigest,
    sourceRevision: runtime.sourceRevision, contract: "fund",
    dependencies: Object.keys(runtime.moduleHashes).filter(name => !["__init__", "cash", "debt", "bound"].includes(name)),
  },
};
const moduleHashes: Record<string, string> = {
  ...runtime.moduleHashes,
  plain: "%(module)s",
};
'''


class Reading(unittest.TestCase):
    RUNTIME = {"declarationDigest": "d" * 64, "sourceRevision": "e" * 40,
               "moduleHashes": {"__init__": "1", "cash": "2", "debt": "3", "bound": "4", "helper": "5"}}
    BINDINGS = {"runtime": {"file": "bound-runtime.json", "value": RUNTIME}}

    def read(self, source, bindings=None):
        return report.routes_of(source, self.BINDINGS if bindings is None else bindings)

    def test_the_producer_table(self):
        found, problem = self.read(TABLE % {"commit": "c" * 40, "plain": "a" * 64, "module": "6"})
        self.assertIsNone(problem)
        plain, bound = found
        self.assertEqual(plain["modules"], {"__init__": "1", "cash": "2", "plain": "6", "helper": "5"})
        self.assertEqual((plain["sourceRevision"], plain["declarationFile"], plain["entry"], plain["bindingFiles"]), ("c" * 40, "plain-first-1.0.0.json", "run", []))
        self.assertEqual(bound["modules"], self.RUNTIME["moduleHashes"])
        self.assertEqual((bound["declarationDigest"], bound["declarationFile"], bound["bindingFiles"]), ("d" * 64, "bound-1.0.0.json", ["bound-runtime.json"]))

    def test_an_unknown_form_is_unreadable_and_never_guessed(self):
        table = TABLE % {"commit": "c" * 40, "plain": "a" * 64, "module": "6"}
        for source, bindings in ((table.replace('["helper"]', "helpers()"), None), (table.replace('tag: "plain-1.0.0"', "tag: `plain-${n}`"), None),
                                 (table.replace("const catalogue", "const producers"), None), (table, {})):
            found, problem = self.read(source, bindings)
            self.assertEqual(found, [])
            self.assertTrue(problem)
        found, _ = self.read(table.replace('tag: "plain-1.0.0",', ""))
        self.assertEqual(found[0], {"routeId": "plain-1_0_0", "unreadable": ["tag"]})
        snap = {**copy.deepcopy(MAIN), "routes": found, "producerProblem": "x"}
        built = report.revision_report(snap)
        row = next(item for item in built["routes"] if item["routeId"] == "plain-1_0_0")
        self.assertEqual((row["resolution"], codes(row)), ("unknown", ["route_unreadable"]))
        self.assertIn("producer_table_unreadable", [item["reasons"][0]["code"] for item in built["other"]])

    def test_a_protocol_names_its_producer_only_through_pinned_bytes(self):
        plan = json.dumps({"engine": "gefi_quant.plain"}).encode()
        first = json.dumps({"experimentId": "GF-M1", "cataloguePlan": {"path": "plan.json", "sha256": report.sha256(plan)}}).encode()
        second = json.dumps({"experimentId": "GF-M1", "catalogueRevision": {"supersedes": {"path": "one.json", "sha256": report.sha256(first)}}}).encode()
        files = {"plan.json": plan, "one.json": first}
        self.assertEqual(report.protocol_facts(second, files), {"experimentId": "GF-M1", "engine": "gefi_quant.plain"})
        self.assertEqual(report.protocol_facts(second, {**files, "plan.json": plan + b" "}), {"experimentId": "GF-M1", "engine": None})
        self.assertEqual(report.protocol_facts(first, {}), {"experimentId": "GF-M1", "engine": None})

    def test_two_commits_and_a_regenerated_register(self):
        """End to end on a small repository: each side is read from its own commit, and a replaced register is named as such."""
        with tempfile.TemporaryDirectory() as folder:
            repo = Path(folder)

            def git(*args):
                return subprocess.run(["git", "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args],
                                      check=True, capture_output=True, text=True).stdout.strip()

            def write(path, text):
                target = repo / "platform" / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text)

            def register(closure):
                return json.dumps({"models": [{"definitionId": "model-plain", "experimentId": "GF-M1", "experiment": None, "referenceStudies": [],
                                               "registeredStudies": [], "disagreements": [], "routedApiVersions": ["plain-1_0_0"], "issue": 1, "owner": "unassigned",
                                               "declaredVersions": [{"version": "plain-1.0.0", "file": "plain-first-1.0.0.json", "sha256": sha(declaration),
                                                                     "relation": "no_registered_experiment", "importClosure": closure}]}]})

            modules = {name: f"# {name}\n" for name in ("__init__", "cash", "helper", "plain")}
            declaration = json.dumps({"modelDefinitionId": "model-plain", "owner": "Founder", "producer": {
                "version": "plain-1.0.0", "modelVersionId": "plain-1_0_0", "module": "gefi_quant.plain", "path": "gefi_quant/plain.py"}})
            git("init", "-q")
            for name, text in modules.items():
                write(f"{report.MODULES}/{name}.py", text)
            write(f"{report.DECLARATIONS}/plain-first-1.0.0.json", declaration)
            write(f"{report.DECLARATIONS}/plain-1.0.0-example.json", "{}")
            write(report.REGISTER, register("incomplete"))
            git("add", "-A")
            git("commit", "-q", "-m", "one")
            one = git("rev-parse", "HEAD")
            runtime = {"declarationDigest": OTHER, "sourceRevision": one, "moduleHashes": {name: sha(text) for name, text in modules.items()}}
            write("apps/api/src/bound-runtime.json", json.dumps(runtime))
            table = TABLE % {"commit": one, "plain": sha(declaration), "module": sha(modules["plain"])}
            write(report.PRODUCERS, table[:table.index('  "bound-1_0_0"')] + table[table.index("};\nconst moduleHashes"):])
            git("add", "-A")
            git("commit", "-q", "-m", "two")
            (repo / "new.json").write_text(register("complete"))
            status = git("status", "--porcelain")

            def run(*args):
                return report.main(["--repo", folder, "--markdown", str(repo / "out.md"), "--json", str(repo / "out.json"), *args])

            self.assertEqual(run("--before", one, "--after", "HEAD"), 0)
            built = json.loads((repo / "out.json").read_text())
            self.assertEqual((built["before"]["revision"], built["before"]["routes"]), (one, []))
            self.assertEqual(built["before"]["other"][-1]["reasons"][0]["detail"], "producer_table_missing")
            row = built["after"]["routes"][0]
            self.assertEqual((row["resolution"], row["reasons"], row["owner"]["version"]), ("exact", [], "Founder"))

            # A folder is read as it is on disk, with evidence that somebody regenerated there.
            self.assertEqual(run("--before", "HEAD", "--after", str(repo / "platform"), "--after-register", str(repo / "new.json")), 0)
            built = json.loads((repo / "out.json").read_text())
            self.assertEqual((built["before"]["registerEvidence"], built["after"]["registerEvidence"], built["after"]["revision"]), ("stored", "regenerated", None))
            self.assertEqual(built["changes"]["evidence"][0]["closedGaps"], ["dependency_closure_incomplete"])
            (repo / "out.md").unlink()
            (repo / "out.json").unlink()
            self.assertEqual(git("status", "--porcelain"), status)
            self.assertEqual(run("--before", "no-such-commit", "--after", "HEAD"), 2)


if __name__ == "__main__":
    unittest.main()
