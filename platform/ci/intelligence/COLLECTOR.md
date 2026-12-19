# Trusted collector: redirect and digest controls (#1614)

Contract `gefi.ci-intel.collected-artifact.v1`. Code: `platform/ci/intelligence/collector.py`, which is stdlib only. Parent: #1595.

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
- `Expected(head_sha, run_id, artifact_name)`, taken from its own trusted event, never from the artifact.

## Threat model and assumptions

| Threat | Control | Reason code |
|---|---|---|
| A PR-controlled artifact tries to run code in the privileged collector | Members are never imported, executed, evaluated or written to disk. Only `.json`/`.jsonl` members are decoded, with the stdlib JSON decoder (NaN and Infinity are refused). | `entry_type_refused`, `entry_json_invalid` |
| The token leaks to a redirect target | The token is sent only on the first request, which goes to `api.github.com`. No later hop gets it, even one back to `api.github.com`. Result documents record host names only, never URLs (signed `sig=` URLs are not kept) and never the token. | — |
| A redirect leads to an attacker or internal host | Each hop is checked: `https` only, default port, no userinfo, no IP literal. The first hop must be `api.github.com`. Later hops must fully match a host pattern: `pipelines.actions.githubusercontent.com` or `productionresultssa<N>.blob.core.windows.net`. At most 3 redirects. | `url_*_refused`, `too_many_redirects`, `redirect_without_location` |
| The artifact is from another commit, run or repository | Its `workflow_run.head_sha` and `id`, its name and its `archive_download_url` are compared with the caller's expected values before any request. The download URL is built from the policy's repository, never taken from metadata. | `stale_revision`, `run_mismatch`, `artifact_name_mismatch`, `repository_mismatch` |
| The artifact changed after upload, or in transit | GitHub's `digest` (`sha256:<hex>`) is required. The body's SHA-256 must equal it. On a mismatch the result is `quarantined`: the archive is not opened and the artifact is not recorded as collected. | `digest_missing`, `digest_malformed`, `digest_mismatch` |
| Resource exhaustion (oversized download, zip bomb, lying headers) | Limits apply to declared size, `Content-Length`, the streamed body, member count, member size, total uncompressed size and compression ratio. Members are read with a bound, and the bytes actually read must equal the declared size. | `artifact_too_large`, `body_too_large`, `archive_*`, `entry_too_large`, `entry_ratio_refused`, `entry_size_mismatch` |
| Path traversal, symlinks, duplicate names | Member names may not be absolute, contain `..`, a backslash, NUL or a drive letter, or have empty segments. Symlinks, encrypted members, duplicate names and directories that carry data are refused. | `entry_name_refused`, `entry_symlink_refused`, `entry_encrypted_refused`, `entry_duplicate` |
| Missing evidence counted as success | An archive with no evidence member is refused. A missing digest is refused. Expired metadata, or metadata with no expiry state, is refused. Only `status: collected` carries entries. | `evidence_empty`, `digest_missing`, `artifact_expired` |
| Duplicate processing or replay | A `Ledger` is keyed by artifact id and digest. The same pair a second time gives `duplicate`, with no request. The same id with another digest is refused. Refused and quarantined artifacts are not recorded, so they can be retried. | `digest_conflict` |

Assumptions, not tested here:
- GitHub's artifact `digest` field is authoritative.
- The caller's transport does not follow redirects.
- The caller's own event data (head SHA, run id) is trusted.

The allowed download host patterns reflect GitHub's current redirect targets and may need updating. A change to them is a reviewed policy change.

## Output document

The document has these fields:

```
{contract, status: collected|duplicate|refused|quarantined, reason, detail, repository, head_sha, run_id,
 artifact_name, artifact_id, artifact_digest, hosts[], bytes, observed_sha256,
 entries[{name, kind: json|jsonl, bytes, sha256, records}]}
```

`reason` is `null` only for `collected` and `duplicate`. The full set of reasons is `collector.REASONS`.

## Configuration

`Policy(repository, download_hosts, max_redirects=3, max_archive_bytes=64 MiB, max_entries=256, max_entry_bytes=16 MiB, max_total_bytes=128 MiB, max_ratio=100)`

Invalid limits or an invalid repository raise `ValueError` at construction.

## Tests

Run from `platform/`:

```bash
python3 -m unittest discover -s ci/intelligence/tests
```

There are 46 tests, covering positive, negative, boundary and regression cases. Fixture archives are built in code with fixed timestamps. The fake transport records every request's headers, so credential isolation is checked directly.

These tests are **not** in hosted CI. Registering them, for example in `python-ci-tests`, is the CI owner's decision.

## Rollback

The change is new files only, and nothing imports them. Rolling back means deleting `platform/ci/intelligence/collector.py`, `COLLECTOR.md` and `tests/test_collector.py`.

## Limitations

- There is no live GitHub download test. That needs a token and a network allowance, which this change does not request.
- The in-memory zip reading uses the stdlib `zipfile` and is bounded by the limits above. It is not a sandbox. A trusted caller should still run it in an unprivileged process with no secrets beyond the read-only token.
- `jsonl` members must contain one object per line. A `.json` member may be any JSON value. Schema validation of member content belongs to the manifest contract (#1609).
- The ledger is in memory. Making it durable is the job of the backfill checkpoint (#1613) or a queue (#1595).
