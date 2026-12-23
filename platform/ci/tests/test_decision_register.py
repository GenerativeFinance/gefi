"""The decision register keeps one status vocabulary and never turns a default into an answer (Refs #1291).

Reads `platform/docs/architecture/decisions.md` only. It checks the register's own rules:
every row of the research-plan tables (#1254 to #1258) has a decider, a default date, a status
from the closed list and an evidence key that section 1 defines; a row is
"default applied, not decided" only on or after its default date, and only with the
#1250 entry named; and a #1254 to #1258 row reads "answered" only when an evidence entry it cites links
a comment on that row's own issue.
"""
from datetime import date
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
REGISTER = ROOT / "docs/architecture/decisions.md"

STATUSES = ("open", "answered", "default applied, not decided", "superseded")
MONTHS = {m: i + 1 for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}
# Rows per issue as filed on 14 December 2026: #1254 six, #1255 seven + four + three, #1256 nine,
# #1257 six, #1258 nine.
PLAN_ROWS = {"1254": 6, "1255": 14, "1256": 9, "1257": 6, "1258": 9}


def tables(text):
    """Yield (header cells, row cells) for every Markdown table row."""
    header = None
    for line in text.splitlines():
        if not line.startswith("|"):
            header = None
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r"-+", c) for c in cells if c):
            continue
        if header is None:
            header = cells
            continue
        yield header, cells


def row_id(cell):
    m = re.match(r"\[?([0-9A-Z][0-9A-Za-z-]*)\]?", cell)
    return m.group(1) if m else cell


def status_of(cell):
    plain = cell.replace("*", "").strip()
    for status in sorted(STATUSES, key=len, reverse=True):
        if plain == status or (plain.startswith(status) and not plain[len(status)].isalnum()):
            return status
    return None


def first_date(cell):
    m = re.search(r"(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{4})", cell)
    return date(int(m.group(3)), MONTHS[m.group(2)], int(m.group(1))) if m else None


class DecisionRegisterTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = REGISTER.read_text(encoding="utf-8")
        snap = re.search(r"^Snapshot: (\d{1,2} \w+ \d{4})", cls.text, re.M)
        cls.snapshot = first_date(snap.group(1).replace("December", "Dec")) if snap else None
        evidence = cls.text.split("## 1. Evidence", 1)
        cls.evidence_section = evidence[1].split("\n## ", 1)[0] if len(evidence) == 2 else ""
        cls.evidence_keys = set()
        for header, cells in tables(cls.evidence_section):
            span = re.fullmatch(r"E-(\d+) to E-(\d+)", cells[0])
            if span:
                cls.evidence_keys |= {f"E-{n}" for n in range(int(span.group(1)), int(span.group(2)) + 1)}
            else:
                cls.evidence_keys.add(cells[0])
        cls.rows = [(h, c) for h, c in tables(cls.text) if h and h[0] == "Row"]

    def plan_rows(self):
        return [(h, c) for h, c in self.rows if re.match(r"125[4-8]-", row_id(c[0]))]

    def col(self, header, cells, name):
        self.assertIn(name, header, f"{row_id(cells[0])}: no {name!r} column")
        return cells[header.index(name)]

    def test_snapshot_date_is_stated(self):
        self.assertIsNotNone(self.snapshot, "the register states no 'Snapshot:' date")

    def test_every_plan_question_has_one_row(self):
        counts = {}
        for _, cells in self.plan_rows():
            counts[row_id(cells[0])[:4]] = counts.get(row_id(cells[0])[:4], 0) + 1
        self.assertEqual(counts, PLAN_ROWS)

    def test_every_row_has_a_status_from_the_closed_list(self):
        for header, cells in self.rows:
            with self.subTest(row=row_id(cells[0])):
                self.assertIsNotNone(status_of(self.col(header, cells, "Status")),
                                     f"status {self.col(header, cells, 'Status')!r} is not one of {STATUSES}")

    def test_every_plan_row_names_decider_default_date_and_evidence(self):
        for header, cells in self.plan_rows():
            with self.subTest(row=row_id(cells[0])):
                self.assertTrue(self.col(header, cells, "Decider"))
                self.assertIsNotNone(first_date(self.col(header, cells, "Default from")))
                keys = re.findall(r"E-[0-9A-Z]+", self.col(header, cells, "Evidence"))
                self.assertTrue(keys, "no evidence key")
                for key in keys:
                    self.assertIn(key, self.evidence_keys, f"evidence key {key} is not defined in section 1")

    def test_a_default_is_applied_only_on_or_after_its_date(self):
        for header, cells in self.rows:
            if status_of(self.col(header, cells, "Status")) != "default applied, not decided":
                continue
            with self.subTest(row=row_id(cells[0])):
                default_from = first_date(self.col(header, cells, "Default from"))
                self.assertIsNotNone(default_from)
                self.assertLessEqual(default_from, self.snapshot)
                self.assertIn("E-1250", self.col(header, cells, "Evidence"),
                              "an applied default must cite the #1250 entry")

    def answer_is_evidenced(self, row, evidence_cell):
        """An answered row cites a section 1 entry that links a comment on the row's own issue."""
        cited = set(re.findall(r"E-[0-9A-Z]+", evidence_cell))
        link = rf"/issues/{row[:4]}#issuecomment-\d+"
        return any(cells[0] in cited and re.search(link, " ".join(cells[1:]))
                   for _, cells in tables(self.evidence_section))

    def test_every_answered_plan_row_links_the_answer_on_its_own_issue(self):
        for header, cells in self.plan_rows():
            if status_of(self.col(header, cells, "Status")) != "answered":
                continue
            with self.subTest(row=row_id(cells[0])):
                self.assertTrue(self.answer_is_evidenced(row_id(cells[0]), self.col(header, cells, "Evidence")),
                                "answered without an evidence entry linking a comment on its issue")

    def test_rule_detects_an_answer_without_its_comment(self):
        # Negative controls: the 15 December reading (no comments), another issue's comment, and no key.
        self.assertTrue(self.answer_is_evidenced("1256-2", "E-1256A, E-ADR2"))
        self.assertFalse(self.answer_is_evidenced("1256-1", "E-1256, E-ADR2"))
        self.assertFalse(self.answer_is_evidenced("1254-1", "E-1256A"))
        self.assertFalse(self.answer_is_evidenced("1256-2", ""))

    def test_rule_detects_an_early_default(self):
        # Negative control: a row defaulted before its date must be caught by the date rule.
        self.assertGreater(first_date("29 Dec 2026"), first_date("15 Dec 2026"))
        self.assertEqual(status_of("**default applied, not decided** (from 15 Dec 2026)"),
                         "default applied, not decided")
        self.assertIsNone(status_of("decided by default"))


if __name__ == "__main__":
    unittest.main()
