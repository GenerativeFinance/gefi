# Report schedule and financial correction reference

Offline reference for [#1554](https://github.com/GenerativeFinance/gefi/issues/1554) and [#1556](https://github.com/GenerativeFinance/gefi/issues/1556). Nothing in the product calls it, it sends nothing, and every record in its tests is fictional.

The code is `report-schedules.ts` and `error-corrections.ts` in `platform/packages/schemas/src/domain/`.

## Schedules

- A report is due on the last business day of the month in a named time zone. The schedule supplies its own dated holidays.
- A local time skipped by a clock change moves forward or does not run. A repeated one uses the first or second. The schedule declares which.
- Each occurrence is keyed by schedule, revision and period. A second trigger or a lost acknowledgment returns the copy already issued, with one usage entry. A late retry of the original attempt, or the same output again, never becomes its correction.
- Source permission is read before and after generation. If it is withdrawn between them, no output is kept.
- A snapshot that changed between attempts, and every correction, needs approval before delivery.
- Available, failed, suppressed and retrieved are separate. A queue acknowledgment means available. Only opening the copy means retrieved. Someone taken off the schedule can no longer open the copy, and the record of what they received stays.
- A withdrawn approval stops further delivery and opening, including for a recipient who has already opened the copy. It is not approved again. An approved correction replaces it, or an approved copy from a later schedule revision.
- A past period needs an explicit one-period backfill. A correction is a new issue beside the original.

## Corrections

- The wrong artifact is held, and so is everything that depends on it. `affectedBy` lists the dependents. An index with a missing or circular dependency is refused, so a partial list never looks complete.
- A later revision of a figure that was right when used is not an error, and recalls nothing.
- A correction names the exact held artifact, records exact deltas and both decisions, and needs an approver other than its preparer.
- The original is never served as current again. Readers get a notice naming its replacement. A corrected artifact that is found wrong later is held again.
- `closureGaps` lists what is still open. A delivery attempt is not an acknowledgment, and neither is an answer to an earlier notice. A held recipient copy with no notices at all is a gap. An unreachable recipient stays visible and does not block closure.

## Not done

- No scheduler, durable job, inbox, stored index or UI. Concurrent writers need a database constraint on the occurrence key.
- Only the month-end cadence exists.
- Caller-supplied times, permissions and identities are trusted here. A service must supply them.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/report-schedules.test.ts src/domain/error-corrections.test.ts
```
