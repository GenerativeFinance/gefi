"""Trusted collector controls for CI intelligence artifacts (#1614, parent #1595).

Contract: `gefi.ci-intel.collected-artifact.v1`.

This module decides whether one GitHub Actions artifact may be collected, then fetches and inspects it. A fetched
archive is **data only**:
- nothing in it is imported, executed, evaluated or written to disk;
- only `.json` and `.jsonl` members are parsed, and only with the standard JSON decoder.

The module does not create a workflow, read a secret or reach the network by itself. The caller passes a
`transport(url, headers) -> Response`, and a token if it has one.

Controls, in order. Every refusal names one `reason` code (listed in `REASONS`), and nothing refused is reported as
collected.
1. **Metadata binding** (before any request):
   - the artifact digest must be present and well formed (`sha256:<64 hex>`);
   - the artifact must not be expired;
   - its workflow run must be the expected one, and its head SHA the expected revision (`stale_revision`);
   - its name and its declared size must be within policy.
2. **URL and redirects:**
   - the first request goes to `https://api.github.com/repos/<owner>/<repo>/actions/artifacts/<id>/zip`, built from
     the expected repository and id, never taken from metadata;
   - redirects are followed by hand, at most `max_redirects`;
   - every hop must be `https` on the default port, with no userinfo and no IP literal;
   - after the first hop, only hosts named exactly in `Policy.download_hosts` are allowed. The list is empty by
     default, so every redirect is refused until a deployment supplies it. Patterns and wildcards are not accepted.
3. **Credential isolation:** the token is sent only on the first request, to `api.github.com`. It is never sent on a
   redirect, including one that leads back to `api.github.com`.
4. **Size and digest:**
   - the body is read in chunks and refused past `max_archive_bytes`;
   - its SHA-256 must equal the metadata digest, otherwise the result is `quarantined` and the archive is not opened.
5. **Archive inspection** (in memory):
   - bounded member count, member size, total size and compression ratio;
   - member names must be safe: no absolute path, `..`, backslash, NUL, drive letter or duplicate;
   - symlinks, directories that carry data, and encrypted members are refused;
   - members of any type other than `.json`/`.jsonl` are refused;
   - an archive with no evidence member is refused (`evidence_empty`).
6. **Duplicates:** a `Ledger` keyed by artifact id and digest.
   - The same id and digest a second time gives `duplicate`, without a request.
   - The same id with another digest is refused (`digest_conflict`).

Stdlib only.
"""
from __future__ import annotations

import dataclasses
import hashlib
import io
import ipaddress
import json
import math
import re
import stat
import zipfile
import zlib
from pathlib import Path
from typing import Callable, Iterable, Mapping
from urllib.parse import urljoin, urlsplit

CONTRACT = "gefi.ci-intel.collected-artifact.v2"
DIGEST = re.compile(r"^sha256:(?P<hex>[0-9a-f]{64})$")
SHA = re.compile(r"^[0-9a-f]{40}$")
# The attribution rules of `manifest.attribution_error` (#1609): `run_id` is a decimal string, as GITHUB_RUN_ID is.
RUN_ID = re.compile(r"^[1-9][0-9]{0,19}$")
REPOSITORY = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
ARTIFACT_NAME = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
API_HOST = "api.github.com"
HOST = re.compile(r"^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")

REASONS = frozenset({
    "metadata_invalid", "digest_missing", "digest_malformed", "artifact_expired", "stale_revision", "run_mismatch",
    "repository_mismatch", "artifact_name_mismatch", "artifact_too_large", "url_scheme_refused", "url_userinfo_refused",
    "url_port_refused", "url_ip_literal_refused", "url_host_refused", "redirect_without_location", "redirect_invalid",
    "too_many_redirects",
    "http_status", "body_too_large", "body_length_mismatch", "digest_mismatch", "archive_invalid", "archive_too_many_entries",
    "entry_name_refused", "entry_duplicate", "entry_symlink_refused", "entry_encrypted_refused", "entry_type_refused",
    "entry_too_large", "archive_too_large_uncompressed", "entry_ratio_refused", "entry_size_mismatch",
    "entry_json_invalid", "evidence_empty", "digest_conflict",
})


class Refused(Exception):
    """A control refused the artifact. `reason` is one of `REASONS`; `detail` is a short, non-secret explanation."""

    def __init__(self, reason: str, detail: str = ""):
        assert reason in REASONS, reason
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason, self.detail = reason, detail


def exact_host(host: object) -> bool:
    """A lower-case DNS name: no wildcard, pattern, port, IP literal or api.github.com itself."""
    return (isinstance(host, str) and bool(HOST.fullmatch(host)) and host != API_HOST
            and not host.split(".")[-1].isdigit())


HOSTS_SCHEMA = "gefi.ci-intel.download-hosts.v1"
PUBLISHED_HOSTS = Path(__file__).with_name("github-download-hosts.v1.json")
STORAGE_HOST = re.compile(r"^productionresultssa(?:0|[1-9][0-9]{0,2})\.blob\.core\.windows\.net$")
_HOSTS_KEYS = {"schema", "source", "field", "retrieved", "selection", "observed_redirects", "hosts"}


def _refuse_constant(name):
    raise ValueError(name)


def load_download_hosts(path=PUBLISHED_HOSTS) -> tuple[str, ...]:
    """The pinned copy of GitHub's published artifact storage hosts, validated. Raises ValueError.

    The file is a reviewed snapshot of `api.github.com/meta`, not fetched at run time. Every entry must be an exact
    storage host, sorted and unique; `observed_redirects` must be a subset. Pass the result as `Policy.download_hosts`.
    """
    try:
        document = json.loads(Path(path).read_text(encoding="utf-8"),
                              parse_constant=_refuse_constant)
    except (OSError, ValueError) as error:
        raise ValueError("download_hosts_unreadable") from error
    if not isinstance(document, dict) or set(document) != _HOSTS_KEYS or document["schema"] != HOSTS_SCHEMA:
        raise ValueError("download_hosts_shape_invalid")
    hosts, observed = document["hosts"], document["observed_redirects"]
    if not isinstance(hosts, list) or not hosts or not isinstance(observed, list):
        raise ValueError("download_hosts_shape_invalid")
    if not all(exact_host(h) and STORAGE_HOST.match(h) for h in hosts):
        raise ValueError("download_hosts_entry_invalid")
    if hosts != sorted(set(hosts)):
        raise ValueError("download_hosts_not_sorted_unique")
    if not set(observed) <= set(hosts):
        raise ValueError("download_hosts_observed_missing")
    return tuple(hosts)


@dataclasses.dataclass(frozen=True)
class Policy:
    repository: str
    # Exact, lower-case host names a redirect may lead to after api.github.com. Empty by default: every redirect is
    # refused until the deployment supplies the list (the isolation spec's egress hosts, #1605/#1667).
    download_hosts: tuple[str, ...] = ()
    max_redirects: int = 3
    max_archive_bytes: int = 64 * 1024 * 1024
    max_entries: int = 256
    max_entry_bytes: int = 16 * 1024 * 1024
    max_total_bytes: int = 128 * 1024 * 1024
    max_ratio: int = 100
    chunk_bytes: int = 64 * 1024

    def __post_init__(self):
        if not isinstance(self.repository, str) or not REPOSITORY.fullmatch(self.repository):
            raise ValueError("policy_repository_invalid")
        if self.max_redirects < 0 or min(self.max_archive_bytes, self.max_entries, self.max_entry_bytes,
                                         self.max_total_bytes, self.max_ratio, self.chunk_bytes) <= 0:
            raise ValueError("policy_limits_invalid")
        if isinstance(self.download_hosts, str) or not all(exact_host(h) for h in self.download_hosts):
            raise ValueError("policy_download_hosts_invalid")


@dataclasses.dataclass(frozen=True)
class Expected:
    """What the trusted caller already knows from its own event, never from the artifact.

    Field names and types follow the #1609 attribution: `sha` is the 40-hex commit, `run_id` a decimal string.
    """
    sha: str
    run_id: str
    artifact_name: str

    def __post_init__(self):
        if (not isinstance(self.sha, str) or not SHA.fullmatch(self.sha)
                or not isinstance(self.run_id, str) or not RUN_ID.fullmatch(self.run_id)
                or not isinstance(self.artifact_name, str) or not ARTIFACT_NAME.fullmatch(self.artifact_name)):
            raise ValueError("expected_invalid")


@dataclasses.dataclass
class Response:
    status: int
    headers: Mapping[str, str]
    body: Iterable[bytes]


Transport = Callable[[str, Mapping[str, str]], Response]


class Ledger:
    """Artifacts already collected, keyed by artifact id. In memory; a caller can persist `entries` as JSON."""

    def __init__(self, entries: Mapping[str, str] | None = None):
        self.entries = dict(entries or {})

    def seen(self, artifact_id: int, digest: str) -> bool:
        previous = self.entries.get(str(artifact_id))
        if previous is None:
            return False
        if previous != digest:
            raise Refused("digest_conflict", f"artifact {artifact_id} was collected with another digest")
        return True

    def record(self, artifact_id: int, digest: str) -> None:
        self.entries[str(artifact_id)] = digest


def check_metadata(metadata: Mapping, policy: Policy, expected: Expected) -> tuple[int, str]:
    """Step 1. Returns (artifact id, expected sha256 hex)."""
    if not isinstance(metadata, Mapping):
        raise Refused("metadata_invalid")
    artifact_id = metadata.get("id")
    run = metadata.get("workflow_run")
    if not isinstance(artifact_id, int) or isinstance(artifact_id, bool) or artifact_id <= 0 or not isinstance(run, Mapping):
        raise Refused("metadata_invalid")
    digest = metadata.get("digest")
    if digest in (None, ""):
        raise Refused("digest_missing")
    match = DIGEST.fullmatch(digest) if isinstance(digest, str) else None
    if not match:
        raise Refused("digest_malformed")
    if metadata.get("expired") is not False:
        raise Refused("artifact_expired")
    # GitHub's artifact metadata gives the run id as a JSON integer and the commit as `workflow_run.head_sha`.
    if type(run.get("id")) is not int or str(run["id"]) != expected.run_id:
        raise Refused("run_mismatch")
    if run.get("head_sha") != expected.sha:
        raise Refused("stale_revision")
    if metadata.get("name") != expected.artifact_name:
        raise Refused("artifact_name_mismatch")
    size = metadata.get("size_in_bytes")
    if not isinstance(size, int) or isinstance(size, bool) or size < 0:
        raise Refused("metadata_invalid")
    if size > policy.max_archive_bytes:
        raise Refused("artifact_too_large")
    download = metadata.get("archive_download_url")
    if download is not None and download != api_url(policy, artifact_id):
        raise Refused("repository_mismatch")
    return artifact_id, match.group("hex")


def api_url(policy: Policy, artifact_id: int) -> str:
    return f"https://{API_HOST}/repos/{policy.repository}/actions/artifacts/{artifact_id}/zip"


def check_url(url: str, policy: Policy, first: bool) -> str:
    """Step 2 for one hop. Returns the lower-cased host."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise Refused("url_port_refused")
    if parts.scheme != "https":
        raise Refused("url_scheme_refused")
    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        raise Refused("url_userinfo_refused")
    if port not in (None, 443):
        raise Refused("url_port_refused")
    host = (parts.hostname or "").lower()
    try:
        ipaddress.ip_address(host.strip("[]"))
        raise Refused("url_ip_literal_refused")
    except ValueError:
        pass
    if first:
        if host != API_HOST:
            raise Refused("url_host_refused")
    elif host not in policy.download_hosts:
        raise Refused("url_host_refused")
    return host


def fetch(policy: Policy, artifact_id: int, transport: Transport, token: str | None) -> tuple[bytes, list[str]]:
    """Steps 2-4 (without the digest comparison). Returns the body and the hosts visited."""
    url, hosts = api_url(policy, artifact_id), []
    for hop in range(policy.max_redirects + 1):
        hosts.append(check_url(url, policy, first=hop == 0))
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "gefi-ci-intelligence-collector"}
        if hop == 0 and token:
            headers["Authorization"] = f"Bearer {token}"
        response = transport(url, headers)
        lowered = {k.lower(): v for k, v in response.headers.items()}
        status = response.status
        if type(status) is not int:
            raise Refused("http_status")
        if status in (301, 302, 303, 307, 308):
            location = lowered.get("location")
            if not location:
                raise Refused("redirect_without_location")
            if not isinstance(location, str) or any(ord(char) <= 32 or ord(char) == 127 for char in location):
                raise Refused("redirect_invalid")
            try:
                url = urljoin(url, location)
            except ValueError:
                raise Refused("redirect_invalid") from None
            continue
        if status != 200:
            raise Refused("http_status", str(status) if 100 <= status <= 599 else "")
        declared = lowered.get("content-length")
        if declared is not None:
            if not isinstance(declared, str) or not declared.isascii() or not declared.isdecimal():
                raise Refused("body_too_large")
            digits = declared.lstrip("0") or "0"
            maximum = str(policy.max_archive_bytes)
            if (len(digits), digits) > (len(maximum), maximum):
                raise Refused("body_too_large")
            declared = int(digits)
        buffer = bytearray()
        for chunk in response.body:
            if len(chunk) > policy.max_archive_bytes - len(buffer):
                raise Refused("body_too_large")
            if declared is not None and len(chunk) > declared - len(buffer):
                raise Refused("body_length_mismatch")
            buffer.extend(chunk)
        if declared is not None and len(buffer) != declared:
            raise Refused("body_length_mismatch")
        return bytes(buffer), hosts
    raise Refused("too_many_redirects")


_DRIVE = re.compile(r"^[A-Za-z]:")


def _safe_name(name: str) -> bool:
    if not name or "\\" in name or "\0" in name or name.startswith("/") or _DRIVE.match(name):
        return False
    return all(part not in ("", ".", "..") for part in name.rstrip("/").split("/"))


def _strict_json(text: str):
    def refuse(_constant):
        raise ValueError("non-finite number")

    def number(raw):
        value = float(raw)
        if not math.isfinite(value):
            refuse(raw)
        return value

    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate key")
            result[key] = value
        return result

    return json.loads(text, parse_constant=refuse, parse_float=number, object_pairs_hook=unique_object)


def inspect_archive(data: bytes, policy: Policy) -> list[dict]:
    """Step 5. Returns one summary per evidence member; no member is written to disk or executed."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        infos = archive.infolist()
    except (zipfile.BadZipFile, ValueError, OSError, NotImplementedError, EOFError):
        raise Refused("archive_invalid")
    if len(infos) > policy.max_entries:
        raise Refused("archive_too_many_entries")
    names, total, entries = set(), 0, []
    for index, info in enumerate(infos, start=1):
        name = info.filename
        member = f"member {index}"
        if info.orig_filename != name or not _safe_name(name):
            raise Refused("entry_name_refused", member)
        if name in names:
            raise Refused("entry_duplicate", member)
        names.add(name)
        mode = info.external_attr >> 16
        if stat.S_ISLNK(mode):
            raise Refused("entry_symlink_refused", member)
        if info.flag_bits & 0x1:
            raise Refused("entry_encrypted_refused", member)
        if info.is_dir():
            if info.file_size:
                raise Refused("entry_name_refused", member)
            continue
        kind = "jsonl" if name.endswith(".jsonl") else "json" if name.endswith(".json") else None
        if kind is None:
            raise Refused("entry_type_refused", member)
        if info.file_size > policy.max_entry_bytes:
            raise Refused("entry_too_large", member)
        total += info.file_size
        if total > policy.max_total_bytes:
            raise Refused("archive_too_large_uncompressed")
        if info.file_size > policy.max_ratio * max(info.compress_size, 1):
            raise Refused("entry_ratio_refused", member)
        if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):  # the methods bounded_archive reads
            raise Refused("archive_invalid", member)
        try:
            with archive.open(info) as handle:
                body = handle.read(policy.max_entry_bytes + 1)
        except (zipfile.BadZipFile, zlib.error, RuntimeError, OSError, ValueError, EOFError):
            raise Refused("archive_invalid", member)
        if len(body) != info.file_size:
            raise Refused("entry_size_mismatch", member)
        try:
            text = body.decode("utf-8")
            if kind == "json":
                records = 1
                _strict_json(text)
            else:
                records = 0
                for line in io.StringIO(text):
                    if not isinstance(_strict_json(line), dict):
                        raise ValueError("jsonl record is not an object")
                    records += 1
                if records == 0:
                    raise ValueError("empty jsonl")
        except (ValueError, RecursionError):
            raise Refused("entry_json_invalid", member)
        entries.append({"name": name, "kind": kind, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest(),
                        "records": records})
    if not entries:
        raise Refused("evidence_empty")
    return sorted(entries, key=lambda entry: entry["name"])


def collect(metadata: Mapping, policy: Policy, expected: Expected, transport: Transport, ledger: Ledger,
            token: str | None = None, deliver: Callable[[bytes], None] | None = None) -> dict:
    """Run every control and return one `collected-artifact.v2` document. Never raises `Refused`.

    `status` is `collected`, `duplicate`, `refused` or `quarantined` (a digest mismatch). Only `collected` carries
    entries, and only `collected` is recorded in the ledger.

    `deliver(data)` receives the exact bytes that passed every control, so no caller has to download them again. It
    runs before the ledger is updated. If it raises, the exception propagates and the artifact can be collected again.
    """
    document = {"contract": CONTRACT, "status": "refused", "reason": None, "detail": None,
                "repository": policy.repository, "sha": expected.sha, "run_id": expected.run_id,
                "artifact_name": expected.artifact_name, "artifact_id": None, "artifact_digest": None,
                "hosts": [], "bytes": None, "observed_sha256": None, "entries": []}
    try:
        artifact_id, digest_hex = check_metadata(metadata, policy, expected)
        document["artifact_id"], document["artifact_digest"] = artifact_id, f"sha256:{digest_hex}"
        if ledger.seen(artifact_id, document["artifact_digest"]):
            document.update(status="duplicate", reason=None)
            return document
        data, document["hosts"] = fetch(policy, artifact_id, transport, token)
        document["bytes"], document["observed_sha256"] = len(data), hashlib.sha256(data).hexdigest()
        if document["observed_sha256"] != digest_hex:
            document.update(status="quarantined", reason="digest_mismatch")
            return document
        document["entries"] = inspect_archive(data, policy)
        if deliver is not None:
            deliver(data)
        ledger.record(artifact_id, document["artifact_digest"])
        document["status"] = "collected"
        return document
    except Refused as refusal:
        document.update(status="refused", reason=refusal.reason, detail=refusal.detail or None, entries=[])
        return document
