# Local repository index (INT-06)

Commit-pinned repository intelligence that runs locally with the Python standard library and the `git` command.
It does not use Cloudflare, D1, R2, a network service or the working tree. Every result names the full commit id and
the git blob id it came from.

| Issue | Module | What it adds |
|---|---|---|
| #1630 INT-06.01 | `source.py`, `symbols.py`, `index.py` | file and symbol index at one commit, locators, staleness checks |
| #1631 INT-06.02 | `graph.py`, `routes.py` | import, call, route and contract edges (stacked branch) |
| #1632 INT-06.03 | `migrations.py` | migration order and schema objects (stacked branch) |
| #1633 INT-06.04 | `retrieval.py` | hybrid retrieval benchmark (stacked branch) |
| #1634 INT-06.05 | `incremental.py`, `store.py` | incremental update, atomic generations, rollback (stacked branch) |

Ownership: the INT-06 workstream owns this directory and the `platform/ci/tests/test_intelligence_repo_index_*.py`
tests. The parent `platform/ci/intelligence/` package and its README belong to other INT work. This subpackage does
not edit them.

## Use

```bash
cd platform/ci
python3 -m intelligence.repo_index.index build --repo ../.. --commit <40-hex commit> --include platform/ --out /tmp/index.json
python3 -m intelligence.repo_index.index verify --repo ../.. --index /tmp/index.json
```

Exit codes: `0` ok; `1` verify found a difference; `2` refused (the code is on stderr, for example `commit_not_full_sha`
or `commit_unknown`).

## Schema `gefi.repo-index/v1`

The index is canonical JSON: sorted keys, no insignificant whitespace, UTF-8, one trailing newline. It has no
timestamps, hostnames or absolute paths. `digest` is the SHA-256 of the canonical bytes of every other top-level field,
so building the same commit with the same configuration always gives the same bytes.

| Field | Meaning |
|---|---|
| `commit`, `tree` | full commit id and its tree id |
| `config` | `include` prefixes, `exclude` globs, `maxBlobBytes`, `extractor` version, `languages` map, and their `digest` |
| `summary` | file count, symbol count, files by status |
| `files[]` | one record per selected path, sorted by path |

Each file record has these fields:

- `path`, `mode`, `blob`: the git blob id, which the tests check against `git show`.
- `language`.
- `status`: one of
  - `ok`;
  - `parse_error`, with an `error` field;
  - `not_indexed:language`;
  - `skipped:too_large`, `skipped:not_utf8`, `skipped:symlink` or `skipped:not_a_blob:commit` (submodules).
- `parser`.
- `limitations`.
- `lineCount`.
- `symbols[]`.

Only `ok` records have symbols. Any other status means the file was not read for symbols. It does not mean the file has
no symbols.

Each symbol has these fields:

- `id`: `path#qualname@kind`, with `~N` added for the Nth duplicate.
- `name`, `qualname`, `kind`, `container`, `exported`. `exported` is `null` for Rust `impl` blocks.
- `startLine`, `endLine`: 1-based and inclusive.
- `signature`: the first line, trimmed.
- `digest`: SHA-256 of the exact lines of the span.

A **locator** is `{commit, path, blob, startLine, endLine, digest, symbol}`. `verify_locator(repo, locator, at_commit)`
returns one of these statuses:

- `ok`;
- `missing_path`: the path is gone at that commit;
- `stale_blob`: the file changed, so the locator is not moved to the new text;
- `out_of_range`;
- `span_mismatch`: the blob matches but the recorded span does not, so the locator itself is wrong.

## Extractors and their limits

| Language | Parser | Exactness |
|---|---|---|
| Python | `ast` | exact for files that parse; module-level names, classes and methods; honours a literal `__all__` |
| TypeScript/TSX | `ts-lexical-v1` | masks comments, strings, template literals and regular expressions; top-level declarations only |
| Rust | `rust-lexical-v1` | masks nested comments, raw strings and char literals (not lifetimes); items at file level and directly inside `mod`/`impl`/`trait` |
| SQL | `sql-statement-v1` | splits on `;` outside strings, quoted identifiers and `$tag$` bodies; tables, indexes, views, types, functions, triggers, added constraints |

Each record carries the exact limitations in `limitations`. The lexical scanners are not compilers: a symbol they miss
is absent from the index, and nothing claims it was searched for. The unit tests pin the expected symbols and lines of
each language fixture, which were written by hand.

## Graph `gefi.repo-graph/v1` (#1631)

```bash
python3 -m intelligence.repo_index.graph --repo ../.. --commit <40-hex> --include platform/ --out /tmp/graph.json
python3 -m intelligence.repo_index.routes --repo ../.. --commit <40-hex> --include platform/apps/api/src/ --out /tmp/routes.json
```

The graph records `commit`, `tree` and `resolver`, plus the digests of the index it was built from (`index`).

Every edge has these fields:

- `kind`: one of `import`, `reexport`, `dynamic-import`, `require`, `mod`, `use`, `foreign-key` or `call`.
- `from` and `line`: the file and line that state it.
- `specifier`: as written.
- `names`: each with `imported`, `local` and `typeOnly`.
- `status`, which takes one of three values:

| Status | Meaning | Extra fields |
|---|---|---|
| `resolved` | the target file exists at the same commit | `to`, `via` (the rule used, for example `relative`, `workspace-package:<package.json>`, `tsconfig-paths:<tsconfig.json>`, `ancestor-root:<dir>`, `crate-path`) |
| `external` | outside the repository and declared | `via`: `node-builtin`, `declared-dependency`, `python-stdlib` or `rust-std` |
| `unresolved` | anything else | `reason`, and never a target |

Example reasons are `relative_target_missing`, `undeclared_package`, `not_exported_by_package`,
`module_not_found_in_repo`, `module_file_missing`, `target_excluded_by_config`, `non_literal_specifier` and
`ambiguous_binding`.

Call edges link a call site (`lines`, plus `caller`, the innermost enclosing symbol) to `toSymbol`. A call edge exists
only when two things hold:

1. the called name is imported in the caller's scope; Python imports inside a function bind only in that function;
2. the target file is shown to define or re-export that name. Export lists, `export *` and Python re-imports are
   followed.

A name re-imported from an external or unresolved module is reported as `reexported_from_external` or
`reexported_from_unresolved`. It never gets a guessed target.

Ownership edges come from `.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS` (last matching rule wins). With none
present, `ownership.status` is `no_codeowners_file` and no owner is inferred. At 4583b4ff there is no CODEOWNERS file.

Routes (`gefi.repo-routes/v1`) record Hono calls. Each route has:

- `method` and `path`;
- `pathStatus`: `literal`, `template`, `constant` or `unresolved`, with `pathExpression` as written;
- the file and its line range;
- `contracts`: identifiers in the route call imported from the contract modules (default `@gefi/schemas`), each with
  its import edge's status.

Duplicate method and path pairs are listed. Mounts are listed but not composed.

Measured at 4583b4ff:

- **Graph of `platform/`.** About 28 s on one core. Unresolved edges are mostly Python imports of packages outside the
  repository, or roots not configured (`gefi_quant` from evaluation scripts, `jsonschema`, `numpy`). Pass
  `--python-root` to add roots.
- **Routes of `platform/apps/api/src/`.** 75 routes, none with an unresolved path. In each Hono file this matches an
  independent `grep` count of `app.<verb>(` calls.

Graph limits are listed in `graph.LIMITATIONS` and copied into every graph. Route limits are in `routes.LIMITATIONS`.

## Operational limits

- Blobs over `maxBlobBytes` (default 1 MiB) are recorded as `skipped:too_large`.
- The default exclusions are `node_modules`, `vendor`, `target`, `dist`, minified JavaScript and lock files. They are
  recorded in `config` and covered by the digest.
- A full build of `platform/` at 4583b4ff (8,245 files, 2,121 parsed) takes about 6 s on one core.
  Memory grows with the selected source size because blobs are read in one batch.

## Recovery and rollback

- An index is derived data. It can always be rebuilt from `commit` and `config`, and `verify` does exactly that and
  compares digests.
- The CLI writes to a temporary file, fsyncs it and renames it, so an interrupted build leaves either the previous file
  or none. It never leaves a partial one.
- A digest that does not match the content means the file was edited or truncated. Discard it and rebuild.
- When the extractor version changes, every index built with the older version reports `extractor_version_differs` on
  verify. Rebuild those indexes, because the symbol sets may differ.
- Generation storage with atomic switch and rollback is in `store.py` (#1634).
