"""Fixtures for the trusted collector controls (#1614). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_collector

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.

No network, token or secret is used: the transport is a recording fake and the token is a dummy string.
"""
import hashlib
import io
import stat
import sys
import unittest
import warnings
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import collector as c  # noqa: E402

REPO = "GenerativeFinance/gefi"
HEAD = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
OTHER = "49803a8932c1f57b92a8af2047cb36ede35c4fba"
RUN = 4242
NAME = "ci-intelligence"
TOKEN = "dummy-token-not-a-secret"
BLOB = "https://productionresultssa7.blob.core.windows.net/actions-results/a/b.zip?sig=redacted"
FIXED = (2026, 12, 19, 0, 0, 0)


def archive(members, *, symlink=None, raw=None):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as handle:
        for name, body in members.items():
            info = zipfile.ZipInfo(name, FIXED)
            info.compress_type = zipfile.ZIP_DEFLATED
            handle.writestr(info, body)
        if symlink:
            info = zipfile.ZipInfo(symlink, FIXED)
            info.external_attr = (stat.S_IFLNK | 0o777) << 16
            handle.writestr(info, "../../etc/passwd")
    data = buffer.getvalue()
    return raw(data) if raw else data


GOOD = archive({"lanes/python.json": '{"lane": "python", "status": "passed"}',
                "events.jsonl": '{"a": 1}\n{"a": 2}\n'})


def metadata(data=GOOD, **override):
    value = {"id": 77, "name": NAME, "size_in_bytes": len(data), "expired": False,
             "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
             "archive_download_url": f"https://api.github.com/repos/{REPO}/actions/artifacts/77/zip",
             "workflow_run": {"id": RUN, "head_sha": HEAD}}
    value.update(override)
    return value


class Fake:
    """Serves `api.github.com` with a redirect to `target`, then `target` with `body`; records every request."""

    def __init__(self, body=GOOD, target=BLOB, chain=None, status=200, headers=None):
        self.calls, self.body, self.status, self.headers = [], body, status, headers or {}
        self.chain = chain if chain is not None else [target]

    def __call__(self, url, headers):
        self.calls.append((url, dict(headers)))
        hop = len(self.calls) - 1
        if hop < len(self.chain):
            return c.Response(302, {"Location": self.chain[hop]}, [])
        return c.Response(self.status, self.headers, [self.body[i:i + 7] for i in range(0, len(self.body), 7)])


HOSTS = ("pipelines.actions.githubusercontent.com", "productionresultssa7.blob.core.windows.net")
POLICY = c.Policy(REPO, download_hosts=HOSTS)
EXPECTED = c.Expected(HEAD, str(RUN), NAME)


def run(meta=None, fake=None, ledger=None, policy=POLICY, expected=EXPECTED):
    fake = fake or Fake()
    return c.collect(meta or metadata(), policy, expected, fake, ledger or c.Ledger(), TOKEN), fake


class Positive(unittest.TestCase):
    def test_collects_bound_artifact_and_summarises_members(self):
        result, fake = run()
        self.assertEqual(result["status"], "collected", result)
        self.assertEqual(result["contract"], "gefi.ci-intel.collected-artifact.v2")
        self.assertEqual(result["hosts"], ["api.github.com", "productionresultssa7.blob.core.windows.net"])
        self.assertEqual([(e["name"], e["kind"], e["records"]) for e in result["entries"]],
                         [("events.jsonl", "jsonl", 2), ("lanes/python.json", "json", 1)])
        self.assertEqual(result["entries"][1]["sha256"],
                         hashlib.sha256(b'{"lane": "python", "status": "passed"}').hexdigest())
        self.assertEqual(result["observed_sha256"], hashlib.sha256(GOOD).hexdigest())
        self.assertEqual(len(fake.calls), 2)

    def test_signed_download_url_is_not_recorded(self):
        result, _ = run()
        self.assertNotIn("sig=", repr(result))


class CredentialIsolation(unittest.TestCase):
    def test_token_only_on_first_request_to_api(self):
        _, fake = run()
        (first_url, first), (second_url, second) = fake.calls
        self.assertTrue(first_url.startswith("https://api.github.com/"))
        self.assertEqual(first["Authorization"], f"Bearer {TOKEN}")
        self.assertNotIn("Authorization", second)
        self.assertNotIn(TOKEN, repr(second))

    def test_redirect_back_to_api_host_does_not_get_token(self):
        back = f"https://api.github.com/repos/{REPO}/actions/artifacts/77/zip"
        result, fake = run(fake=Fake(chain=[BLOB, back]))
        # Back on api.github.com after the first hop is not an allowed download host.
        self.assertEqual((result["status"], result["reason"]), ("refused", "url_host_refused"))
        self.assertTrue(all("Authorization" not in headers for _, headers in fake.calls[1:]))

    def test_token_never_appears_in_any_result(self):
        for fake in (Fake(), Fake(target="https://evil.example/x"), Fake(status=500)):
            result, _ = run(fake=fake)
            self.assertNotIn(TOKEN, repr(result))

    def test_refusal_excludes_untrusted_metadata_redirect_and_member_labels(self):
        data = archive({f"{TOKEN}.txt": "{}"})
        cases = (
            (metadata(workflow_run={"id": RUN, "head_sha": TOKEN}), Fake(), "stale_revision"),
            (metadata(), Fake(target=f"https://{TOKEN}.example/artifact.zip"), "url_host_refused"),
            (metadata(data), Fake(body=data), "entry_type_refused"),
        )
        for meta, fake, reason in cases:
            with self.subTest(reason=reason):
                result, _ = run(meta=meta, fake=fake)
                self.assertEqual(result["reason"], reason)
                self.assertNotIn(TOKEN, repr(result))


class Redirects(unittest.TestCase):
    def refused(self, target, reason):
        result, fake = run(fake=Fake(target=target))
        self.assertEqual((result["status"], result["reason"]), ("refused", reason), result)
        self.assertEqual(len(fake.calls), 1, "the refused hop must not be requested")

    def test_refuses_unlisted_host(self):
        self.refused("https://evil.example/a.zip", "url_host_refused")

    def test_refuses_lookalike_host(self):
        self.refused("https://productionresultssa7.blob.core.windows.net.evil.example/a.zip", "url_host_refused")
        self.refused("https://evilproductionresultssa7.blob.core.windows.net/a.zip", "url_host_refused")

    def test_refuses_http_downgrade(self):
        self.refused("http://productionresultssa7.blob.core.windows.net/a.zip", "url_scheme_refused")

    def test_refuses_userinfo(self):
        self.refused("https://user@productionresultssa7.blob.core.windows.net/a.zip", "url_userinfo_refused")

    def test_refuses_non_default_port(self):
        self.refused("https://productionresultssa7.blob.core.windows.net:8443/a.zip", "url_port_refused")

    def test_refuses_ip_literals(self):
        self.refused("https://169.254.169.254/latest/meta-data", "url_ip_literal_refused")
        self.refused("https://[::1]/a.zip", "url_ip_literal_refused")

    def test_refuses_file_scheme(self):
        self.refused("file:///etc/passwd", "url_scheme_refused")

    def test_relative_location_resolves_against_api_and_is_refused(self):
        self.refused("/elsewhere", "url_host_refused")

    def test_redirect_limit(self):
        chain = ["https://pipelines.actions.githubusercontent.com/1"] * 4
        result, fake = run(fake=Fake(chain=chain))
        self.assertEqual(result["reason"], "too_many_redirects")
        self.assertEqual(len(fake.calls), 4)  # the first request plus max_redirects (3) hops

    def test_redirect_without_location(self):
        def transport(url, headers):
            return c.Response(302, {}, [])
        result = c.collect(metadata(), POLICY, EXPECTED, transport, c.Ledger(), TOKEN)
        self.assertEqual(result["reason"], "redirect_without_location")

    def test_malformed_location_is_refused_before_transport(self):
        for location in ("https://[invalid/path", BLOB + "\n"):
            with self.subTest(location=location):
                self.refused(location, "redirect_invalid")

    def test_non_success_status_is_refused(self):
        result, _ = run(fake=Fake(status=404))
        self.assertEqual((result["status"], result["reason"], result["detail"]), ("refused", "http_status", "404"))


class Binding(unittest.TestCase):
    def refused(self, reason, **override):
        fake = Fake()
        result, _ = run(meta=metadata(**override), fake=fake)
        self.assertEqual((result["status"], result["reason"]), ("refused", reason), result)
        self.assertEqual(fake.calls, [], "metadata refusals happen before any request")
        self.assertEqual(result["entries"], [])

    def test_stale_revision(self):
        self.refused("stale_revision", workflow_run={"id": RUN, "head_sha": OTHER})

    def test_other_run(self):
        self.refused("run_mismatch", workflow_run={"id": RUN + 1, "head_sha": HEAD})

    def test_missing_digest_is_not_success(self):
        self.refused("digest_missing", digest=None)
        self.refused("digest_missing", digest="")

    def test_malformed_digest(self):
        self.refused("digest_malformed", digest="md5:abc")
        self.refused("digest_malformed", digest="sha256:" + "A" * 64)
        self.refused("digest_malformed", digest=metadata()["digest"] + "\n")

    def test_expired_or_unknown_expiry(self):
        self.refused("artifact_expired", expired=True)
        self.refused("artifact_expired", expired=None)

    def test_other_name(self):
        self.refused("artifact_name_mismatch", name="something-else")

    def test_declared_size_over_limit(self):
        self.refused("artifact_too_large", size_in_bytes=POLICY.max_archive_bytes + 1)

    def test_download_url_for_another_repository(self):
        self.refused("repository_mismatch", archive_download_url="https://api.github.com/repos/evil/x/actions/artifacts/77/zip")

    def test_malformed_metadata(self):
        for meta in ({}, {"id": "77"}, metadata(id=True), metadata(workflow_run=None), metadata(size_in_bytes=-1)):
            result = c.collect(meta, POLICY, EXPECTED, Fake(), c.Ledger(), TOKEN)
            self.assertEqual((result["status"], result["reason"]), ("refused", "metadata_invalid"), meta)

    def test_expected_values_are_validated(self):
        for bad in (("abc", str(RUN), NAME), (HEAD, "0", NAME), (HEAD, str(RUN), "../x"), (HEAD.upper(), str(RUN), NAME),
                    (HEAD, RUN, NAME), (HEAD, "0042", NAME), (HEAD, "42.0", NAME), (HEAD, " 42", NAME),
                    (HEAD, True, NAME), (HEAD + "\n", str(RUN), NAME), (HEAD, str(RUN), NAME + "\n")):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                c.Expected(*bad)

    def test_run_id_must_be_an_integer_in_metadata(self):
        self.refused("run_mismatch", workflow_run={"id": str(RUN), "head_sha": HEAD})
        self.refused("run_mismatch", workflow_run={"id": True, "head_sha": HEAD})

    def test_document_uses_the_1609_attribution_names(self):
        result, _ = run()
        self.assertEqual((result["sha"], result["run_id"], result["repository"]), (HEAD, str(RUN), REPO))
        self.assertNotIn("head_sha", result)

    def test_expected_matches_the_manifest_attribution_rules(self):
        from intelligence import manifest
        attribution = {"repository": REPO, "sha": HEAD, "run_id": str(RUN), "run_attempt": 1, "job": "python"}
        self.assertIsNone(manifest.attribution_error(attribution))
        c.Expected(attribution["sha"], attribution["run_id"], NAME)
        for field, value in (("sha", HEAD.upper()), ("run_id", "0"), ("run_id", RUN)):
            with self.subTest(field=field, value=value):
                self.assertIsNotNone(manifest.attribution_error({**attribution, field: value}))
                with self.assertRaises(ValueError):
                    c.Expected(**{"sha": HEAD, "run_id": str(RUN), "artifact_name": NAME, field: value})


class Digest(unittest.TestCase):
    def test_stream_collects_a_body_at_the_byte_limit(self):
        policy = c.Policy(REPO, download_hosts=HOSTS, max_archive_bytes=len(GOOD))
        result, _ = run(fake=Fake(headers={"Content-Length": str(len(GOOD))}), policy=policy)
        self.assertEqual((result["status"], result["bytes"]), ("collected", len(GOOD)))

    def test_mismatch_is_quarantined_and_not_opened(self):
        tampered = archive({"lanes/python.json": '{"lane": "python", "status": "failed"}'})
        ledger = c.Ledger()
        result, _ = run(meta=metadata(size_in_bytes=len(tampered)), fake=Fake(body=tampered), ledger=ledger)
        self.assertEqual((result["status"], result["reason"]), ("quarantined", "digest_mismatch"))
        self.assertEqual(result["entries"], [])
        self.assertEqual(result["observed_sha256"], hashlib.sha256(tampered).hexdigest())
        self.assertEqual(ledger.entries, {}, "a quarantined artifact is not recorded as collected")

    def test_body_over_limit_while_streaming(self):
        policy = c.Policy(REPO, download_hosts=HOSTS, max_archive_bytes=len(GOOD) - 1)
        result, _ = run(meta=metadata(size_in_bytes=10), fake=Fake(), policy=policy)
        self.assertEqual(result["reason"], "body_too_large")

    def test_declared_content_length_over_limit(self):
        result, _ = run(fake=Fake(headers={"Content-Length": str(POLICY.max_archive_bytes + 1)}))
        self.assertEqual(result["reason"], "body_too_large")

    def test_stream_must_match_declared_content_length(self):
        for offset in (-1, 0, 1):
            with self.subTest(offset=offset):
                result, _ = run(fake=Fake(headers={"Content-Length": str(len(GOOD) + offset)}))
                self.assertEqual(result["reason"], "body_length_mismatch" if offset else None)

    def test_malformed_or_unbounded_content_length(self):
        for value in ("4, 4", "²", "9" * 5000):
            with self.subTest(length=len(value)):
                result, _ = run(fake=Fake(headers={"Content-Length": value}))
                self.assertEqual(result["reason"], "body_too_large")


class Duplicates(unittest.TestCase):
    def test_second_collection_is_duplicate_without_request(self):
        ledger = c.Ledger()
        first, _ = run(ledger=ledger)
        fake = Fake()
        second, _ = run(ledger=ledger, fake=fake)
        self.assertEqual((first["status"], second["status"]), ("collected", "duplicate"))
        self.assertEqual(fake.calls, [])
        self.assertEqual(second["entries"], [])

    def test_same_id_other_digest_is_refused(self):
        ledger = c.Ledger({"77": "sha256:" + "0" * 64})
        result, fake = run(ledger=ledger)
        self.assertEqual((result["status"], result["reason"]), ("refused", "digest_conflict"))
        self.assertEqual(fake.calls, [])

    def test_refused_artifact_can_be_retried(self):
        ledger = c.Ledger()
        run(ledger=ledger, fake=Fake(status=500))
        result, _ = run(ledger=ledger)
        self.assertEqual(result["status"], "collected")


class ArchiveContent(unittest.TestCase):
    def refused(self, data, reason, policy=POLICY):
        result, _ = run(meta=metadata(data), fake=Fake(body=data), policy=policy)
        self.assertEqual((result["status"], result["reason"]), ("refused", reason), result)
        self.assertEqual(result["entries"], [])

    def test_path_traversal_and_absolute_names(self):
        for name in ("../escape.json", "a/../../escape.json", "/abs.json", "C:/x.json", "a\\b.json", "a//b.json"):
            self.refused(archive({name: "{}"}), "entry_name_refused")

    def test_executable_or_unknown_member_type(self):
        for name in ("run.py", "hook.sh", "page.html", "data.json.exe", "noext"):
            self.refused(archive({name: "print('x')"}), "entry_type_refused")

    def test_symlink_member(self):
        self.refused(archive({"a.json": "{}"}, symlink="link.json"), "entry_symlink_refused")

    def test_duplicate_member(self):
        buffer = io.BytesIO()
        with warnings.catch_warnings(), zipfile.ZipFile(buffer, "w") as handle:
            warnings.simplefilter("ignore", UserWarning)
            for body in ("{}", '{"x": 1}'):
                info = zipfile.ZipInfo("a.json", FIXED)
                handle.writestr(info, body)
        self.refused(buffer.getvalue(), "entry_duplicate")

    def test_compression_bomb_ratio(self):
        self.refused(archive({"bomb.json": '"' + "0" * 200_000 + '"'}), "entry_ratio_refused")

    def test_member_and_total_limits(self):
        policy = c.Policy(REPO, download_hosts=HOSTS, max_entry_bytes=10)
        self.refused(archive({"a.json": '{"long": "value"}'}), "entry_too_large", policy)
        policy = c.Policy(REPO, download_hosts=HOSTS, max_total_bytes=20)
        self.refused(archive({"a.json": '{"a": 1234567}', "b.json": '{"b": 1234567}'}), "archive_too_large_uncompressed", policy)
        policy = c.Policy(REPO, download_hosts=HOSTS, max_entries=1)
        self.refused(archive({"a.json": "{}", "b.json": "{}"}), "archive_too_many_entries", policy)

    def test_invalid_json_and_non_finite_numbers(self):
        self.refused(archive({"a.json": "{not json"}), "entry_json_invalid")
        self.refused(archive({"a.json": '{"x": NaN}'}), "entry_json_invalid")
        self.refused(archive({"a.jsonl": '{"x": 1}\n[1, 2]\n'}), "entry_json_invalid")
        self.refused(archive({"a.json": b"\xff\xfe"}), "entry_json_invalid")

    def test_ambiguous_or_empty_evidence_is_refused(self):
        for name, body in (("a.json", '{"x":1,"x":2}'), ("a.jsonl", '{"x":{"a":1,"a":2}}\n'),
                           ("a.json", '{"x":1e999}'), ("a.jsonl", '{"x":1}\n\n'),
                           ("a.jsonl", "")):
            with self.subTest(name=name, length=len(body)):
                self.refused(archive({name: body}), "entry_json_invalid")

    def test_empty_archive_is_missing_evidence(self):
        self.refused(archive({}), "evidence_empty")
        self.refused(archive({"dir/": ""}), "evidence_empty")

    def test_not_a_zip(self):
        self.refused(b"PK\x03\x04 definitely not a zip", "archive_invalid")
        self.refused(b"", "archive_invalid")

    def test_lying_size_header(self):
        data = bytearray(archive({"a.json": '{"abc": 1}'}))
        # Rewrite the central directory's uncompressed size (offset 24 in the central header) to a smaller value.
        central = data.rfind(b"PK\x01\x02")
        data[central + 24:central + 28] = (3).to_bytes(4, "little")
        result, _ = run(meta=metadata(bytes(data)), fake=Fake(body=bytes(data)))
        self.assertEqual(result["status"], "refused")
        self.assertIn(result["reason"], {"entry_size_mismatch", "archive_invalid"})


class NoExecution(unittest.TestCase):
    def test_python_member_is_not_imported_or_run(self):
        marker = Path(__file__).with_name("executed.marker")
        payload = f"open({str(marker)!r}, 'w').write('ran')"
        data = archive({"__init__.py": payload, "a.json": "{}"})
        result, _ = run(meta=metadata(data), fake=Fake(body=data))
        self.assertEqual(result["reason"], "entry_type_refused")
        self.assertFalse(marker.exists())

    def test_nothing_is_written_to_disk(self):
        before = sorted(p.name for p in Path(__file__).parent.iterdir())
        run()
        self.assertEqual(sorted(p.name for p in Path(__file__).parent.iterdir()), before)


class Contract(unittest.TestCase):
    def test_every_refusal_reason_is_declared(self):
        for reason in c.REASONS:
            self.assertEqual(c.Refused(reason).reason, reason)
        with self.assertRaises(AssertionError):
            c.Refused("made_up_reason")

    def test_policy_validation(self):
        for bad in (dict(repository="no-slash"), dict(repository=REPO, max_redirects=-1), dict(repository=REPO, max_ratio=0)):
            with self.assertRaises(ValueError):
                c.Policy(**bad)

    def test_download_hosts_are_exact_names_only(self):
        for bad in ("*.blob.core.windows.net", r"productionresultssa\d+\.blob\.core\.windows\.net", "10.0.0.1",
                    "Pipelines.Actions.GithubUserContent.com", "host:443", "api.github.com", "localhost", ""):
            with self.subTest(host=bad), self.assertRaises(ValueError):
                c.Policy(REPO, download_hosts=(bad,))
        with self.assertRaises(ValueError):
            c.Policy(REPO, download_hosts="pipelines.actions.githubusercontent.com")

    def test_default_policy_refuses_every_redirect(self):
        result, fake = run(policy=c.Policy(REPO))
        self.assertEqual((result["status"], result["reason"]), ("refused", "url_host_refused"), result)
        self.assertEqual(len(fake.calls), 1)

    def test_other_storage_account_is_not_implied(self):
        result, _ = run(fake=Fake(target=BLOB.replace("sa7.", "sa31.")))
        self.assertEqual(result["reason"], "url_host_refused")


class PublishedHosts(unittest.TestCase):
    """The pinned snapshot of GitHub's published artifact storage hosts (api.github.com/meta, 2026-12-22)."""

    def setUp(self):
        import json as _json
        import tempfile
        self.json, self.dir = _json, tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.document = _json.loads(c.PUBLISHED_HOSTS.read_text(encoding="utf-8"))

    def write(self, **override):
        path = Path(self.dir.name) / "hosts.json"
        path.write_text(self.json.dumps({**self.document, **override}), encoding="utf-8")
        return path

    def test_snapshot_is_the_published_ranges_exactly(self):
        hosts = c.load_download_hosts()
        expected = {f"productionresultssa{n}.blob.core.windows.net"
                    for n in [*range(0, 20), *range(30, 50), *range(100, 200)]}
        self.assertEqual(set(hosts), expected)
        self.assertEqual(len(hosts), 140)
        self.assertEqual(self.document["source"], "https://api.github.com/meta")

    def test_every_observed_redirect_is_in_the_snapshot(self):
        hosts = set(c.load_download_hosts())
        for n in (3, 5, 6, 31):
            self.assertIn(f"productionresultssa{n}.blob.core.windows.net", hosts)

    def test_policy_with_snapshot_follows_a_published_host_and_refuses_others(self):
        policy = c.Policy(REPO, download_hosts=c.load_download_hosts())
        result, _ = run(policy=policy, fake=Fake(target=BLOB.replace("sa7.", "sa31.")))
        self.assertEqual(result["status"], "collected", result)
        for host in ("productionresultssa20", "productionresultssa50", "productionresultssa200", "evilresultssa3"):
            with self.subTest(host=host):
                result, _ = run(policy=policy, fake=Fake(target=BLOB.replace("productionresultssa7", host)))
                self.assertEqual(result["reason"], "url_host_refused")

    def test_malformed_snapshots_are_refused(self):
        hosts = self.document["hosts"]
        cases = {
            "download_hosts_entry_invalid": [dict(hosts=["*.blob.core.windows.net"]),
                                             dict(hosts=["pipelines.actions.githubusercontent.com"]),
                                             dict(hosts=["productionresultssa01.blob.core.windows.net"]),
                                             dict(hosts=["Productionresultssa1.blob.core.windows.net"])],
            "download_hosts_not_sorted_unique": [dict(hosts=list(reversed(hosts))), dict(hosts=hosts + hosts[-1:])],
            "download_hosts_observed_missing": [dict(hosts=hosts[:1], observed_redirects=hosts[1:2])],
            "download_hosts_shape_invalid": [dict(schema="gefi.ci-intel.download-hosts.v0"), dict(hosts=[]),
                                             dict(hosts="productionresultssa1.blob.core.windows.net"), dict(extra=1)],
        }
        for reason, overrides in cases.items():
            for override in overrides:
                with self.subTest(reason=reason, override=str(override)[:60]), self.assertRaises(ValueError) as caught:
                    c.load_download_hosts(self.write(**override))
                self.assertEqual(str(caught.exception), reason)
        path = Path(self.dir.name) / "nan.json"
        path.write_text('{"hosts": NaN}', encoding="utf-8")
        with self.assertRaises(ValueError) as caught:
            c.load_download_hosts(path)
        self.assertEqual(str(caught.exception), "download_hosts_unreadable")

    def test_default_policy_still_refuses_every_redirect(self):
        self.assertEqual(c.Policy(REPO).download_hosts, ())


if __name__ == "__main__":
    unittest.main()
