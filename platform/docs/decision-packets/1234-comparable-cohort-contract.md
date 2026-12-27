# #1234 · Comparable-cohort rating fixture: reviewable contract

Prepared by temporary session S13 on 14 December 2026 against main `7ea8ec5531817c3022e870ff180d952d09533ff6`.
This is a contract for a **future** developer or data-vendor rating. No such rating exists in `platform/` today, no
leaderboard is added, and nothing here is implemented. Implementation waits for (a) a named component that computes
the rating and (b) an owner priority decision on #1234 (filed P2; research ranks it P1). Existing ratings are covered
separately: `avg_rating` is characterised in `infrastructure/cloudflare/workers/api/src/marketplace-avg-rating.test.ts`
(S13-T19); the legacy leaderboard treatment is an S01/S11 public-site decision (#328).

**Update, 22 December 2026.** Sections 1 to 3 now have an executable reference,
`platform/evaluation/cohort_rating_reference.py`, with cases C1 to C9 in
`platform/evaluation/tests/test_cohort_rating_reference.py`. It is a test reference: nothing imports it
and no rating is computed for a real party. The policy values are required arguments with no default.
Section 5 is unchanged: the component, the priority and the policy values are still the owner's.

## 1. Inputs the fixture may use

Only **admitted outcomes**: an outcome record that names its party (developer or data vendor), the evaluated subject,
the outcome time, the metric and its direction, and an admission reference. Anything else is not an outcome:

| Input | Treatment |
|---|---|
| Admitted outcome | Counted in its party's cohort if its outcome time is inside the shared window. |
| Missing outcome (expected but absent) | Not counted and not imputed. It reduces `n`; it never becomes 0 or a low score. |
| Withdrawn outcome | Excluded from every window that is computed after the withdrawal, and the rank change it causes is reported with cause `withdrawal`. |
| Revised outcome | Only the latest admitted revision counts; the change is reported with cause `revision` and the superseded value is retained in the history, not deleted. |
| Unadmitted, sample, demo or fixture-labelled value | Never counted. |

## 2. Rules the output must satisfy

1. **One window.** Every compared party uses the same `[windowStart, windowEnd)` in UTC. A party whose outcomes span
   a different window is not compared; it is listed as `not_comparable` with reason `window_mismatch`.
2. **Minimum cohort.** A rating is published only when `n ≥ nMin` (owner-set; the fixture parameterises it). Below
   that the party is listed as `insufficient_sample` with its `n`, and no rating or rank is shown.
3. **Sample, range and uncertainty shown.** Each published rating carries `n`, `windowStart`, `windowEnd` and an
   interval. The interval method is an owner decision; the fixture fixes one method per run and names it (for example
   a Wilson interval for a pass rate, or a bootstrap percentile interval with a pinned seed for a mean).
4. **Same metric and direction.** Parties are compared only on one metric with one stated direction.
5. **Stable ties.** Equal ratings receive the same rank, and the listing order among tied parties is by a stable
   key (party id, ascending) so that shuffling the input never changes the output.
6. **Rank change with cause.** Between two computed windows, every rank change names a cause: `new_outcomes`,
   `withdrawal`, `revision`, `window_shift`, `entered_cohort` or `left_cohort`.
7. **No rating from missing outcomes.** A party with zero admitted outcomes in the window has no rating, even if it
   has expected outcomes.
8. **Overlap is reported.** When two parties' intervals overlap, the listing marks them as not distinguishable; it
   does not imply a meaningful order.

## 3. Fixture cases (synthetic parties only)

| Case | Setup | Expected |
|---|---|---|
| C1 identical window | Parties A, B, C each with 30 admitted outcomes in the same window | All three rated with `n = 30`, window and interval |
| C2 tiny sample | Party D with 2 admitted outcomes, `nMin = 10` | D listed `insufficient_sample, n = 2`; no rating, no rank |
| C3 window mismatch | Party E's outcomes all fall in the following month | E listed `not_comparable, window_mismatch` |
| C4 withdrawal | One of A's outcomes withdrawn between run 1 and run 2 | A's `n` falls by one in run 2; any rank change carries cause `withdrawal` |
| C5 revision | One of B's outcomes revised to a new value | Only the revision counts; change carries cause `revision`; old value retained in history |
| C6 tie | A and C have equal ratings | Same rank; order A before C in every shuffle of the input |
| C7 missing outcomes | Party F has 12 expected outcomes, 0 admitted | F listed with no rating; nothing imputed |
| C8 shuffle invariance | Inputs of C1–C7 permuted 50 times with a pinned seed | Byte-identical output each time |
| C9 negative control | Seed one deliberately mixed window (A uses month 1, B month 2) and assert they are compared | The fixture must **fail** and name the mismatched parties |

## 4. Delivery shape when authorized

- A pure function `rateCohort(outcomes, { windowStart, windowEnd, metric, direction, nMin, interval })` in the
  component the owner names, with the fixture above as its unit tests, plus the C9 negative control.
- An informational CI check first. Making it fail `Platform / Required` is a separate proposal after a pilot.
- No marketplace or public presentation change: presentation is #106 and the public site is #328/S11.

## 5. Precise blocker

- **Component:** no developer or data-vendor rating component exists. At `7ea8ec55`, `git grep -n -i "rating" -- platform/`
  finds only disclaimers ("Popularity and ratings are not validation", "not a credit rating") and one
  `FORBIDDEN_RATING_FACTOR` error code, none of which computes a rating. Owner to name where it would live.
- **Priority:** owner decision on #1234 (P2 as filed).
- **Policy values:** `nMin`, interval method and metric/direction are owner decisions; the fixture is parameterised
  and does not choose them.
