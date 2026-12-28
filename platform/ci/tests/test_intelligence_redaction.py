"""Fixtures for field classification and secret redaction (#1617). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_redaction

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.

Every secret here is a synthetic canary built at runtime from a fixed seed, so no token-shaped literal is stored in the
repository. Each canary has a random core; a test passes only if neither the canary nor its core appears anywhere in
the redacted output, in any sink.
"""
import base64
import json
import random
import sys
import unittest
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import redaction as r  # noqa: E402

R = r.Rule
RNG = random.Random(1617)
ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"


def core(n, alphabet=ALNUM):
    return "".join(RNG.choice(alphabet) for _ in range(n))


def b64url(obj):
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


# name -> (canary, its random core). Prefixes are split so the source holds no complete token shape.
CANARIES = {}
for name, prefix, size, alphabet in [
    ("github_classic", "gh" + "p_", 36, ALNUM), ("github_server", "gh" + "s_", 36, ALNUM),
    ("github_fine", "github" + "_pat_", 60, ALNUM), ("aws", "AK" + "IA", 16, UPPER),
    ("slack", "xo" + "xb-", 30, ALNUM), ("stripe", "sk" + "_live_", 24, ALNUM),
    ("google", "AI" + "za", 35, ALNUM), ("npm", "np" + "m_", 36, ALNUM), ("llm", "sk" + "-ant-", 40, ALNUM),
]:
    c = core(size, alphabet)
    CANARIES[name] = (prefix + c, c)
_jwt_core = core(43)
CANARIES["jwt"] = (b64url({"alg": "HS256"}) + "." + b64url({"sub": "synthetic"}) + "." + _jwt_core, _jwt_core)
_pw = core(20)
CANARIES["url_password"] = (_pw, _pw)
_bearer = core(40)
CANARIES["bearer"] = (_bearer, _bearer)
_assign = core(40)
CANARIES["assignment"] = (_assign, _assign)
_key_body = "\n".join(core(64) for _ in range(4))
CANARIES["private_key"] = ("-----BEGIN " + "RSA PRIVATE KEY-----\n" + _key_body + "\n-----END " + "RSA PRIVATE KEY-----",
                           _key_body.split("\n")[1])
# A known secret with no recognisable shape and low entropy: only the registered literal can catch it.
_literal = "correct horse:" + core(12, "abcdefghijklmnopqrstuvwxyz")
CANARIES["literal"] = (_literal, _literal)

SHA = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
DIGEST = "sha256:" + "c0ffee" * 10 + "abcd"
REPO = "GenerativeFinance/gefi"

POLICY = {
    "schema": R("attribution", "schema"),
    "repository": R("attribution", "repository"),
    "revision": R("attribution", "sha"),
    "run_id": R("attribution", "positive_int"),
    "artifact": R("attribution", "digest"),
    "observed_at": R("attribution", "timestamp"),
    "test": R("public"),
    "message": R("public"),
    "steps[].name": R("public"),
    "steps[].log": R("internal"),
    "steps[].env{}": R("internal"),
    "files[]": R("public"),
    "runner.labels[]": R("public"),
    "runner.token": R("secret"),
    "payload": R("secret"),
}
ATTRIBUTION = {"schema": "gefi.ci-intel.synthetic-step.v1", "repository": REPO, "revision": SHA, "run_id": 4242,
               "artifact": DIGEST, "observed_at": "2026-12-19T14:00:00Z"}


def c(name):
    return CANARIES[name][0]


def seeded_record():
    """One record with a canary in every kind of place: nested values, map keys, logs, file names, secret fields."""
    log = "\n".join([
        "step 1: checkout " + SHA,
        "export GITHUB_TOKEN=" + c("github_classic"),
        "curl -H 'Authorization: Bearer " + c("bearer") + "' https://api.example.invalid",
        "git clone https://ci-bot:" + c("url_password") + "@git.example.invalid/repo.git",
        "aws configured with " + c("aws"),
        c("private_key"),
        "jwt=" + c("jwt"),
        "literal url-encoded " + urllib.parse.quote(c("literal")),
        "literal base64 " + base64.b64encode(c("literal").encode()).decode(),
        "done",
    ])
    return {
        **ATTRIBUTION,
        "test": "test_payment_quote_identity",
        "message": "failed after using " + c("stripe") + " and " + c("google") + "; artifact " + DIGEST,
        "steps": [
            {"name": "install", "log": "npm token " + c("npm"), "env": {"NODE_ENV": "test", c("slack"): "x"}},
            {"name": "run", "log": log, "env": {"DEPLOY_API_KEY": c("assignment"), "NOTE": "plain " + c("llm")}},
        ],
        "files": ["logs/" + c("github_server") + ".log", "reports/" + c("github_fine") + "/python.jsonl"],
        "runner": {"labels": ["ubuntu-24.04", "CF_API_TOKEN=" + c("assignment")], "token": c("literal")},
        "payload": {"nested": {"deeper": [c("github_classic"), {"k": c("aws")}]}},
    }


def all_text(obj):
    return json.dumps(obj, ensure_ascii=False) + json.dumps(obj)


class Leakage(unittest.TestCase):
    def setUp(self):
        self.redactor = r.Redactor(literals=[c("literal")])

    def assert_clean(self, text):
        for name, (canary, secret_core) in CANARIES.items():
            self.assertNotIn(canary, text, name)
            self.assertNotIn(secret_core, text, name)

    def test_zero_canary_leakage_in_every_sink(self):
        for sink in ["persist", "embed", "model"]:
            with self.subTest(sink=sink):
                out = r.redact_record(seeded_record(), POLICY, sink, self.redactor)
                self.assert_clean(all_text(out))

    def test_attribution_is_kept_exactly(self):
        out = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)
        for key, value in ATTRIBUTION.items():
            self.assertEqual(out["record"][key], value)
        self.assertIn(DIGEST, out["record"]["message"], "digests in prose are not mistaken for secrets")
        self.assertIn(SHA, out["record"]["steps"][1]["log"])
        self.assertEqual(out["record"]["test"], "test_payment_quote_identity")
        self.assertEqual(out["contract"], "gefi.ci-intel.redaction.v1")

    def test_markers_name_the_detector_and_nothing_else(self):
        out = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)
        record = out["record"]
        self.assertEqual(record["message"], "failed after using [REDACTED:stripe_key] and [REDACTED:google_api_key];"
                                            " artifact " + DIGEST)
        log = record["steps"][1]["log"]
        for marker in ["GITHUB_TOKEN=[REDACTED:github_token]", "Authorization: [REDACTED:authorization]",
                       "https://[REDACTED:url_userinfo]@git.example.invalid", "[REDACTED:aws_access_key_id]",
                       "[REDACTED:private_key]", "jwt=[REDACTED:jwt]",
                       "literal url-encoded [REDACTED:known_secret]", "literal base64 [REDACTED:known_secret]"]:
            self.assertIn(marker, log)
        self.assertEqual(record["runner"]["token"], "[REDACTED:field]")
        self.assertEqual(record["payload"], "[REDACTED:field]")
        self.assertEqual(record["steps"][1]["env"]["DEPLOY_API_KEY"], "[REDACTED:high_entropy]")
        self.assertEqual(record["runner"]["labels"][1], "CF_API_TOKEN=[REDACTED:credential_assignment]")

    def test_map_keys_are_redacted(self):
        out = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)
        env = out["record"]["steps"][0]["env"]
        self.assertEqual(sorted(env), ["NODE_ENV", "[REDACTED:slack_token]"])
        second = "gh" + "p_" + core(36)
        twins = dict(ATTRIBUTION, steps=[{"env": {c("github_classic"): "1", second: "2", c("npm"): "3"}}])
        policy = dict(POLICY)
        out = r.redact_record(twins, policy, "persist", self.redactor)
        env = out["record"]["steps"][0]["env"]
        self.assertEqual(sorted(env.items()), [("[REDACTED:github_token]", "1"), ("[REDACTED:github_token]_", "2"),
                                               ("[REDACTED:npm_token]", "3")], "redacted keys must not overwrite")

    def test_findings_locate_without_values(self):
        out = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)
        found = {(f["path"], f["detector"]) for f in out["findings"]}
        self.assertIn(("steps[].log", "github_token"), found)
        self.assertIn(("steps[].log", "known_secret"), found)
        self.assertIn(("steps[].env{}<key>", "slack_token"), found)
        self.assertIn(("runner.token", "field"), found)
        self.assertIn(("payload", "field"), found)
        self.assertEqual(set().union(*(f.keys() for f in out["findings"])), {"path", "detector", "count"})
        self.assert_clean(json.dumps(out["findings"]))

    def test_model_sink_withholds_internal_fields(self):
        out = r.redact_record(seeded_record(), POLICY, "model", self.redactor)["record"]
        self.assertEqual(out["steps"][0]["log"], "[WITHHELD:internal]")
        self.assertEqual(out["steps"][0]["env"], "[WITHHELD:internal]")
        self.assertEqual(out["steps"][0]["name"], "install")
        persisted = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)["record"]
        self.assertIn("npm token [REDACTED:npm_token]", persisted["steps"][0]["log"])

    def test_log_redaction_handles_multiline_keys_and_keeps_other_lines(self):
        log = "start\n" + c("private_key") + "\nmiddle " + c("github_classic") + "\nend"
        clean, found = self.redactor.redact_log(log)
        self.assertEqual(clean, "start\n[REDACTED:private_key]\nmiddle [REDACTED:github_token]\nend")
        self.assertEqual(found, {"private_key": 1, "github_token": 1})
        unterminated = "before\n-----BEGIN " + "OPENSSH PRIVATE KEY-----\n" + core(70) + "\n" + core(70)
        clean, _ = self.redactor.redact_log(unterminated)
        self.assertEqual(clean, "before\n[REDACTED:private_key]")

    def test_filenames(self):
        clean, found = self.redactor.redact_filename("logs/" + c("github_server") + "/run " + c("aws") + ".log")
        self.assertEqual(clean, "logs/REDACTED-github_token/run_REDACTED-aws_access_key_id.log")
        self.assertEqual(found, {"github_token": 1, "aws_access_key_id": 1})
        out = r.redact_record(seeded_record(), POLICY, "persist", self.redactor)
        self.assertEqual(out["record"]["files"][0], "logs/[REDACTED:github_token].log")

    def test_no_false_positives_on_ordinary_evidence(self):
        ordinary = ["test_payment_quote_identity failed: expected 12 got 13", "commit " + SHA, DIGEST,
                    "https://github.com/GenerativeFinance/gefi/actions/runs/4242/job/99", "token_count=12",
                    "passwordless login disabled", "ubuntu-24.04", "Bearer", "PYTHONPATH=..:.",
                    "secret_scanning_enabled: true"]
        for text in ordinary:
            with self.subTest(text=text):
                self.assertEqual(self.redactor.redact_text(text), (text, {}))


class FailClosed(unittest.TestCase):
    def setUp(self):
        self.redactor = r.Redactor(literals=[c("literal")])

    def refused(self, record, reason, path=None, policy=POLICY, sink="persist"):
        with self.assertRaises(r.RedactionRefused) as caught:
            r.redact_record(record, policy, sink, self.redactor)
        self.assertEqual(caught.exception.reason, reason)
        if path is not None:
            self.assertEqual(caught.exception.path, path)
        for canary, secret_core in CANARIES.values():
            self.assertNotIn(secret_core, str(caught.exception))
        return caught.exception

    def test_unclassified_fields_are_refused(self):
        self.refused(dict(ATTRIBUTION, new_field="x"), "unclassified_field", "<undeclared-key>")
        self.refused(dict(ATTRIBUTION, runner={"labels": [], "hostname": "x"}), "unclassified_field",
                     "runner.<undeclared-key>")
        self.refused(dict(ATTRIBUTION, steps=[{"name": "x", "exit": 1}]), "unclassified_field",
                     "steps[].<undeclared-key>")
        self.refused(dict(ATTRIBUTION, test={"nested": 1}), "unclassified_field", "test.<undeclared-key>")
        # A scalar where only a container is declared has no class of its own.
        self.refused(dict(ATTRIBUTION, runner="plain"), "unclassified_field", "runner")
        self.refused(dict(ATTRIBUTION, steps=["plain"]), "unclassified_field", "steps[]")

    def test_an_undeclared_key_that_is_a_secret_is_not_echoed(self):
        self.refused(dict(ATTRIBUTION, **{c("github_classic"): 1}), "unclassified_field", "<undeclared-key>")
        self.refused(dict(ATTRIBUTION, **{"a b": 1}), "unclassified_field", "<undeclared-key>")
        self.refused(dict(ATTRIBUTION, syntheticCanary=1), "unclassified_field", "<undeclared-key>")

    def test_attribution_must_match_its_format(self):
        self.refused(dict(ATTRIBUTION, revision=c("github_classic")), "attribution_invalid", "revision")
        self.refused(dict(ATTRIBUTION, revision=SHA.upper()), "attribution_invalid", "revision")
        # A trailing newline would pass a `$`-anchored pattern; formats are anchored with `\Z`.
        self.refused(dict(ATTRIBUTION, revision=SHA + "\n"), "attribution_invalid", "revision")
        self.refused(dict(ATTRIBUTION, repository=REPO + "\n"), "attribution_invalid", "repository")
        self.refused(dict(ATTRIBUTION, observed_at="2026-12-19T14:00:00Z\n"), "attribution_invalid", "observed_at")
        self.refused(dict(ATTRIBUTION, run_id=True), "attribution_invalid", "run_id")
        self.refused(dict(ATTRIBUTION, run_id=0), "attribution_invalid", "run_id")
        self.refused(dict(ATTRIBUTION, artifact="sha256:xyz"), "attribution_invalid", "artifact")
        self.refused(dict(ATTRIBUTION, repository="a/b/c"), "attribution_invalid", "repository")
        self.refused(dict(ATTRIBUTION, observed_at="2026-12-19 14:00"), "attribution_invalid", "observed_at")

    def test_residual_secret_is_refused_not_returned(self):
        class Leaky(r.Redactor):
            def redact_text(self, text):
                return text, {}
        with self.assertRaises(r.RedactionRefused) as caught:
            r.redact_record(dict(ATTRIBUTION, message=c("github_classic")), POLICY, "persist", Leaky())
        self.assertEqual(caught.exception.reason, "residual_secret")

    def test_policy_sink_literal_and_type_validation(self):
        for bad in [{}, {"a": "public"}, {"a b": R("public")}, {"a..b": R("public")}]:
            with self.subTest(policy=bad):
                self.refused(dict(ATTRIBUTION), "policy_invalid", policy=bad)
        for args in [("nope",), ("attribution",), ("public", "sha"), ("attribution", "uuid")]:
            with self.subTest(rule=args), self.assertRaises(r.RedactionRefused) as caught:
                R(*args)
            self.assertEqual(caught.exception.reason, "policy_invalid")
        self.refused(dict(ATTRIBUTION), "sink_invalid", sink="disk")
        self.refused(dict(ATTRIBUTION, message=b"bytes"), "value_type_refused", "message")
        with self.assertRaises(r.RedactionRefused) as caught:
            r.Redactor(literals=["short"])
        self.assertEqual(caught.exception.reason, "literal_invalid")


if __name__ == "__main__":
    unittest.main()
