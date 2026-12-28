# Dated input view (#1538)

The rule decides which rows an analyst could have known at a declared cutoff. `packages/schemas/src/domain/dated-input-view.ts` and `evaluation/dated_input_view.py` implement it, and both are tested against `dated-input-view-vectors.v1.json`. They produce the same ordered rows and the same SHA-256 digests.

A row is used only when its source had published it **and** it had been retrieved here by the cutoff. The period it describes does not matter.

Supply `calendar.closed`, `periods`, `universe` and `rows` as JSON arrays. Both selectors reject a non-array with `INVALID_ARRAY` and the field name before selecting rows or computing a digest. Empty arrays are valid except for `periods`, which still returns `DUPLICATE_OR_EMPTY` when empty.

- **Corrections:** the latest revision known at the cutoff wins. A later view can select the correction, and the earlier view stays reproducible.
- **Retractions:** they apply even when they arrive before their target. Retracting a correction restores the original.
- **Duplicates:** the first delivery is kept. One revision ID with different content is refused.
- **Time zones:** publication and event times need an explicit offset that is correct for the named zone. A clock reading that daylight saving skipped is refused.
- **Universe:** an exit counts only once it was announced.
- **Exclusions:** every row left out has a reason: `duplicate_delivery`, `outside_universe`, `period_not_requested`, `published_after_cutoff`, `retrieved_after_cutoff`, `retracted`, `retraction_notice` or `superseded`.
- **Missing values:** `market_closed`, `retracted`, `available_after_cutoff` or `not_delivered`. An entity whose newest value is older than `maxAgeDays` is listed as stale.

`purpose: "target"` freezes the target vintage in its own view with its own digest.

## Stored views

The API records views at `/v1/projects/:projectId/dated-views`. The code is `apps/api/src/dated-views.ts`, and the table is in migration `0072_dated_views`. The rows come from admitted uploads in the `dated-csv-v1` format ([upload quarantine](upload-quarantine-reference.md)).

| Request | Permission | Result |
| --- | --- | --- |
| `POST …/dated-views` | `datasets:write` | Records one question, the exact files it read and the digest of the answer |
| `GET …/dated-views`, `GET …/:viewId` | `datasets:read` | The list without values, or one view with its rows, exclusions and missing values |
| `GET …/:viewId/input` | `datasets:read` | The complete input, to select the rows again with the Python version |

- **Available here** means the first whole second after a second person admitted the file. A file cannot state it. A cutoff in the future is refused.
- **Files** have a role. A corrected file replaces the original from the moment it is available. Before that the original is read, and the correction is listed as `correction_after_cutoff`.
- **Every read** selects the rows again. A withdrawn file, a lapsed right or a changed record stops it.
- **Withdrawn files** are named in every new view, because their rows can no longer be explained.
- **Input and target** are separate views with their own ids and digests.

`scripts/test-dataset-uploads.sh` runs the ranking reversal, a late publication, a holiday, a clock change, a second delivery and an out-of-order retraction over HTTP. It compares three stored views with Python.

## Limits

- No run producer reads a stored view yet. The cash runs do not use dated rows, and the backtest inputs are in #2051. So the cutoff is not enforced on a run.
- History from before the platform held the data cannot be used at its original dates. A file admitted today was not known here last year.
- The universe, its exits, the calendar and the periods are the caller's statements. They are stored with the view, not checked against a source.
- A view reads at most 200 files, 20,000 rows, and 20,000 pairs of entity and period.
- The offline rule itself checks no source rights (#1537); the stored service does.

The market calendar is supplied by the caller. The E03 study data is not in the repository, so the ranking reversal test uses its own synthetic values.
