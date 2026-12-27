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

## Limits

Nothing is stored, and no run producer or route calls this rule yet. It checks no source rights (#1537). The market calendar is supplied by the caller. The E03 study data is not in the repository, so the ranking reversal test uses its own synthetic values.
