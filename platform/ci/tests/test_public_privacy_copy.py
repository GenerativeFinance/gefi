"""#64: legacy public pages and the federation email stay aligned with the API's epsilon labels.

Status of what this test compares, kept explicit:
- The API labels are read from source (`apps/api/src/index.ts`, `LEGACY_ACCOUNTING`). They describe the
  synthetic/legacy round path: a per-model reservation counter, with differential privacy not established.
  Nothing here is a measured privacy result.
- The epsilon figure in the email (0.8) is illustrative example copy, not a measured or accounted value.
- The single-process aggregate fixture (#78) is research scope: a synthetic reference run, not a measured
  deployment. Copy may describe it as such; the positive controls below keep that wording permitted.

The checks read the repository's root Jekyll pages and email assets as text; they build nothing and make
no network calls.
"""
import html
from pathlib import Path
import re
import unittest

REPO = Path(__file__).resolve().parents[3]
API_SOURCE = REPO / "platform/apps/api/src/index.ts"

# Surfaces that describe the epsilon a round reserves. Each must name the counter and say that
# differential privacy is not established, matching the API's legacy labels.
SURFACES = (
    "features.md",
    "partnerships.md",
    "dashboard.md",
    "assets/email/federation-notice.txt",
    "assets/email/federation-notice.html",
)
# Surfaces whose copy mentions epsilon but where the counter is described elsewhere on the page.
COUNTER_NAMED = ("features.md", "partnerships.md", "assets/email/federation-notice.txt",
                 "assets/email/federation-notice.html")

NEGATION = re.compile(r"\b(?:not|no|never|unavailable|without)\b", re.I)
DP_MENTION = re.compile(r"\bdifferential[- ]privacy\b|\bDP\b")
OVERCLAIMS = (
    re.compile(r"\bdifferentially[- ]private\b", re.I),
    re.compile(r"\bdifferential[- ]privacy budgets?\b", re.I),
    re.compile(r"\bprivacy budgets? (?:spent|consumed|remaining|used)\b", re.I),
    re.compile(r"\(\s*(?:ε|epsilon)\s*,\s*(?:δ|delta)\s*\)", re.I),
    re.compile(r"\b(?:provably|formally|guaranteed) private\b", re.I),
    re.compile(r"\bmeasured (?:ε|epsilon)\b", re.I),
)
NOT_ESTABLISHED = re.compile(
    r"not established|no differential-privacy guarantee is established|not a DP guarantee", re.I)


def plain(text):
    """Visible text: tags and HTML comments dropped, entities decoded, whitespace collapsed."""
    text = re.sub(r"<!--.*?-->", " ", text, flags=re.S)
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def sentences(text):
    return [part.strip() for part in re.split(r"(?<=[.;!?])\s+|\n", text) if part.strip()]


def overclaims(text):
    """Phrases that would claim more than the API's labels establish."""
    text = plain(text)
    found = [match.group(0) for pattern in OVERCLAIMS for match in pattern.finditer(text)]
    found += [sentence for sentence in sentences(text)
              if DP_MENTION.search(sentence) and not NEGATION.search(sentence)]
    return found


def api_labels():
    source = API_SOURCE.read_text(encoding="utf-8")
    block = re.search(r"const LEGACY_ACCOUNTING = \{(.*?)\} as const;", source, re.S)
    if block is None:
        raise AssertionError("LEGACY_ACCOUNTING not found in apps/api/src/index.ts")
    return dict(re.findall(r'^\s*(status|differentialPrivacy): "([^"]+)"', block.group(1), re.M))


class ApiLabelTests(unittest.TestCase):
    def test_copy_rules_match_the_api_labels(self):
        # The copy rules below encode these two labels; a relabel must revisit them.
        self.assertEqual(api_labels(), {"status": "legacy_reservation_counter",
                                        "differentialPrivacy": "not_established"})


class SurfaceTests(unittest.TestCase):
    def read(self, name):
        return (REPO / name).read_text(encoding="utf-8")

    def test_surfaces_make_no_overclaim(self):
        for name in SURFACES:
            with self.subTest(surface=name):
                self.assertEqual(overclaims(self.read(name)), [])

    def test_surfaces_state_differential_privacy_is_not_established(self):
        for name in SURFACES:
            with self.subTest(surface=name):
                self.assertRegex(plain(self.read(name)), NOT_ESTABLISHED)

    def test_epsilon_is_named_as_a_counter(self):
        for name in COUNTER_NAMED:
            with self.subTest(surface=name):
                text = plain(self.read(name))
                self.assertRegex(text, re.compile(r"\b(?:epsilon|ε)\b", re.I))
                self.assertRegex(text, re.compile(r"\bcounter\b", re.I))

    def test_example_epsilon_values_carry_the_counter_label(self):
        # An epsilon figure in copy is example output; it must not read as an accounted DP spend.
        for name in SURFACES:
            for sentence in sentences(plain(self.read(name))):
                if re.search(r"(?:ε|epsilon)\b[^.;]{0,30}\d", sentence, re.I):
                    with self.subTest(surface=name, sentence=sentence):
                        self.assertRegex(sentence, re.compile(r"\bcounter\b", re.I))


class CheckerControls(unittest.TestCase):
    """The checker must accept permitted research-scope wording and reject the copy #64 replaced."""

    PERMITTED = (
        "A single-process research fixture checks a protected scalar aggregate against a synthetic "
        "reference; it is a fixture, not a measured deployment result.",
        "Differential-privacy accounting is research scope and is not established yet.",
        "The protected-scope accountant is research work; no differential-privacy guarantee is "
        "established for ordinary rounds.",
        "Epsilon reserved: 0.8 (counter, not a DP guarantee)",
        "Raw rows never leave your node; only gradient updates are pooled.",
    )
    REPLACED = (
        "Differential privacy budgets are tracked per dataset and surfaced in the dashboard.",
        "Differential-privacy budgets per dataset, surfaced in the dashboard.",
        "Borrower-level data never left your environment; only the differentially-private "
        "gradients were pooled.",
        "<td>Privacy budget spent</td><td>&epsilon; 0.8</td>",
        "Each round is protected with (ε, δ) accounting.",
        "Rounds use differential privacy end to end.",
    )

    def test_permitted_research_scope_wording_passes(self):
        for text in self.PERMITTED:
            with self.subTest(text=text):
                self.assertEqual(overclaims(text), [])

    def test_replaced_wording_is_rejected(self):
        for text in self.REPLACED:
            with self.subTest(text=text):
                self.assertNotEqual(overclaims(text), [])


if __name__ == "__main__":
    unittest.main()
