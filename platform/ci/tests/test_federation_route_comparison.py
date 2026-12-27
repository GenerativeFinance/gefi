"""#1578: the route comparison that /federations prints is the merged document, cell for cell.

The committed record contracts/v1/federation-route-comparison.json is written by ci/federation_route_comparison.py
from docs/federation-route-comparison.md. These tests write it again in memory and compare, read the markdown table
a second way, and look up each test the document names in packages/db/tests. They read files only: no database, no
network. A pass means the page prints the document as merged; it says nothing about whether the document is right.
"""
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import federation_route_comparison as f

MARKDOWN = f.DOCUMENT.read_text(encoding="utf-8")
RECORD = json.loads(f.RECORD.read_text(encoding="utf-8"))


class FederationRouteComparison(unittest.TestCase):
    def test_committed_record_is_what_the_document_gives(self):
        self.assertEqual(f.RECORD.read_text(encoding="utf-8"), f.render(f.build(MARKDOWN)))
        check = subprocess.run([sys.executable, str(Path(f.__file__)), "--check"], capture_output=True, text=True, check=False)
        self.assertEqual(check.returncode, 0, check.stderr)

    def test_every_table_cell_equals_the_markdown(self):
        # A second, independent reading of the table: each row of the record must be one line of the document.
        table = [line for line in MARKDOWN.split("\n") if line.startswith("| ")]
        header = "| | " + " | ".join(RECORD["routes"]) + " |"
        self.assertIn(header, table)
        for row in RECORD["rows"]:
            self.assertIn("| " + " | ".join([row["label"], *row["cells"]]) + " |", table)
        start = MARKDOWN.index(header)
        comparison = [line for line in MARKDOWN[start:MARKDOWN.index("\n\n", start)].split("\n")[2:]]
        self.assertEqual(len(comparison), len(RECORD["rows"]))
        self.assertEqual(RECORD["routes"], ["Minimal aggregate", "Customer-controlled", "Federated round"])

    def test_required_sentences_are_carried_unchanged(self):
        self.assertIn("Status: " + RECORD["status"], MARKDOWN)
        for phrase in ("a comparison for a decision, not a decision", "No use case has been approved", "the hold in #1250 stands",
                       "external federation stays disabled", "No costs were measured"):
            self.assertIn(phrase, RECORD["status"])
        rows = {row["label"]: row["cells"] for row in RECORD["rows"]}
        self.assertEqual(rows["Smallest group"], ["two, but with two each can subtract its own figure and learn the other's", "one", "three, fixed at the start"])
        self.assertEqual(rows["Privacy guarantee"][2], "none can be claimed today")
        self.assertEqual(rows["Ready in GeFi"][0], "no product flow")
        self.assertEqual(RECORD["payment"], ["Payment for contributions is a separate decision. Activity, data volume and uptime do not show how much a contribution was worth."])
        self.assertIn("the lawful and contractual basis for each institution, confirmed by its own counsel", RECORD["supply"])
        self.assertEqual(RECORD["enforcedIntro"], "All tests use made-up institutions. Database tests run on PostgreSQL.")

    def test_a_changed_cell_changes_the_record(self):
        changed = MARKDOWN.replace("| one |", "| none |", 1)
        self.assertNotEqual(changed, MARKDOWN)
        self.assertNotEqual(f.render(f.build(changed)), f.RECORD.read_text(encoding="utf-8"))
        self.assertNotEqual(f.build(MARKDOWN + "\n")["source"]["sha256"], RECORD["source"]["sha256"])

    def test_a_document_that_lost_its_shape_is_refused(self):
        for broken in (MARKDOWN.replace("Status: ", "State: ", 1), MARKDOWN.replace("| Federated round |", "| Federated round | A fourth route |", 1),
                       MARKDOWN.replace("## What is enforced, and which test shows it", "## Enforced", 1),
                       MARKDOWN.replace("| the same |", "| see above |", 1)):
            with self.assertRaises(f.DocumentError):
                f.build(broken)

    def test_every_named_test_exists_in_the_named_file(self):
        self.assertEqual(f.missing_tests(RECORD), [])
        self.assertEqual({row["testFile"] for row in RECORD["enforced"]}, {"contributions.test.ts", "acceptance.test.ts", "privacy-ledger.test.ts"})
        self.assertEqual(len(RECORD["enforced"]), len(re.findall(r"^\| .* \| .* \| .* \|$", MARKDOWN.split("## What is enforced, and which test shows it")[1].split("## ")[0], re.MULTILINE)) - 1)
        invented = json.loads(json.dumps(RECORD))
        invented["enforced"][0]["tests"][0]["titlePart"] = "a title no test has"
        self.assertEqual(f.missing_tests(invented), ["contributions.test.ts: a title no test has"])
        invented["enforced"][0]["testFile"] = "no-such-file.test.ts"
        self.assertEqual(f.missing_tests(invented), ["no-such-file.test.ts: a title no test has"])


if __name__ == "__main__":
    unittest.main()
