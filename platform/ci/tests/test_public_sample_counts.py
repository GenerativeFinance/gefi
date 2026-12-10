"""#328/#78: federation participation counts on the legacy dashboard and email preview are sample fixtures.

Status of what this test compares, kept explicit:
- The dashboard's federation rounds and Shapley shares are hard-coded constants in `assets/js/dashboard.js`
  (`FED_P`, `FED_ROUNDS`). The page has no network source for them.
- The federation-notice email repeats round 148 of those constants: the same 5-of-5 cohort and the same
  27% share for the participant shown. It is the same sample fixture, not a second observation.
- No measured federation round exists in this repository. The only counted aggregate is the single-process
  research fixture (#78, `services/secure-aggregation/READINESS.md`), which has no lenders or cohort.

So copy may present these counts as sample or preview values, never as measured, live or production
runtime evidence. The checks read files as text; they build nothing and make no network calls.
"""
import html
import json
from pathlib import Path
import re
import unittest

REPO = Path(__file__).resolve().parents[3]
DASHBOARD_JS = "assets/js/dashboard.js"
EMAILS = ("assets/email/federation-notice.txt", "assets/email/federation-notice.html")
SURFACES = ("dashboard.md", "emails.md", *EMAILS)

NETWORK_SOURCE = re.compile(r"\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon")
RUNTIME_CLAIM = re.compile(
    r"\b(?:measured|observed|verified|production|real[- ]world)\s+"
    r"(?:round|rounds|participation|participants|cohort|lenders|runtime|federation)\b"
    r"|\b(?:live|real[- ]time)\s+(?:round|rounds|participation|participants|cohort|lenders|federation)\b",
    re.I,
)


def read(name):
    return (REPO / name).read_text(encoding="utf-8")


def plain(text):
    text = re.sub(r"<!--.*?-->", " ", text, flags=re.S)
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def runtime_claims(text):
    return [match.group(0) for match in RUNTIME_CLAIM.finditer(plain(text))]


def js_array(source, name):
    """The literal array assigned to `var NAME`, read as JSON after quoting its keys."""
    body = re.search(rf"var {name} = (\[.*?\]);", source, re.S)
    if body is None:
        raise AssertionError(f"{name} not found in {DASHBOARD_JS}")
    return json.loads(re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', body.group(1)))


class SampleSourceTests(unittest.TestCase):
    def setUp(self):
        self.source = read(DASHBOARD_JS)
        self.participants = js_array(self.source, "FED_P")
        self.rounds = js_array(self.source, "FED_ROUNDS")

    def test_dashboard_counts_come_from_static_constants(self):
        self.assertIsNone(NETWORK_SOURCE.search(self.source))
        self.assertEqual(len(self.participants), 5)
        self.assertEqual([r["n"] for r in self.rounds], [148, 147, 146, 145, 144])

    def test_email_repeats_the_dashboard_sample_round(self):
        latest = self.rounds[0]
        cohort = f"{len(latest['parts'])} of {len(self.participants)} lenders"
        share = f"{round(self.participants[0]['shapley'] * 100)}%"
        for name in EMAILS:
            with self.subTest(surface=name):
                text = plain(read(name))
                self.assertIn(f"#{latest['n']}", text)
                self.assertIn(cohort, text)
                self.assertIn(share, text)

    def test_email_preview_page_labels_figures_as_samples(self):
        page = read("emails.md")
        self.assertIn("All figures are sample fixtures, not live data.", plain(page))
        self.assertIn("/assets/email/federation-notice.html", page)
        self.assertRegex(page, re.compile(r"^robots: noindex$", re.M))

    def test_dashboard_page_is_a_preview(self):
        page = read("dashboard.md")
        self.assertRegex(page, re.compile(r"^title: Dashboard preview$", re.M))
        self.assertRegex(page, re.compile(r"^sitemap: false$", re.M))

    def test_participant_node_status_is_labelled_as_a_sample(self):
        # The participant view's node card is fixed copy; it must not read as a connected agent.
        self.assertNotIn('"Node agent — connected"', self.source)
        self.assertIn('"Node agent — sample status"', self.source)
        self.assertIn('["Last heartbeat", "42s ago (sample)"]', self.source)
        self.assertIn("no node agent is connected", plain(read("dashboard.md")))
        # No hardware attestation exists (proof-profile: "Unsupported"); no reward method or payout (#90).
        self.assertNotIn('"AWS Nitro — attested"', self.source)
        self.assertIn('"AWS Nitro — sample, not attested"', self.source)
        self.assertIn("no payout has been made", plain(read("dashboard.md")))

    def test_federation_runtime_features_are_not_claimed(self):
        # #78 READINESS.md: aggregation is refused (503) and no revocation/re-train path exists.
        retired = ("Aggregation runs on", "Revocation in one click", "trigger a re-train",
                   "datasets that never leave their institution")
        for name in ("features.md", "partnerships.md"):
            text = plain(read(name))
            for phrase in retired:
                with self.subTest(surface=name, phrase=phrase):
                    self.assertNotIn(phrase, text)
        self.assertIn("Aggregation is not available yet.", plain(read("features.md")))
        self.assertIn("planned, not implemented", plain(read("partnerships.md")))

    def test_surfaces_do_not_present_counts_as_runtime_evidence(self):
        for name in (*SURFACES, DASHBOARD_JS):
            with self.subTest(surface=name):
                self.assertEqual(runtime_claims(read(name)), [])


class CheckerControls(unittest.TestCase):
    PERMITTED = (
        "All figures are sample fixtures, not live data.",
        "Sample round #148: 5 of 5 sample lenders.",
        "The research fixture counts one single-process aggregate; it has no lenders or cohort.",
        "No orders are placed, no live results are shown, and every export is stamped simulated.",
    )
    REJECTED = (
        "Measured participation: 5 of 5 lenders in round #148.",
        "Live cohort of 14 lenders this morning.",
        "Production rounds aggregate 5 of 5 lenders.",
        "Real-time federation status across all participants.",
    )

    def test_permitted_sample_wording_passes(self):
        for text in self.PERMITTED:
            with self.subTest(text=text):
                self.assertEqual(runtime_claims(text), [])

    def test_runtime_wording_is_rejected(self):
        for text in self.REJECTED:
            with self.subTest(text=text):
                self.assertNotEqual(runtime_claims(text), [])

    def test_network_source_is_detected(self):
        self.assertIsNotNone(NETWORK_SOURCE.search('fetch("/api/rounds")'))


if __name__ == "__main__":
    unittest.main()
