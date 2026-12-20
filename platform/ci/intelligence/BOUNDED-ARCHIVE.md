# Bounded archive extraction and strict JSONL (#1616)

Parent: #1595 (GEFI-INT-03). Status: **sidecar, not wired**. Nothing in `run.py`, `aggregate.py`,
`.github/workflows/*` or the `Platform / Required` check calls this code.

| Module | Contract | Input | Output |
|---|---|---|---|
| `bounded_archive.py` | `gefi.ci-intel.quarantine-extraction.v1` | zip bytes already fetched and digest-checked by the trusted collector (#1614, PR #1664) | a new `extract-*` directory under a caller-owned quarantine root, and a report listing each file's name, size and sha256 |
| `strict_jsonl.py` | `gefi.ci-intel.strict-jsonl.v1` | `.jsonl` or `.json` bytes, or an extraction report, plus the caller's schema registry | validated records, or `JsonlRefused(reason, line, field)` |

Both are standard library only and run on Python 3.11 or later.

## Where this sits

```
collector (#1614): metadata → redirects → digest → in-memory inspection
        │  archive bytes, digest verified
        ▼
bounded_archive.extract_to_quarantine  ──►  quarantine/extract-XXXX/  (0700 dir, 0600 files)
        │  report (names, sizes, sha256)
        ▼
strict_jsonl.read_extraction  (re-checks size + sha256, no symlink follow)
        │  records, closed schemas
        ▼
redaction (#1617)  →  queue (#1619)
```

The collector's in-memory inspection and this extractor check overlapping properties on purpose (defence in depth).
They do not share code yet. Once both PRs land, the collector can call `strict_jsonl.parse_jsonl` for its JSON check;
that is a change to `collector.py`, which the #1614 owner makes, not this PR.

## Limits (defaults)

| Limit | Default | Measured how |
|---|---|---|
| `max_compressed_bytes` | 64 MiB | length of the archive bytes, before opening |
| `max_uncompressed_bytes` | 128 MiB | bytes actually decompressed, summed over members |
| `max_members` | 256 | central directory entries, including directories |
| `max_member_bytes` | 16 MiB | bytes actually decompressed for one member |
| `max_ratio` | 100 | decompressed bytes ÷ compressed size, checked while decompressing |
| `max_path_depth` | 6 | path components |
| `max_path_length` | 200 | characters |
| `allowed_suffixes` | `.json`, `.jsonl` | last component |
| JSONL `max_total_bytes` | 64 MiB | input length |
| JSONL `max_line_bytes` | 1 MiB | raw bytes per line; also the cap for one `.json` document |
| JSONL `max_lines` | 200 000 | lines |
| JSONL `max_depth` | 16 | `[`/`{` depth outside strings, measured before decoding |

Header sizes are never trusted. A member whose real output differs from its declared size is refused
(`member_size_mismatch`), and one whose CRC fails is refused (`archive_invalid`).

## Refusal reasons

`bounded_archive.REASONS`: `limits_invalid`, `quarantine_root_invalid`, `archive_too_large`, `archive_invalid`,
`archive_too_many_members`, `member_name_refused`, `member_path_too_deep`, `member_duplicate`,
`member_symlink_refused`, `member_type_refused`, `member_encrypted_refused`, `member_method_refused`,
`member_suffix_refused`, `member_too_large`, `archive_too_large_uncompressed`, `member_ratio_refused`,
`member_size_mismatch`, `archive_empty`, `write_refused`.

`strict_jsonl.REASONS`: `limits_invalid`, `registry_invalid`, `input_too_large`, `bom_refused`, `too_many_lines`,
`line_too_long`, `blank_line`, `control_character`, `utf8_invalid`, `too_deep`, `json_invalid`, `duplicate_key`,
`non_finite_number`, `record_not_object`, `schema_missing`, `schema_unknown`, `field_unknown`, `field_missing`,
`field_type`.

Errors carry a member index, a line number and, for schema errors, a field path. They never carry record content.
A field name is echoed only if it looks like an identifier; otherwise it is shown as `<non-identifier>`, because a
key can itself be a secret.

## Schemas

The registry is supplied by the caller. This PR defines no production evidence schema; the tests use a synthetic
`gefi.ci-intel.synthetic-result.v1`. Real record schemas belong to the manifest and adapter owners (#1609 PR #1665,
#1611 PR #1673). Every schema is closed: an unknown field is a refusal, not a warning.

## Operations

- **Quarantine root:** the caller creates one directory per worker and passes it in. A symlink or a file is refused
  as the root. Each extraction gets its own `extract-*` subdirectory.
- **Readback:** the reader uses the extraction report from the current worker and enforces the parser byte
  limit before reading each member. It opens members relative to the quarantine directory descriptor,
  refuses linked directories and non-regular files, and verifies file length and digest again before parsing.
  This requires descriptor-relative, no-follow file opens. Platforms without those primitives refuse readback.
- **Failure:** a refused archive leaves nothing behind. The caller records the reason and moves on. The archive bytes
  stay with the collector's quarantine decision; they are not retried automatically.
- **Clean-up:** `remove_quarantine(report, root)` deletes one extraction and refuses any path that is not a direct
  `extract-*` child of the root.
- **Recovery:** extraction is stateless. After a crash, delete every `extract-*` directory without a completed
  downstream record and extract again from the stored, digest-checked archive.
- **Rollback:** delete the two modules, this file and `tests/test_intelligence_bounded_archive.py`. Nothing else
  imports them.

## Verification

From `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_bounded_archive
```

The fixtures are built in the test from synthetic bytes. They cover a zip-bomb surrogate (8 MiB of zeros in under
64 KiB), traversal and unsafe names, a NUL inside a stored name, symlinks, FIFOs, devices, encrypted members,
unsupported methods, case-folded duplicates, a file used as a directory, headers whose declared sizes lie, truncated
archives, invalid UTF-8 (including overlong and surrogate encodings), a BOM, CRLF, duplicate keys (top level and
nested), `NaN` and `Infinity`, 100 000-deep nesting, oversized lines and inputs, closed-schema violations, and
tampering with a file after extraction. After every refusal the tests check that the quarantine root is empty and
that nothing was written outside it.

## Limitations

- zip only. tar, gzip and 7z are not accepted; a collector that receives one should refuse it.
- ZIP64 archives are accepted if they fit the limits; multi-disk archives are not.
- Extraction is local-filesystem only; R2 or Workers storage is out of scope until #1605/#1667 settle the runtime.
- No hosted CI run yet, and no independent review.
