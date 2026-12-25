# Source-terms register

One JSON file per data source (`<id>.json`), validated by
`DataSourceEntry` in `packages/schemas/src/domain/data-sources.ts` and loaded
by `apps/api/src/data-source-register.ts`. The test is
`apps/api/src/data-source-register.test.ts`. Refs #1252 (DAT-01).

Each entry records the source's kind, terms (URL or agreement reference,
version, date, and the SHA-256 of the terms text or why it is missing), the
`DataUse` values and outputs the source allows, the redistribution flag, the
legal-review status and reference, the owner decision it cites, and a
withdrawal time.

## What the entries say today

| Source | Kind | Permitted | Basis | Legal review |
|---|---|---|---|---|
| `tenant-supplied` | tenant-supplied | `derived_artifact`, `evaluation`; outputs `derived_artifact`, `aggregate_metrics`, `commitment` | Ceiling for tenant policies; each dataset's `DataPolicy` grants | not reviewed |
| `operator-cash-fixture` | fixture | `derived_artifact`; outputs `derived_artifact`, `aggregate_metrics` | Repository-authored fictional figures | not reviewed |
| `eng28-synthetic-cashflow-generator` | generated | `training`, `evaluation`; output `aggregate_metrics` | Repository-authored generator | not reviewed |
| `ecb-yield-curve-aaa-svensson` | public | nothing | — | not reviewed |
| `usda-fgis-grain-inspections` | public | nothing | — | not reviewed |
| `noaa-marinecadastre-ais` | public | nothing | — | not reviewed |

The owner has answered every row of #1257: [rows 1 and 2](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008719445)
on 23 December 2026 and [rows 3 to 6](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826)
on 25 December 2026. Every entry records `decision.status: answered` and
links the answer it rests on.

An answer is not a legal review. Counsel has reviewed neither the answers nor
any source, so every entry keeps `legalReview.status: not_reviewed`. The
committed ECB, USDA and NOAA records stay in the repository while review
runs, but grant no use.

Uses for fixture and generated sources rest on repository practice
(`usesBasis: repository_owned_synthetic`), not on a legal review. They match
the policies those callers write today, so binding them to the register
refuses nothing that runs now.

## Rules the schema enforces

- A public or licensed source permits a use only after a review recorded as
  `approved`, with its reference and date.
- An unreviewed source carries no review reference or date.
- Without redistribution, `marketplace_redistribution` and `raw_records` are
  excluded. Redistribution needs an approved review, except for
  repository-authored fixture or generated records, which carry no
  third-party terms.
- A refused source permits nothing.
- Ids are unique, the file name is the id, and no provider id belongs to two
  sources.

`policyExceedsSource(entry, policy)` reports what a policy grants beyond its
source. Snapshot admission (#1252 step 4) will refuse that case as
`dataset_policy_exceeds_source`. That admission change, the binding table, the
lapse listing and the `dataset-rights.md` section follow #1050 on the shared
files.

## Changing an entry

- Record a legal review only when it has happened, with the record's
  reference and date.
- Change `terms.version` when the terms change. Bindings made under the old
  version then read as superseded.
- Set `withdrawnAt` to stop new snapshots from the source.
- `data-source-matrix.md` (#1257) is corrected where it differs from this
  register.
