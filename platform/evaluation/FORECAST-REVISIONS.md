# Forecast edits: revision log and comparison (#1559)

`forecast_revisions.py` is a synthetic reference for how a cash forecast may be edited, and how an edited forecast is
compared with the original. It stores nothing and is not a product route.

## Revision log

An edit names the exact version it changes, the original and revised value of each week, the evidence, the information cutoff,
the author and the reason. There are four kinds, and they are treated differently:

| Kind | Needs evidence | What happens |
|---|---|---|
| `data_correction`, `new_information` | Yes | Waits for approval if the policy asks for it, then becomes the current version |
| `executed_action` | Yes | The same, and also records the draw with its warning, decision and settlement times |
| `scenario` | No | Kept in the log. It never becomes the forecast |

- Evidence must have been available by the cutoff.
- Nobody who wrote any part of the forecast may approve an edit to it or sign it.
- A sign-off belongs to one exact version. A later version starts without one, also when it undoes an edit and has the old values
  again: the digest of a version covers the version it was made from.
- An edit to a version that has since been replaced is kept with status `conflict` and is not applied.

## Comparison

Both forecasts are scored on the same cases, information cutoff, horizon and target vintage. If the edit used later evidence, the
original must be rerun at that later cutoff; otherwise the case is excluded. Excluded cases stay in the result with every reason.

- **Interventions:** a draw that settled by the target date may have changed the outcome, so the case is listed apart. It does not
  count as a false alert, and no saving is claimed.
- **Scenarios** are listed apart too, even when one matches the outcome.
- **Uncertainty** comes from resampling whole companies, with every resample listed exactly. The caller declares the minimum number
  of companies; below it, or above ten, there is no interval. With few companies such an interval is usually too narrow.

## Not covered

Database storage, routes, screens, notifications, and real forecasts or outcomes. Which kinds need approval, the minimum number of
companies and the interval level are inputs here, not decisions.

Tests: `tests/test_forecast_revisions.py`.
