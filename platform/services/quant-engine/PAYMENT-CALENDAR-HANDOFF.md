# GF-M14 slice 2: corridor calendars, cut-off rollover and value dates (issue #127)

`gefi_quant.payment_calendar.schedule_payments` and `evaluate_arrivals`, version `payment-calendar-1.0.0`. This is a deterministic, model-local scheduling layer for the Cross-Border Payment Router catalogue item. It declares per-corridor business-day calendars and time zones, rolls instructions past the cut-off to the next business day, makes the quote-expiry consequence of that rollover explicit, computes value dates and predicted arrival, and replays predicted against observed arrival with a declared no-rollover baseline. It is recommendation only. No payment is authorised, initiated or transmitted, and every result carries `paymentInitiation: not_supported_recommendation_only`. GF-M14 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`payment-router-1.0.0`, `gefi_quant/payment_router.py`) is unchanged. This slice reuses its `instant` (strict UTC timestamp parser, `INVALID_TIMESTAMP`) and `_text` (UTC formatter). It also reuses `fields`, `identity`, `ratio`, `metadata`, `blocked` and `integer` from `reference_common` / `cash`.

## Scope and inputs
- `calendars` (1–50): `calendarId`, `version`, `utcOffsetMinutes` (-720..840, fixed), `weekendDays` (ISO weekdays 1..7, unique, at most 6), `holidays` (unique ISO dates inside coverage), `coverageStart` / `coverageEnd` (at most 3,660 days).
- `corridors` (1–100): `corridorId`, `sendCalendarId`, `receiveCalendarId`, `cutoffLocalTime`, `openingLocalTime` (must be <= cut-off) and `creditLocalTime` (all `HH:MM`, local to the stated calendar), and `settlementBusinessDays` 0..30.
- `payments` (1–1000): `paymentId`, `corridorId`, `requestTime` (UTC), `quote` (null or `{quoteId, quotedAt, expiresAt}`, with expiresAt > quotedAt).
- `evaluate_arrivals`: `schedule` (the config above, with `requestedAssurance: none`), `observations` `[{paymentId, observedArrival}]` (0–1000, at most one per payment), `onTimeToleranceSeconds` 0..604,800 (declared by the caller), and `baseline: no_rollover`.

## Decision rules (also returned in `rules`)
- Calendar: a date is a business day when its ISO weekday is not a declared weekend day and it is not a declared holiday. A date outside the coverage window is unknown: the payment gets `status: calendar_coverage_exceeded` with the calendar and date. It is never assumed to be a business day.
- Local time = UTC + the calendar's fixed offset. There is no DST and no tz database.
- Cut-off: if the request's sender-local date is a sender business day and the local time is <= the cut-off (to the second), processing is same-day. Otherwise processing rolls to the next sender business day strictly after the local request date. The reason is `non_business_day` or `after_cutoff`, and the skipped dates are listed.
- Execution instant: for a same-day payment, the later of the request time and that day's opening time. For a rolled payment, the opening time on the processing date.
- Value date: a joint business day is a business day in both the sending and receiving calendars. With lag 0, the value date is the first joint business day on or after the processing date. With lag N > 0, it is the N-th joint business day strictly after it.
- Credit time: predicted arrival = the value date at `creditLocalTime` in the receiving offset. If that is before the execution instant, the value date moves to the next joint business day (`creditTimePassedDates`), repeatedly.
- Quote consequence:
  - `withheld_after_request` when quotedAt > requestTime (point in time);
  - `expired_at_request` (`requote_required`);
  - `expires_before_execution` (`requote_required`), with `rolloverCausesExpiry: true` when the quote was still valid at the no-rollover execution (the request time);
  - `valid_at_execution`, with `secondsRemainingAtExecution`;
  - `no_quote_declared`.
- Each payment also reports `requestLocalTime`, `sameDayCutoffUtc` (null on a non-business day), `executionLocalTime`, `predictedArrivalLocal` and the `noRolloverBaseline` schedule.
- No-rollover baseline: the processing date is the sender-local request date and execution is the request time, whatever the cut-off or day. The value-date and credit-time rules are identical, so the baseline isolates the rollover rule.
- Evaluation: `latenessSeconds = observed - predicted` (positive = late), and on time means lateness <= `onTimeToleranceSeconds`. The following are reported per corridor and pooled, for both model and baseline:
  - observed and on-time counts, and the exact on-time rate;
  - the sorted lateness list and the exact frequency distribution;
  - min, max, exact median (the mean of the two middle values when the count is even), exact mean and mean absolute lateness;
  - `modelMinusBaseline` for the on-time rate and mean absolute lateness.
  Unobserved and coverage-exceeded payments are counted but not scored. `rolledObserved` counts scored payments that rolled.
- Ordering: calendars, corridors and payments by id; the distribution by seconds ascending.

## Units and exactness
Instants are UTC `YYYY-MM-DDTHH:MM:SSZ`. Local instants carry the declared offset, and dates are local to their stated calendar. Lateness and quote remaining time are integer seconds. Rates, medians and means are exact `{numerator, denominator}` ratios. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of calendars, corridors or payments.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_INTEGER`, `INVALID_TIME`, `INVALID_TIMESTAMP`, `CALENDAR_COUNT`, `DUPLICATE_CALENDAR_ID`, `COVERAGE_WINDOW`, `WEEKEND_POLICY`, `HOLIDAY_COUNT`, `DUPLICATE_HOLIDAY`, `HOLIDAY_OUTSIDE_COVERAGE`, `CORRIDOR_COUNT`, `DUPLICATE_CORRIDOR_ID`, `UNKNOWN_CALENDAR`, `OPENING_AFTER_CUTOFF`, `PAYMENT_COUNT`, `DUPLICATE_PAYMENT_ID`, `UNKNOWN_CORRIDOR`, `QUOTE_WINDOW`, `BASELINE_POLICY`, `OBSERVATION_COUNT`, `OBSERVATION_UNKNOWN_PAYMENT`, `DUPLICATE_OBSERVATION`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. Calendar coverage gaps and stale quotes are not errors: they are reported as statuses.

## Tests
`tests/test_payment_calendar.py` has 12 methods:
- same-day hand-computed case: 15:00Z = 10:00 New York (UTC-5), value date Tue 03-03, arrival 10:00 JST = 01:00Z. A request before opening executes at the opening time;
- an after-cut-off rollover (16:30 NY) to execution at 13:00Z the next day. The quote expiring at 00:00Z becomes `expires_before_execution` / `requote_required` with `rolloverCausesExpiry`;
- weekend plus declared-holiday skipping (Fri after cut-off to Tue 03-10), and a Saturday `non_business_day` request;
- the cut-off boundary to the second (21:00:00Z same day, 21:00:01Z rolled);
- `credit_time_passed` with lag 0 across time zones, and a receiving-side holiday moving the value date to Mon 03-23;
- a Friday/Saturday-weekend sender calendar at UTC+4;
- calendar coverage exceeded, reported rather than assumed;
- all quote statuses, including 1,800 seconds remaining;
- hand-computed replay vs the no-rollover baseline:
  - US corridor model lateness [-600, 0, 1800] gives on-time 2/3, mean 400 and MAE 800; the baseline [1800, 85800, 86400] gives on-time 0 and MAE 58000;
  - pooled on-time is 3/4 vs 1/4, and the pooled baseline median is 43800;
  - one payment is unobserved and one is coverage-excluded;
- specific error codes;
- `proof_required` blocked for both entry points;
- immutability and independence from input order.

Observed results: 12/12 for the module. The full quant suite ran 690 tests, all OK; that count includes other concurrently added slices.

## Not claimed
No payment is initiated and no arrival is guaranteed: the schedule follows declared rules only. The calendars, offsets, cut-offs, lags and credit times are declared by the caller and are not checked against any registry. DST is not modelled. Only the two declared corridor calendars form joint business days; intermediary-bank or currency-settlement calendars are not modelled unless they are declared as one of those. Lateness statistics describe the replayed fixtures only. They are not settlement calibration evidence or a delay model. No on-time tolerance or acceptance threshold is invented; the tolerance is a caller input. No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations

Two entries share the version `payment-calendar-1.0.0`, so each declaration has its own name:

- `declarations/payment-calendar-schedule-1.0.0.json` declares `schedule_payments`.
- `declarations/payment-calendar-arrivals-1.0.0.json` declares `evaluate_arrivals`.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M14 stays `not_run`.

Two limits are recorded in the declarations. The producer is unchanged.

- Dates must be in years 1001 to 9998. Near year 1 or year 9999 the producer can raise an untyped `OverflowError`. Before year 1000 it prints the year with fewer than four digits.
- `evaluate_arrivals` accepts an observed arrival before the payment request and scores it as on time. Remove such records before the call.

### Corrected version 1.1.0

`gefi_quant/payment_arrivals_110.py` calls `evaluate_arrivals` unchanged and refuses an observed arrival before the payment request (`ARRIVAL_BEFORE_REQUEST`). Version 1.0.0 scored it as on time.
