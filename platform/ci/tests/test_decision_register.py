"""The decision register keeps one status vocabulary and never turns a default into an answer (Refs #1291).

Reads `platform/docs/architecture/decisions.md` only. It checks the register's own rules:
every row of the research-plan tables (#1254 to #1258) has a decider, a default date, a status
from the closed list and an evidence key that section 1 defines; a row is
"default applied, not decided" only on or after its default date, and only with the
#1250 entry named; and a #1254 to #1258 row reads "answered" only with a link to a comment on its
own issue, and only when section 1 no longer lists that issue as having no owner answer. When
the decider is the owner with counsel, an answered row also states whether counsel reviewed it.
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


def unanswered_issues(evidence_section):
    """The issues section 1 lists as having no owner answer. A comment alone does not remove one."""
    m = re.search(r"\| E-1254 to E-1258 \|[^\n]*?No owner answer on ((?:#\d+(?:, )?)+)\.", evidence_section)
    return set(re.findall(r"\d+", m.group(1))) if m else set()


def answer_problem(row, cells, unanswered):
    """Why an "answered" research-plan row is not supported, or None."""
    issue = row[:4]
    if issue in unanswered:
        return f"{row}: section 1 lists #{issue} as having no owner answer"
    if not re.search(rf"/issues/{issue}#issuecomment-\d+", " ".join(cells)):
        return f"{row}: an answered row must link the comment on #{issue} that answers it"
    return None


def counsel_problem(row, decider, status):
    """Why an answered row that needs counsel hides where that review stands, or None."""
    if "counsel" not in decider.lower() or status_of(status) != "answered":
        return None
    if re.search(r"counsel review is outstanding|counsel reviewed it on \d{1,2} \w+ \d{4}", status, re.I):
        return None
    return f"{row}: the decider includes counsel, so the status must say whether counsel reviewed the answer"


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

    def test_an_answered_plan_row_links_its_answer(self):
        unanswered = unanswered_issues(self.evidence_section)
        answered = set()
        for header, cells in self.plan_rows():
            row = row_id(cells[0])
            if status_of(self.col(header, cells, "Status")) == "answered":
                answered.add(row[:4])
                with self.subTest(row=row):
                    self.assertIsNone(answer_problem(row, cells, unanswered))
        self.assertEqual(unanswered | answered, set(PLAN_ROWS),
                         "each issue is either listed in section 1 as having no owner answer or has an answered row")

    def test_answer_rule_refuses_an_unlinked_or_unlisted_answer(self):
        link = "https://github.com/GenerativeFinance/gefi/issues/{}#issuecomment-1"
        self.assertEqual(unanswered_issues("| E-1254 to E-1258 | read | No owner answer on #1254, #1257. #1258 has one. |"),
                         {"1254", "1257"})
        self.assertIn("no owner answer", answer_problem("1254-1", [link.format(1254)], {"1254"}))
        self.assertIn("must link", answer_problem("1254-1", ["answered"], set()))
        self.assertIn("must link", answer_problem("1254-1", [link.format(1250)], set()))
        self.assertIsNone(answer_problem("1254-1", [link.format(1254)], set()))

    def test_an_answer_that_needs_counsel_says_where_that_review_stands(self):
        for header, cells in self.plan_rows():
            with self.subTest(row=row_id(cells[0])):
                self.assertIsNone(counsel_problem(row_id(cells[0]), self.col(header, cells, "Decider"),
                                                  self.col(header, cells, "Status")))
        self.assertIn("counsel", counsel_problem("1257-1", "Owner with counsel", "**answered** 23 Dec 2026: as proposed"))
        self.assertIsNone(counsel_problem("1257-1", "Owner with counsel", "**answered**: as proposed. **Counsel review is outstanding**"))
        self.assertIsNone(counsel_problem("1257-1", "Owner with counsel", "**answered**. Counsel reviewed it on 4 Jan 2027"))
        self.assertIsNone(counsel_problem("1257-3", "Owner with counsel", "open"))
        self.assertIsNone(counsel_problem("1258-1", "Owner", "**answered** 23 Dec 2026"))

    def test_the_decision_request_asks_for_exactly_the_open_rows(self):
        text = (REGISTER.parent / "decision-request-2026-12-23.md").read_text(encoding="utf-8")
        asked = [cells[0] for header, cells in tables(text) if "Proposed default" in header]
        open_rows = [row_id(cells[0]) for header, cells in self.plan_rows()
                     if status_of(self.col(header, cells, "Status")) not in ("answered", "superseded")]
        self.assertEqual(sorted(asked), sorted(open_rows))

    def test_rule_detects_an_early_default(self):
        # Negative control: a row defaulted before its date must be caught by the date rule.
        self.assertGreater(first_date("29 Dec 2026"), first_date("15 Dec 2026"))
        self.assertEqual(status_of("**default applied, not decided** (from 15 Dec 2026)"),
                         "default applied, not decided")
        self.assertIsNone(status_of("decided by default"))


if __name__ == "__main__":
    unittest.main()
