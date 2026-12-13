"""#970 scope 6: offline checks for the read-only artifact byte inventory."""
import contextlib
import io
import json
from pathlib import Path
import re
import tempfile
import unittest

import artifact_inventory as inventory

ROOT = Path(__file__).resolve().parents[3]
SHA = "a" * 40
NATIVE_WORKFLOWS = {"admitted-native-artifact.yml", "durable-native-job.yml", "native-resource-limits.yml", "native-service-distribution.yml"}
RELEASE_NAMES = {"cloudflare-bundles-attempt-<n>", "cloudflare-candidate-attempt-<n>", "release-assessment", "release-recovery-drill"}
# Run 48346608360 (platform-ci, pull_request, 2026-12-09): the summary and the seven lane artifacts, in bytes.
RUN = 48346608360
RUN_ARTIFACTS = {"financial-conformance-summary": 1842551, "platform-typescript": 1160, "platform-python": 755, "platform-containers": 532,
                 "platform-required": 604, "platform-contracts": 569, "platform-financial": 742, "platform-rust": 585}


def artifact(identifier, name, size, run, branch="feature", created="2026-12-09T16:44:09Z", expires="2026-12-16T16:44:08Z"):
    return {"id": identifier, "name": name, "size_in_bytes": size, "created_at": created, "expires_at": expires, "expired": False,
            "workflow_run": {"id": run, "head_branch": branch}}


def run_snapshot():
    listed = [artifact(index, name, size, RUN, "claude/zen-brown-yfupay-968") for index, (name, size) in enumerate(RUN_ARTIFACTS.items(), 1)]
    listed += [artifact(20, f"platform-docker-{SHA}", 27903, 7, "main", "2026-12-02T10:00:00Z", "2027-01-01T10:00:00Z"),
               artifact(21, "cloudflare-bundles-attempt-1", 1417513, 8, "claude/zen-brown-yfupay-93-bundles", "2026-12-09T21:20:00Z",
                        "2027-03-09T21:20:00Z"),
               artifact(22, f"durable-native-{SHA}", 21933, 9)]
    # Page 2 repeats id 20, as happens when new uploads shift the list while it is read.
    return {"repository": "o/r", "fetched_at": "2026-12-09T22:00:00+00:00", "total_count": 2200,
            "pages": {"1": listed[:6], "2": listed[5:]}}


class SamplingTests(unittest.TestCase):
    def test_pages_spread_over_the_whole_list(self):
        pages = inventory.sample_pages(22323, 20)
        self.assertEqual((20, 1, 224), (len(pages), pages[0], pages[-1]))
        self.assertEqual(pages, sorted(set(pages)))
        self.assertEqual(list(range(1, 4)), inventory.sample_pages(250, 20))
        self.assertEqual([1], inventory.sample_pages(22323, 1))
        self.assertEqual([1], inventory.sample_pages(0, 5))

    def test_fetch_reads_only_the_sampled_pages(self):
        asked = []

        def get(path):
            asked.append(path)
            page = int(re.search(r"page=(\d+)$", path).group(1))
            return {"total_count": 1000, "artifacts": [artifact(page, "platform-rust", 585, page)]}

        snapshot = inventory.fetch("o/r", 4, get=get)
        self.assertEqual([1, 4, 7, 10], sorted(int(page) for page in snapshot["pages"]))
        self.assertEqual(4, len(asked))
        self.assertTrue(all(path.startswith("/repos/o/r/actions/artifacts?per_page=100&page=") for path in asked))


class ClassifyTests(unittest.TestCase):
    def test_names_normalise_and_group(self):
        cases = {f"platform-production-advisories-{SHA}": ("platform-production-advisories-<sha>", "ci"),
                 "pages-48346608360-2": ("pages-<n>-<n>", "ci"), "dependency-audit-ruby": ("dependency-audit-ruby", "ci"),
                 "cloudflare-bundles-attempt-3": ("cloudflare-bundles-attempt-<n>", "release"),
                 # #1070's candidate decision (run 48430835562, artifact 16348780654) and #93's future deploy record.
                 "cloudflare-candidate-attempt-1": ("cloudflare-candidate-attempt-<n>", "release"),
                 "cloudflare-release-staging": ("cloudflare-release-staging", "release"),
                 "release-recovery-drill": ("release-recovery-drill", "release"),
                 f"native-proof-{SHA}": ("native-proof-<sha>", "native"), f"bounded-checks-{SHA}": ("bounded-checks-<sha>", "native"),
                 "gfm65-v2-results": ("gfm65-v2-results", "ci")}
        for name, expected in cases.items():
            with self.subTest(name=name):
                self.assertEqual(expected, inventory.classify(name))

    def test_every_workflow_upload_name_has_its_intended_group(self):
        found = 0
        for path in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
            lines = path.read_text().splitlines()
            for index, line in enumerate(lines):
                if "actions/upload-artifact@" not in line:
                    continue
                name = next(l.split("name:", 1)[1].strip() for l in lines[index + 1:index + 6] if l.strip().startswith("name:"))
                name = re.sub(r"\$\{\{[^}]*sha[^}]*\}\}", SHA, name)
                name = re.sub(r"\$\{\{[^}]*\}\}", "1", name)
                label, group = inventory.classify(name)
                want = "native" if path.name in NATIVE_WORKFLOWS or label.startswith("native-proof") else (
                    "release" if label in RELEASE_NAMES else "ci")
                with self.subTest(workflow=path.name, name=name):
                    self.assertEqual(want, group)
                found += 1
        self.assertGreater(found, 20)


class AggregateTests(unittest.TestCase):
    def setUp(self):
        self.report = inventory.aggregate(run_snapshot())
        self.rows = {row["class"]: row for row in self.report["classes"]}

    def test_counts_each_artifact_once_and_states_coverage(self):
        coverage = self.report["coverage"]
        self.assertEqual(11, coverage["sampled"])
        self.assertEqual((2200, 22, [1, 2], 0.005), (coverage["total_count"], coverage["pages_listed"], coverage["pages_read"], coverage["fraction"]))
        self.assertEqual(("2026-12-02T10:00:00Z", "2026-12-09T21:20:00Z"), (coverage["oldest"], coverage["newest"]))
        self.assertEqual(1, self.rows["platform-docker-<sha>"]["count"])

    def test_an_incremental_page_adds_only_artifacts_not_already_counted(self):
        # A later read overlaps the saved snapshot (as page 3 did on 10 Dec: 40 of 100 ids, all unchanged); only the
        # new ids count, and #1070's candidate decision joins the release group, not ci.
        snapshot = run_snapshot()
        before = inventory.aggregate(snapshot)
        later = [artifact(30, "cloudflare-candidate-attempt-1", 21429, 10, "claude/zen-brown-yfupay-93-candidate", "2026-12-09T23:28:45Z",
                          "2027-03-09T23:28:45Z"), snapshot["pages"]["2"][-1], snapshot["pages"]["1"][0]]
        after = inventory.aggregate(dict(snapshot, pages=dict(snapshot["pages"], **{"3": later})))
        self.assertEqual(before["coverage"]["sampled"] + 1, after["coverage"]["sampled"])
        self.assertEqual(before["groups"]["ci"]["bytes"], after["groups"]["ci"]["bytes"])
        rows = {row["class"]: row for row in after["classes"]}
        self.assertEqual(("release", 1, 21429), (rows["cloudflare-candidate-attempt-<n>"]["group"], rows["cloudflare-candidate-attempt-<n>"]["count"],
                                                 rows["cloudflare-candidate-attempt-<n>"]["bytes"]))

    def test_run_48346608360_summary_dominates_the_ci_group(self):
        summary = self.rows["financial-conformance-summary"]
        self.assertEqual((1, 1842551, 1842551, 1, [7]), (summary["count"], summary["bytes"], summary["max_bytes"], summary["runs"],
                                                         summary["retention_days"]))
        lanes = sum(self.rows[name]["bytes"] for name in RUN_ARTIFACTS if name != "financial-conformance-summary")
        self.assertEqual(4947, lanes)
        ci_bytes = self.report["groups"]["ci"]["bytes"]
        self.assertEqual(sum(RUN_ARTIFACTS.values()) + 27903, ci_bytes)
        self.assertEqual(round(1842551 / ci_bytes, 4), summary["share_of_group"])
        self.assertEqual("financial-conformance-summary", self.report["classes"][0]["class"])
        self.assertEqual("financial-conformance-summary", self.report["largest"][0]["name"])
        self.assertEqual(RUN, self.report["largest"][0]["run_id"])

    def test_release_and_native_evidence_stay_out_of_the_ci_group(self):
        bundles = self.rows["cloudflare-bundles-attempt-<n>"]
        self.assertEqual(("release", 1417513, [90], 1.0), (bundles["group"], bundles["bytes"], bundles["retention_days"], bundles["share_of_group"]))
        self.assertEqual("native", self.rows["durable-native-<sha>"]["group"])
        self.assertEqual({"ci", "native", "release"}, set(self.report["groups"]))
        self.assertNotIn(1417513, [row["bytes"] for row in self.report["classes"] if row["group"] == "ci"])

    def test_branch_split_retention_and_estimate(self):
        docker = self.rows["platform-docker-<sha>"]
        self.assertEqual((27903, 0, [30]), (docker["main_bytes"], docker["other_bytes"], docker["retention_days"]))
        self.assertEqual((0, 1842551), (self.rows["financial-conformance-summary"]["main_bytes"],
                                        self.rows["financial-conformance-summary"]["other_bytes"]))
        self.assertEqual(round(1842551 * 2200 / 11), self.rows["financial-conformance-summary"]["estimated_bytes"])
        for group, values in self.report["groups"].items():
            shares = sum(row["share_of_group"] for row in self.report["classes"] if row["group"] == group)
            self.assertAlmostEqual(1.0, shares, places=3, msg=group)

    def test_saved_snapshot_recomputes_offline(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "snapshot.json"
            source.write_text(json.dumps(run_snapshot()))
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(0, inventory.main(["--from", str(source), "--format", "json"]))
            self.assertEqual(self.report, json.loads(output.getvalue()))
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                inventory.main(["--from", str(source)])
            text = output.getvalue()
            self.assertIn("Sample: 11 of 2200 artifacts (0.5%), 2 of 22 pages", text)
            self.assertIn("| ci | `financial-conformance-summary` | 1 | 1,842,551 |", text)


if __name__ == "__main__":
    unittest.main()
