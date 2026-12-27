# Failure fingerprints and evidence coverage (#1612)

Code: `platform/ci/intelligence/fingerprints.py` (stdlib only). Parent: #1594.

Contracts:
- `gefi.ci-intel.failure-fingerprint.v2` (receipt). The fingerprint identity tag stays `gefi.ci-intel.failure-fingerprint.v1`.
- `gefi.ci-intel.coverage.v2`
- message normalisation `gefi.ci-intel.message-normalization.v1`

v2 aligns the attribution names with #1609 (`intelligence/manifest.py`): a receipt's `revision` is now `sha`, and coverage's `head_sha` and `observed_revisions` are now `sha` and `observed_shas`. Fingerprint values do not change: the identity still hashes the v1 tag (`FINGERPRINT_IDENTITY`), so a fingerprint recorded before v2 matches one recorded after. The input lane report keeps `run.py`'s own field name, `revision`.

## Input

The input is the lane report that `platform/ci/run.py` `write_report` already writes (`ci-results/<lane>.json`):

```
{lane, revision, dirty, source_sha256, runtimes, producer{run_id, run_attempt, job, job_id?, created_at},
 checks[{name, status, exit_code?, counts?{collected, passed, failed, skipped}, reason?, failure?{test_id, file, line, message}}],
 status, first_failure?}
```

Reports are passed in as bytes and parsed as data. The module does not change `run.py`, `aggregate.py`, any workflow or any required check.

### Validation (fail closed)

`parse_report` raises `ReportInvalid(reason)` in these cases:

| Problem | Reason |
|---|---|
| Not JSON (NaN and Infinity are refused) | `report_not_json` |
| Not an object | `report_not_object` |
| Bad lane name | `lane_invalid` |
| Revision not 40-hex | `revision_invalid` |
| Bad `source_sha256` | `source_sha256_invalid` |
| `checks` not a list | `checks_invalid` |
| Empty `checks` | `no_checks` |
| Malformed check | `check_invalid` |
| Duplicate check name | `check_name_duplicate` |
| Repeated JSON key, unpaired surrogate or nesting too deep to parse | `report_not_json` |
| Unknown status | `status_invalid` |
| `counts` that do not add up | `counts_invalid` |
| Lane `status` disagrees with its checks | `status_inconsistent` |

## Failure fingerprint

Each non-passed check gets one receipt:

```
{contract, normalization, fingerprint: "sha256:<hex>", lane, check, status, kind, test_id, file, line,
 normalized_message, sha, source_sha256, dirty, producer{run_id, run_attempt, job, job_id}, report_sha256}
```

The `fingerprint` is the SHA-256 of the canonical JSON list `[identity, normalization, lane, check, kind, test_id, file, normalized_message]`, where `identity` is the frozen tag `gefi.ci-intel.failure-fingerprint.v1`. `sha` is the report's `revision`. `producer` is copied from the report as `run.py` wrote it, so its values are strings.

**What feeds the fingerprint**

- `kind` is the reason's leading code: `test_failed`, `compile_error`, `counts_invalid`, `preflight_failed`, `command_failed` and so on. With no reason it is `status:<status>`. A failed check with nothing to go on gets `unexplained`, which is still a fingerprint and never silent.
- `test_id` is used **exactly as reported**. Normalising it would merge distinct tests such as `case 1` and `case 2`.
- Message normalisation replaces these values:

| Value | Placeholder |
|---|---|
| ANSI codes | removed |
| ISO timestamps | `<ts>` |
| UUIDs | `<uuid>` |
| `0x` addresses | `<addr>` |
| Hex runs of 7–64 characters (SHAs, digests) | `<hex>` |
| Absolute runner and temp paths | `<path>` |
| Durations | `<duration>` |
| Free-standing numbers | `<n>` |

  Whitespace is then collapsed and the result capped at 500 characters.

**What stays outside the fingerprint**

`line`, `sha`, run and attempt ids, and counts are not part of the identity. They are kept as attributes, so the same failure on another commit or attempt has the same fingerprint.

**Trade-off**

`expected 3` and `expected 4` in a message share a fingerprint. That is deliberate for grouping. The raw `test_id` and `file` keep distinct tests apart.

## Coverage

`coverage(expected, reports, sha)` takes the expected `(lane, check)` pairs and returns:

```
{contract, sha, expected, states{...}, complete, line_coverage: "not_measured", branch_coverage: "not_measured",
 entries[{lane, check, state, status, counts, report_sha256, observed_shas?}], unexpected[...], invalid_reports[...]}
```

Each entry's `state` is one of these:

| State | Meaning |
|---|---|
| `passed` | Passed, at `sha`, with counts that are not empty. |
| `not_passed` | The check is present but failed, blocked or skipped. |
| `empty` | Passed, but `counts.collected == 0`. |
| `missing` | No report for the lane, or no such check in it. |
| `stale` | The only reports are for other revisions; they are listed. |
| `conflict` | Two different reports for the same lane at `sha`. Neither is trusted. Byte-identical duplicates are not a conflict. |

- An invalid report covers nothing. It is listed in `invalid_reports` with its digest and reason.
- `complete` is true only when every expected pair is `passed`.
- Checks that are not expected are listed in `unexpected` and do not count.
- CI produces no line or branch coverage today, so both are always `not_measured`. Nothing is inferred.

## Tests

Run from `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_fingerprints
```

That runs 23 tests.

- The golden fingerprint is the SHA-256 of a hand-written canonical identity string. The regression fixture is the real first failure of `Platform / Python` on #1435: `too many values to unpack (expected 4)`.
- The tests are in `platform/ci/tests/test_intelligence_fingerprints.py`, so the existing hosted `python-ci-tests` check discovers them. No workflow, check name or aggregate changes.

## Rollback

The change is new files only, and nothing imports them. Rolling back means deleting `fingerprints.py`, `FINGERPRINTS.md` and `platform/ci/tests/test_intelligence_fingerprints.py`.

## Limitations and coordination

- Attribution fields (`revision`, `producer.*`) are read from the report. Binding them to the artifact digest and run is the job of #1609 and #1614.
- The expected `(lane, check)` inventory is an input here. Deriving it from `suite_inventory.py` or `aggregate.py` is left to the CI owner, or to #1609 and #1610.
- If #1610 adds stable assertion IDs, they can replace `test_id` in the identity under a new normalisation or contract version.
