# Trusted collector: redirect and digest controls (#1614)

Contract `gefi.ci-intel.collected-artifact.v2`. Code: `platform/ci/intelligence/collector.py`, which is stdlib only. Parent: #1595.

## What it is, and what it is not

The collector decides whether one GitHub Actions artifact may be collected. It then fetches the artifact and inspects it as **data**.

It is a library. This change adds:
- no workflow, including no `workflow_run` trigger;
- no token or secret use;
- no network client;
- no change to `platform/ci/run.py`, `aggregate.py`, `.github/workflows/*` or any required check.

A future trusted caller (the infrastructure owners' decision, #1593/#1605–#1608) supplies three things:
- `transport(url, headers) -> Response`, which must **not** follow redirects itself;
- an optional read-only token;
- `Expected(sha, run_id, artifact_name)`, taken from its own trusted event, never from the artifact. `sha` and `run_id` follow the #1609 attribution (`intelligence/manifest.py`): `sha` is 40 lower-case hex characters and `run_id` is a decimal string, as `GITHUB_RUN_ID` is.

## Threat model and assumptions

| Threat | Control | Reason code |
|---|---|---|
| A PR-controlled artifact tries to run code in the privileged collector | Members are never imported, executed, evaluated or written to disk. Only `.json`/`.jsonl` members are decoded, with the stdlib JSON decoder (NaN and Infinity are refused). | `entry_type_refused`, `entry_json_invalid` |
| A credential reaches a redirect target or refusal report | The token goes only to the initial API request. Reports keep only the validated hops on successful downloads. Refusals use reason codes, member ordinals or bounded HTTP status codes in place of supplied hosts, member names and metadata values. Successful member names remain untrusted and require redaction before persistence or display. | — |
| A redirect leads to an attacker or internal host | Each hop is checked: `https` only, default port, no userinfo, no IP literal. The first hop must be `api.github.com`. Later hops must equal, exactly, a name in `Policy.download_hosts`. The list is empty by default, so every redirect is refused until a deployment supplies it. At most 3 redirects. | `url_*_refused`, `too_many_redirects`, `redirect_without_location` |
| The artifact is from another commit, run or repository | Its `workflow_run.head_sha` and `id`, its name and its `archive_download_url` are compared with the caller's expected values before any request. The download URL is built from the policy's repository, never taken from metadata. | `stale_revision`, `run_mismatch`, `artifact_name_mismatch`, `repository_mismatch` |
| The artifact changed after upload, or in transit | GitHub's `digest` (`sha256:<hex>`) is required. The body's SHA-256 must equal it. On a mismatch the result is `quarantined`: the archive is not opened and the artifact is not recorded as collected. | `digest_missing`, `digest_malformed`, `digest_mismatch` |
| Resource exhaustion (oversized download, zip bomb, lying headers) | Limits apply to declared size, `Content-Length`, the streamed body, member count, member size, total uncompressed size and compression ratio. HTTP response and member lengths are checked against their respective declarations. | `artifact_too_large`, `body_too_large`, `body_length_mismatch`, `archive_*`, `entry_too_large`, `entry_ratio_refused`, `entry_size_mismatch` |
| Path traversal, symlinks, duplicate names | Member names may not be absolute, contain `..`, a backslash, NUL or a drive letter, or have empty segments. Symlinks, encrypted members, duplicate names and directories that carry data are refused. | `entry_name_refused`, `entry_symlink_refused`, `entry_encrypted_refused`, `entry_duplicate` |
| Missing evidence counted as success | An archive with no evidence member is refused. A missing digest is refused. Expired metadata, or metadata with no expiry state, is refused. Only `status: collected` carries entries. | `evidence_empty`, `digest_missing`, `artifact_expired` |
| Duplicate processing or replay | A `Ledger` is keyed by artifact id and digest. The same pair a second time gives `duplicate`, with no request. The same id with another digest is refused. Refused and quarantined artifacts are not recorded, so they can be retried. | `digest_conflict` |

Assumptions, not tested here:
- GitHub's artifact `digest` field is authoritative.
- The caller's transport does not follow redirects.
- The caller's own event data (head SHA, run id) is trusted.

Download hosts are exact, lower-case DNS names. Wildcards, regular expressions, ports, IP literals, single-label names and `api.github.com` itself are refused with `ValueError`. This matches the collector Worker's `egress_hosts` in the infrastructure isolation spec (`gefi.intel-infra.isolation.v1`, #1605), which lists only `api.github.com` today. A deployment must name the same hosts in both places, and each addition is a reviewed change there.

GitHub redirects artifact downloads to a storage host whose account number varies from one download to the next: four requests from this repository went to `productionresultssa3`, `sa5`, `sa6` and `sa31` (all `.blob.core.windows.net`). A host is not implied by a similar one.

### Published host snapshot

GitHub publishes the exact set in `api.github.com/meta`, under `domains.actions_inbound.full_domains` (and again in `domains.actions`). `github-download-hosts.v1.json` is a reviewed snapshot of the storage entries in that list, retrieved on 2026-12-22. It holds 140 exact names, `productionresultssa<N>.blob.core.windows.net` for N in 0–19, 30–49 and 100–199, and every observed redirect is among them. No wildcard is needed, so the snapshot satisfies the isolation spec's rule against wildcards.

`load_download_hosts()` validates the snapshot:
- exact schema keys;
- every entry an exact storage host;
- sorted and unique;
- `observed_redirects` a subset of `hosts`;
- strict JSON.

A deployment passes the result as `Policy.download_hosts`. The default policy still refuses every redirect, and the snapshot is never fetched at run time.

When GitHub changes the list, refresh the snapshot by a reviewed edit with a new `retrieved` date. Make the same change to the collector Worker's `egress_hosts` in `infrastructure/cloudflare/intelligence/isolation.v1.json`, which belongs to the isolation spec's owner (#1605). A download that redirects to a host missing from the snapshot is refused with `url_host_refused`. That is the signal that the snapshot needs a refresh.

## Output document

The document has these fields:

```
{contract, status: collected|duplicate|refused|quarantined, reason, detail, repository, sha, run_id,
 artifact_name, artifact_id, artifact_digest, hosts[], bytes, observed_sha256,
 entries[{name, kind: json|jsonl, bytes, sha256, records}]}
```

`reason` is `null` only for `collected` and `duplicate`. The full set of reasons is `collector.REASONS`.

### Changes from v1

v2 renames `head_sha` to `sha` and makes `run_id` a decimal string, matching #1609. The controls and refusal reasons are unchanged. GitHub's metadata still gives `workflow_run.id` as an integer, and the collector compares its decimal form with the expected `run_id`; a string or boolean `id` is `run_mismatch`. No v1 document was ever produced outside tests.

## Handing the bytes on

`collect(..., deliver=handler)` passes the verified archive bytes to `handler`, for example
`bounded_archive.extract_to_quarantine`. A refused, quarantined or duplicate artifact never reaches it. If the handler
raises, the ledger is not updated, so the artifact can be collected again.
`tests/test_intelligence_pipeline.py` runs the whole path: download, quarantine, strict JSONL, intake and queue.

## Configuration

`Policy(repository, download_hosts, max_redirects=3, max_archive_bytes=64 MiB, max_entries=256, max_entry_bytes=16 MiB, max_total_bytes=128 MiB, max_ratio=100)`

Invalid limits, an invalid repository or an invalid download host raise `ValueError` at construction.

## Tests

Run from `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_collector
```

There are 57 tests, covering positive, negative, boundary and regression cases. Fixture archives are built in code with fixed timestamps. The fake transport records every request's headers, so credential isolation is checked directly.

The file is `platform/ci/tests/test_intelligence_collector.py`, so the existing hosted `python-ci-tests` check discovers it, as it does #1609's `test_intelligence_manifest.py`. No workflow, check name or aggregate is changed.

## Rollback

The change is new files only, and nothing imports them. Rolling back means deleting `platform/ci/intelligence/collector.py`, `COLLECTOR.md` and `platform/ci/tests/test_intelligence_collector.py`.

## Limitations

- There is no live GitHub download test. That needs a token and a network allowance, which this change does not request.
- The in-memory zip reading uses the stdlib `zipfile` and is bounded by the limits above. It is not a sandbox. A trusted caller should still run it in an unprivileged process with no secrets beyond the read-only token.
- `jsonl` members must contain at least one object and each line must contain an object. Both formats reject duplicate object keys and non-finite numbers. A `.json` member may be any JSON value. Schema validation and field redaction are separate intake steps (#1609, #1616 and #1617).
- The ledger is in memory. Making it durable is the job of the backfill checkpoint (#1613) or a queue (#1595).
