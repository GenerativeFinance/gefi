"""#966 scopes 2-5 input: offline applicability of the proposed lanes against today's path filters."""
import copy
import json
from pathlib import Path
import subprocess
import unittest

import main_protection
import merge_applicability as applicability

ROOT = Path(__file__).resolve().parents[3]
CONTRACT = json.loads(applicability.CONTRACT.read_text())
# #966's acceptance probes and the other "Changed files -> lanes" rows: case -> (paths, started today, lanes applying).
CASES = {
    "README only": (["README.md"], set(), set()),
    "playground lockfile only": (["playground/pnpm-lock.yaml"], {"playground-ci.yml", "dependency-security.yml"},
                                 {"playground", "audit-playground"}),
    "Cloudflare Worker source only": (["infrastructure/cloudflare/workers/api/src/index.ts"], {"deploy-cloudflare.yml"},
                                      {"cloudflare-verify"}),
    "Cloudflare Worker manifest": (["infrastructure/cloudflare/workers/auth/package.json"], {"deploy-cloudflare.yml", "dependency-security.yml"},
                                   {"cloudflare-verify", "audit-cloudflare"}),
    "playground-ci.yml only": ([".github/workflows/playground-ci.yml"], {"playground-ci.yml"}, {"playground"}),
    "platform source": (["platform/apps/api/src/server.ts"],
                        {"dependency-security.yml", "platform-dependency-security.yml", "service-contracts.yml", "platform-docker.yml"},
                        {"platform-dependency", "audit-platform", "service-contracts"}),
    "root manifest": (["package-lock.json"], {"dependency-security.yml"}, {"root-tooling", "marketing-site"}),
    "Ruby version": ([".ruby-version"], {"dependency-security.yml"}, {"root-tooling", "marketing-site"}),
    "archived compat": (["legacy/compat/walletconnect.js"], {"dependency-security.yml"}, {"archived-advisories"}),
    "dependency-security.yml only": ([".github/workflows/dependency-security.yml"], {"dependency-security.yml"},
                                     {"audit-platform", "audit-cloudflare", "audit-playground", "root-tooling", "marketing-site",
                                      "archived-advisories"}),
    # The gate files start no filtered workflow today; scope 2's rule makes every lane apply.
    "platform-ci.yml only": ([".github/workflows/platform-ci.yml"], set(), set(applicability.LANES)),
    "merge contract only": (["platform/ci/merge-contract.json"],
                            {"dependency-security.yml", "platform-dependency-security.yml", "service-contracts.yml", "platform-docker.yml"},
                            set(applicability.LANES)),
}


def tracked_files():
    return subprocess.run(["git", "ls-files"], cwd=ROOT, check=True, capture_output=True, text=True).stdout.split()


class PatternTests(unittest.TestCase):
    def test_github_filter_semantics(self):
        m = applicability.matches
        self.assertTrue(m("playground/a/b.ts", ["playground/**"]))
        self.assertTrue(m("infrastructure/cloudflare/package.json", ["infrastructure/cloudflare/**/package.json"]))
        self.assertTrue(m("infrastructure/cloudflare/workers/api/package.json", ["infrastructure/cloudflare/**/package.json"]))
        self.assertTrue(m("package-lock.json", ["package*.json"]))
        self.assertFalse(m("platform/package.json", ["package*.json"]))  # `*` stays in one directory
        self.assertTrue(m("legacy/compat/a/b.js", ["legacy/compat/**"]))
        self.assertFalse(m("legacy/compatible.js", ["legacy/compat/**"]))
        self.assertTrue(m("Gemfile.lock", ["Gemfile*"]))
        self.assertFalse(m("docs/Gemfile", ["Gemfile*"]))
        self.assertFalse(m("playground/x.md", ["playground/**", "!playground/*.md"]))
        self.assertTrue(m("playground/x.md", ["playground/**", "!playground/*.md", "playground/x.md"]))
        self.assertFalse(m("a.ts", []))


class ContractConsistencyTests(unittest.TestCase):
    def test_the_contract_read_here_matches_the_workflow_files(self):
        self.assertEqual([], main_protection.contract_problems(CONTRACT))

    def test_lane_decisions_and_jobs_come_from_the_contract(self):
        for lane, (workflow, job, decision, _) in applicability.LANES.items():
            with self.subTest(lane=lane):
                entry = CONTRACT["workflows"][workflow]
                self.assertIn("pull_request", entry["triggers"])
                for name in job.split("[")[0].split("+"):
                    self.assertEqual(decision, entry["jobs"][name]["decision"])

    def test_every_blocking_job_has_a_lane_and_the_rest_are_listed(self):
        covered = {(workflow, name) for workflow, job, _, _ in applicability.LANES.values()
                   for name in job.split("[")[0].split("+")}
        outside = set()
        for workflow, entry in CONTRACT["workflows"].items():
            for job, item in entry["jobs"].items():
                if item["decision"] in ("blocking", "informational") and (workflow, job) not in covered:
                    outside.add((workflow, job, item["decision"]))
        self.assertFalse({item for item in outside if item[2] == "blocking"})
        # Informational and outside #966's lane list: the four native workflows (unchanged), the Docker demo stack, the proof
        # that the PostgreSQL test image survives a Docker Hub refusal (#1216), the staging definitions (#1283) and the browser
        # checks (#1230), which start as a pilot.
        self.assertEqual({workflow for workflow, _, _ in outside},
                         {"admitted-native-artifact.yml", "browser-ci.yml", "durable-native-job.yml",
                          "native-resource-limits.yml", "native-service-distribution.yml", "platform-docker.yml",
                          "postgres-image-fallback.yml", "staging-infrastructure.yml"})

    def test_base_lanes_are_never_filtered(self):
        entry = CONTRACT["workflows"]["platform-ci.yml"]
        self.assertEqual({}, entry.get("paths", {}))
        base = {job for job, item in entry["jobs"].items() if item["decision"] == "required_lane"}
        self.assertEqual({"typescript", "python", "rust", "contracts", "financial", "containers"}, base)
        self.assertFalse(base & set(applicability.LANES))


class MatrixTests(unittest.TestCase):
    def test_acceptance_probe_cases(self):
        for case, (paths, started, lanes) in CASES.items():
            with self.subTest(case=case):
                self.assertEqual(started, set(applicability.current(paths, CONTRACT)))
                found = applicability.proposed(paths)
                self.assertEqual(lanes, {lane for lane, item in found.items() if item["applies"]})
                for lane, item in found.items():
                    if not item["applies"]:
                        self.assertEqual("not applicable (0 matched paths)", item["reason"])

    def test_no_lane_applies_where_its_workflow_would_not_start(self):
        # Over every tracked file: called lanes must never run on a path their standalone workflow ignores.
        problems = []
        for path in tracked_files():
            if path in applicability.ALL_LANES:
                continue
            started = applicability.current([path], CONTRACT)
            for lane, item in applicability.proposed([path]).items():
                # A lane's own callable leaf (e.g. cloudflare-verify.yml) runs that lane by design when edited.
                if path in applicability.LEAVES.get(lane, ()):
                    continue
                if item["applies"] and applicability.LANES[lane][0] not in started:
                    problems.append((path, lane))
        self.assertEqual([], problems)

    def test_every_path_that_starts_a_lane_workflow_applies_one_of_its_lanes(self):
        workflows = {workflow for workflow, _, _, _ in applicability.LANES.values()}
        dropped = []
        for path in tracked_files():
            found = applicability.proposed([path])
            for workflow in set(applicability.current([path], CONTRACT)) & workflows:
                if not any(found[lane]["applies"] for lane, spec in applicability.LANES.items() if spec[0] == workflow):
                    dropped.append((path, workflow))
        self.assertEqual([], dropped)

    def test_a_contract_path_added_later_reaches_its_single_lane_in_any_merge_order(self):
        # #1054 adds platform/ci/cloudflare_release.py to deploy-cloudflare's filters. The lane reads the contract,
        # so it applies whether #1054 or this change merges first.
        path = "platform/ci/cloudflare_release.py"
        before, later = copy.deepcopy(CONTRACT), copy.deepcopy(CONTRACT)
        filters = before["workflows"]["deploy-cloudflare.yml"]["paths"]["pull_request"]
        filters[:] = [pattern for pattern in filters if pattern != path]
        later["workflows"]["deploy-cloudflare.yml"]["paths"]["pull_request"] = filters + [path]
        self.assertIn("deploy-cloudflare.yml", applicability.current([path], later))
        self.assertTrue(applicability.proposed([path], contract=later)["cloudflare-verify"]["applies"])
        self.assertFalse(applicability.proposed([path], contract=before)["cloudflare-verify"]["applies"])

    def test_split_lanes_keep_their_own_patterns_inside_the_workflow_filter(self):
        # Only dependency-security is split per root; its lanes' patterns must each be recorded workflow filters.
        recorded = set(CONTRACT["workflows"]["dependency-security.yml"]["paths"]["pull_request"])
        for lane, (workflow, _, _, patterns) in applicability.LANES.items():
            if patterns is not None:
                with self.subTest(lane=lane):
                    self.assertEqual("dependency-security.yml", workflow)
                    self.assertLessEqual(set(patterns), recorded)

    def test_markdown_matrix_lists_each_case(self):
        text = applicability.matrix({case: paths for case, (paths, _, _) in CASES.items()}, CONTRACT)
        self.assertEqual(len(CASES) + 2, len(text.splitlines()))
        self.assertIn("| README only | none | none |", text)


if __name__ == "__main__":
    unittest.main()
