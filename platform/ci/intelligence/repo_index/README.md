# Local repository index (INT-06)

Commit-pinned repository intelligence that runs locally with the Python standard library and the `git` command.
It does not use Cloudflare, D1, R2, a network service or the working tree. Every result names the full commit id and
the git blob id it came from. Git replacement refs do not redirect pinned object reads.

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
| `config` | `include` files and folders (`platform` does not select `platform-private/`), `exclude` globs, `maxBlobBytes`, `extractor` version, `languages` map, and their `digest` |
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
- `invalid_locator`: a required field is malformed or the pinned blob is not UTF-8 source text.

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

## Migrations `gefi.repo-migrations/v1` (#1632)

```bash
python3 -m intelligence.repo_index.migrations --repo ../.. --commit <40-hex> --out /tmp/migrations.json
```

It reads the repository only. It never opens a database connection.

**Discovery and order.** Migration sets are found in two ways:

- **Drizzle folders** have `meta/_journal.json` and run in journal order. The journal checks follow the repository's own
  guard, `platform/packages/db/src/migration-guard.ts` `journalIssues`, which this module reports and does not replace:
  - the tag prefix equals `idx`;
  - `idx` and `when` strictly increase;
  - each entry has a file and each file has an entry.

  It also reports idx gaps and missing `meta/NNNN_snapshot.json` as `info`.
- **`migrations/` folders** run in filename order. Duplicate or missing numbers are reported. The dialect is
  `sqlite-d1` when a `wrangler.*` file above the folder declares `d1_databases`.

**Replay.** Statements are applied in order to an in-memory model of tables, columns, constraints, indexes, triggers
and foreign keys. Each finding carries file, line, order position, object and detail.

| Severity | Kinds |
|---|---|
| `error` | `orphan_foreign_key` (table never created, or column missing), `forward_reference_foreign_key` (table created by a later migration), `alter_missing_table` / `alter_missing_column`, `index_on_missing_table` / `index_on_missing_column`, `trigger_on_missing_table`, `duplicate_table` / `duplicate_column` / `duplicate_index` / `duplicate_constraint`, `drop_missing_*`, journal and numbering errors |
| `breaking` | `drop_table`, `drop_column` (naming any foreign keys that still use it), `rename_table`, `rename_column`, `alter_column_type`, `set_not_null`, `add_not_null_without_default` |
| `opaque` | `DO` blocks, data statements, and other statements or ALTER actions the model does not interpret; listed, never counted as checked |
| `info` | idx/number gaps, missing Drizzle snapshots |

**Test links.** These are whole-word mentions of each table name in test files: `tests/`, `__tests__/`, `*.test.*`,
`*.spec.*` and `test_*.py`. They are marked `match: "lexical"`. `tablesWithoutTestMention` lists tables that no test
file names. A missing mention does not prove a table is untested, and a mention does not prove it is tested.

Measured at 4583b4ff, about 1.5 s:

| Set | Migrations | Tables | Foreign keys | Findings |
|---|---|---|---|---|
| `platform/packages/db/drizzle` (postgresql) | 33 | 73 | 196, all resolved | 0 errors; 15 opaque `DO` blocks; idx 30 absent (also absent from the files); no snapshots for 0028-0033 |
| `infrastructure/cloudflare/workers/api/migrations` (sqlite-d1) | 6 | 29 | 52, all resolved | 1 opaque `INSERT` |
| `infrastructure/cloudflare/workers/compliance/migrations` (sqlite-d1) | 1 | 8 | 2 | none |
| `playground/apps/api/migrations` | 5 | 13 | 14 | 8 opaque data statements |
| `legacy/migrations` | 1 in journal | 92 | 126 | `0014_add_reports_table.sql` is not in its journal |

The foreign-key counts equal an independent count of `REFERENCES` clauses in the same files.

## Retrieval and benchmark `gefi.repo-retrieval-benchmark/v1` (#1633)

```bash
python3 -m intelligence.repo_index.retrieval --repo ../.. --tasks intelligence/repo_index/benchmarks/tasks-4583b4ff.json --out /tmp/result.json
```

Units are the indexed symbols at one commit, each with a locator. Four methods rank them:

| Method | Ranking |
|---|---|
| `lexical` | BM25 over identifier-split tokens |
| `symbol` | name and qualified-name match; an identifier written verbatim in the query ranks first |
| `graph` | the top 3 `symbol` seeds, plus their one-hop call-graph neighbours |
| `hybrid` | reciprocal-rank fusion of the three |

Every method gets the **same line budget** (default 120). Units are added in rank order, and a unit that does not fit
is skipped, by the same rule for every method. A unit larger than the budget is never served by any method; today that
is a limit of symbol-level units.

**Context assembly.** `assemble_context` verifies each locator at the target commit before serving its text.
It rejects changed, deleted and invalid spans. A result ranked at an older commit is rejected even when the
file still matches, because its dependencies or ranking may have changed. Retrieve again at the target commit
to serve current context. A supplied graph must belong to the exact commit, tree and index used to rank.

**Benchmark.** Tasks pin a commit and hand-chosen relevant unit ids, split into `dev` and `heldout`.

- A task whose labels are not in the corpus, or whose commit differs, is `invalid` with a reason. It is excluded from
  the aggregates and counted. It is never scored.
- Results record the index, graph, task and parameter digests.
- `recompute(result)` re-derives every metric and aggregate from the stored lists without the repository. CI uses it to
  check the retained result, because the CI checkout does not hold 4583b4ff.

The 4583b4ff benchmark is `benchmarks/tasks-4583b4ff.json` and `benchmarks/result-4583b4ff.json`: 16 tasks, 4,734
units in `packages/db/src`, `apps/api/src`, `packages/schemas/src` and `ci`, and a 120-line budget. The parameters were
fixed before the first run and were not tuned. The dev split ran first and the held-out split second; a combined run
reproduces both.

| Split | Method | Mean recall | Mean precision |
|---|---|---|---|
| dev | lexical | 0.625 | 0.076 |
| dev | symbol | 0.625 | 0.040 |
| dev | graph | 0.500 | 0.091 |
| dev | hybrid | **0.875** | 0.085 |
| heldout | lexical | 0.8125 | 0.107 |
| heldout | symbol | 0.5625 | 0.049 |
| heldout | graph | 0.625 | **0.123** |
| heldout | hybrid | **0.875** | 0.085 |

Reading the results:

- Precision is low for every method, because the budget is filled with many small units. Precision is reported, not
  optimised.
- Sixteen tasks written by one author are a small, biased sample. They show the harness works and give comparable
  numbers. They do not establish retrieval quality in general.

**Context cost.** `context_costs(result)` derives what each method spent from a stored result. The unit is source
lines, which is what the budget counts. Model tokens were not measured. Held-out tasks, eight per benchmark:

| Method | 4583b4ff: lines per relevant unit | Tasks with none found | 4a7e1480: lines per relevant unit | Tasks with none found |
|---|---:|---:|---:|---:|
| lexical | 106.7 | 1 | **240** | 4 |
| symbol | 192 | 3 | 628 | 7 |
| graph | **98.3** | 3 | none found (276 lines served) | 8 |
| hybrid | 106.7 | 0 | 480 | 6 |
| semantic | not run | not run | 840 | 7 |
| semantic hybrid | not run | not run | 480 | 6 |

The two benchmarks disagree about which method is best, so neither supports a default method. Their authors also wrote the
relevance labels. Labels from an independent judge are still missing.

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
- Generation storage with an atomic switch and rollback is in `store.py` (#1634); see the next section.

## Incremental indexing and generations (#1634)

`incremental.build_generation(repo, commit, include, exclude, previous, memo)` builds a generation:
`{index, graph, stats}`.

- **Changes** come from `git diff-tree --no-renames old new`. A rename is a delete plus an add. Rename detection is
  heuristic, so it is not used for invalidation.
- **Index.** A file record is reused only when `(path, blob, extractorVersion, maxBlobBytes)` matches a record in the
  previous index. Every other file is read and parsed. A changed include/exclude, extractor version or resolver
  version forces a full rebuild, recorded in `stats.fullRebuildReason`.
- **Graph.** The graph is re-resolved for every generation, because an unchanged file's import can start or stop
  resolving when another file is added or deleted. Per-blob extraction is memoised (`memo`), resolution is not. This is
  a deliberate trade: correctness over speed.
- **Equivalence.** Tests replay a history with a changed interface, a renamed symbol, a renamed file, a deleted file
  and an added file that resolves an import in an unchanged file. At every step the incremental index and graph are
  byte-identical to a full rebuild, and the number of parsed files equals the number independently expected.
- **Real repository.** From 4583b4ff to 6958fd36 over `platform/` (30 added, 7 modified, 0 deleted), the incremental
  generation reused 8,239 records, parsed 30, and was byte-identical to a full rebuild (index and graph). It took 13 s
  against 27 s for the full build, measured on one machine and one run.

### Claim invalidation

`invalidate_claims(generation, claims)` checks each claim's locators against the new generation:

| Status | Meaning |
|---|---|
| `missing_path` | a cited path no longer exists |
| `stale_blob` | a cited file changed |
| `dependency_changed` | a cited file is unchanged but a file it depends on (resolved edges, transitively) changed |
| `dependency_unanalysed` | nothing visible changed, but the dependencies reach a file outside the selection, too large or not parsed, so a change behind it cannot be ruled out |
| `valid` | nothing it cites or depends on changed |

Only `resolved` edges count as dependencies. External and unresolved edges are not followed, so a claim that depends
on an unresolved import is not proven valid by this check; the edge is listed in the graph for review.

### Store

`store.Store(root)` keeps `generations/<commit>-<digest12>/`, `tmp/`, `CURRENT` and `HISTORY`. The module docstring
lists the publish steps.

- `publish` writes the files into `tmp/` and fsyncs them. It then writes a manifest of sha256 digests and renames the
  directory into `generations/`. Next it replaces `CURRENT` through a temporary file and a rename. Last, it appends
  the name to `HISTORY`.
- A crash at any point leaves `CURRENT` naming either the old or the new generation, and both are complete. Tests
  inject a crash after each step.
- `read_current` verifies the manifest and raises `generation_corrupt` on a mismatch. It never returns partial data.
- `rollback(to)` points `CURRENT` at an earlier generation after verifying it. With no argument, it uses the newest
  earlier `HISTORY` entry that verifies. If there is none, it raises `no_earlier_generation`. It deletes nothing.
- `recover` removes unfinished writes in `tmp/` and appends a valid `CURRENT` that `HISTORY` does not contain. It
  reports a corrupt `CURRENT` but does not roll back on its own, because rollback is an explicit decision.
- `prune(keep)` deletes the generations that are not among the last `keep` in history. It never deletes the current
  one.

The store is local and single-writer. It takes no lock, so two concurrent writers on one root are not supported.
