# GF-M67 / GF-M68 ranking defect packet (S15-T15)

Refs #179 (GF-M67 Multifactor Ranking Engine) and #180 (GF-M68 Momentum Factor Screener).

This packet is policy-neutral. It reproduces the defects that #180 reported on 13 Dec, shows that two of them also reach
GF-M67, and lists the options each owner has. **Nothing is decided here.** No producer, `ranking_eval.py`, declaration,
protocol or retained result is changed. The 1.0.0 behaviour is pinned by a characterisation test so that it stays
readable after any successor lands.

- Base: `origin/main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`.
- Test: `platform/services/quant-engine/tests/test_gfm68_ranking_defect_characterisation.py` (standard library only,
  21 tests, about 0.01 s). Its name does not match `test_m6[1-8]_*.py`, so `python3 ci/run.py python` collects it in
  `python-quant-engine-tests` without a CI edit. `packages/calc/src/cash-flow.test.ts` also collects it under a bare
  interpreter.
- Pinned sources, SHA-256 on the base. These are the values the 1.0.0 declarations and the retained GF-M67-WF attempts
  record (all under `platform/services/quant-engine/gefi_quant/`):
  - `ranking_eval.py` `b35983814f82d99661e54b0855cc8546c1551987714612bf613dde7c96e4f7f7`
  - `momentum_screener.py` `2851407c66935b3a911cf180a8e07b21c687df992ba501564d344a7cd28db55d`
  - `momentum_point_in_time.py` `46216b3d6d946d709c0aa9cb7c330a2bfc55a1f038c20c1c93122db82d0041c6`
  - `multifactor_ranking.py` `b793936470d988da2599e5684b6bb72164ed9993dba2416db7b3b47d799da055`

The test vectors are small synthetic inputs rebuilt from the written descriptions in #180. They are **not** the F01–F27
regression snapshot. They have no F-IDs and no hashes. S08 owns that snapshot through #1241, and its fixture bytes are
not in the repository. When #1241 lands, its historical expectations should agree with the ones pinned here. Any
difference is a finding for S08, and neither file is edited to make them agree.

## Reproduced defects (1.0.0, on `7ea8ec55`)

Each row names the test that pins the historical output and the policy label it carries in the test's `POLICY` register.
`must_change` means a successor must not give this output. `must_refuse` means a successor must refuse with a named
reason. `unchanged` marks a control case that a successor must reproduce.

| # | Defect | Where (file:line) | Historical 1.0.0 output | Test | Label |
| --- | --- | --- | --- | --- | --- |
| D1 | One split as one record (control) | `momentum_screener.py:110` | A 0, B +1/20, B first | `test_direct_single_split_record`, `test_prepared_single_split_record` | unchanged |
| D2 | Identical split row twice, direct route | `momentum_screener.py:97-113` (every row multiplies the factor) | A +100 %, A first, `computed_provisional` | `test_direct_identical_split_row_twice` | must_change |
| D3 | Same split under `sourceId` `one` and `vendorB` | direct `momentum_screener.py:97-113`; prepared `momentum_point_in_time.py:111` (latest per `sourceId`, not per event) | A +100 %, A first, both records included, nothing excluded | `test_direct_same_split_under_two_source_ids`, `test_prepared_same_split_under_two_record_ids` | must_change |
| D4 | Same record ID twice, prepared route (control) | `momentum_point_in_time.py:51` | `ValueError("Invalid or duplicate availability identity")` | `test_prepared_same_record_id_twice` | unchanged (stays refused) |
| D5 | Two records for one event with different ratios (2 and 3) | as D3 | ratios multiplied: A +200 %, A first, nothing refused | `test_direct_conflicting_ratios_for_one_event`, `test_prepared_conflicting_ratios_for_one_event` | must_refuse |
| D6 | Tied scores straddling the bucket boundary | `ranking_eval.py:59` (sorted on score only; ties keep input order, and callers pass ID order) | four tied scores, two buckets, six outcome assignments: spread +0.2 once, 0.0 four times, −0.2 once. Rank correlation `null` every time | `test_screener_tied_scores_spread_depends_on_labels`, `test_shared_quantile_spread_ties_follow_input_order` | must_change |
| D7 | Row reversal with tied scores (control) | the screener sorts rows by ID | evaluation identical under reversal | `test_screener_tied_scores_row_reversal_is_invariant` | unchanged |
| D8 | Negative `roundTripCost` accepted | `momentum_screener.py:223`; `ranking_eval.py:66` | gross 0.0, net +0.01 with cost −0.01 | `test_screener_negative_round_trip_cost_accepted` | must_refuse |
| D9 | Positive `roundTripCost` (control) | as D8 | gross 0.0, net −0.01 with cost 0.01 | `test_screener_positive_round_trip_cost` | unchanged |
| D10 | Two expectation snapshots on the same date | `momentum_screener.py:152` (`max` keeps the first supplied) | forward order: A surprise +1, A first; reversed: A −1, B first | `test_direct_same_date_expectations_follow_row_order` | must_change |
| D11 | Two announcements on the same date | `momentum_screener.py:142` (strict `>` keeps the first supplied) | forward: period P1, A +1, A first; reversed: P2, A −1, B first | `test_direct_same_date_announcements_follow_row_order` | must_change |
| D12 | Equal publication and availability times in the adapter | `momentum_point_in_time.py:79` (tie broken by `recordId`) | IDs `high`/`low`: `low` kept, A −10 %, B first; renaming `high` to `zHigh` keeps `zHigh`, A +10 %, A first | `test_prepared_equal_times_follow_record_id_spelling` | must_change |
| D13 | Zero market-index start close | `momentum_screener.py:201` (`ret = b[1] / a[1] - 1`) | untyped `ZeroDivisionError`, not a `NumericalError` | `test_zero_market_index_start_close_raises_untyped_error` | must_change |
| D14 | GF-M67 tied scores | `multifactor_ranking.py:170-173` calls the same `quantile_spread` on rows in ID order | four tied (degenerate z = 0) scores: the same +0.2 / 0.0 / −0.2 pattern; tie group `[A, B, C, D]` and rank IC `null` are reported correctly | `test_multifactor_tied_scores_spread_depends_on_labels` | must_change (subject to the GF-M67 owner) |
| D15 | GF-M67 negative cost | `multifactor_ranking.py:173` | gross 0.0, net +0.01 with cost −0.01 | `test_multifactor_negative_round_trip_cost_accepted` | must_refuse (subject to the GF-M67 owner) |

Not reproduced here, deliberately:

- F03/F21: a split applied to prices that are already adjusted. 1.0.0 cannot detect this without a price-basis label
  (decision O4).
- Dividends and other corporate actions. 1.0.0 declares them out of scope.

## Impact on GF-M67 while `ranking_eval.py` is shared

- `multifactor-ranking-1.0.0` reaches D6 and D8 through its single-cross-section `evaluation` (D14 and D15). The
  ranking itself is correct. Tie groups are reported, ranks are competition ranks, and the rank IC is `null` for
  constant scores. Only the bucket spread depends on labels.
- The GF-M67 walk-forward harness (`ranking_walk_forward.py:64-88`) also calls `quantile_spread`. It already refuses a
  negative cost with `COST_DOMAIN` (`ranking_walk_forward.py:103-104`). That is a useful precedent for D8 and D15. Its
  tie behaviour is the same as D6. The comment at line 72 says so, and the result is deterministic because IDs are
  sorted.
- The retained GF-M67-WF attempts record `ranking_eval.py` SHA-256 `b3598381…e4f7f7` in `sourceSha256`
  (`platform/evaluation/results/gfm67-ranking-walk-forward/final-attempt-1.json`). Both 1.0.0 declarations also pin
  it. **Editing `ranking_eval.quantile_spread` in place would break the byte-level readback of those retained
  attempts and declarations.** A tie or cost change therefore has to be a new function or module under a successor
  version. The existing function stays as it is.

## Owner decisions, with options (not decided)

Decision owner for every item: the repository owner as GF-M68 model owner (Quant models), per #180 "Owner decisions".
O2 also needs the GF-M67 (#179) model owner's agreement. No owner answer has been posted. The latest comment on #180 is
the 13 Dec CI research packet, posted 14 Dec 00:36Z. Defaults are **not** applied.

| ID | Question | Options | Consequence for the tests |
| --- | --- | --- | --- |
| O1 | Make successor versions of the screener and the adapter at all? | (a) yes, `momentum-screener-1.1.0` and `momentum-pit-availability-1.1.0`; (b) no: record the defects as declared limitations of 1.0.0 and do not admit GF-M68 | (a) a new test module asserts the labels; this module stays and pins 1.0.0. (b) this module is the record |
| O1a | Duplicate economic split (same security, ex-date and ratio under several IDs): D2, D3 | (a) merge: apply once and report the merged IDs; (b) refuse with a named reason, such as `DUPLICATE_CORPORATE_ACTION_EVENT` | either way, A must not report +100 % |
| O1b | Conflicting ratios for one event: D5 | refuse, for example `CONFLICTING_CORPORATE_ACTION_EVENT`. #180 acceptance already requires refusal, so the only open choice is the code name | D5 becomes a refusal |
| O2 | Ties straddling a bucket boundary: D6, D14 | (a) withhold the spread with an explicit reason, such as `quantiles: {status: "withheld_tie_straddles_bucket_boundary"}`; (b) a deterministic rule that ignores identifiers, such as splitting a straddling tie group fractionally across buckets (each member weighted by its share); (c) a separate GF-M68-only function, leaving GF-M67 on the current helper | (a) and (b) need GF-M67 owner agreement if GF-M67 adopts them. All three need a new function; `quantile_spread` is unchanged (see Impact) |
| O3 | Same-date expectations, announcements and adapter records: D10–D12 | (a) a declared rule that ignores identifiers, for example refusing when values differ and merging when they are identical; (b) always refuse as ambiguous | the result is invariant under reversal and renaming, or refused |
| O4 | Price-basis label (`raw` or `adjusted`) so that F03/F21 can be refused | (a) a required label in the successor input schema; (b) no label, kept as a declared limitation | (a) needs S09 schema and declaration work |
| O5 | Negative `roundTripCost`: D8, D15 | refuse with `COST_DOMAIN`, as `ranking_walk_forward.py` already does | D8 refused; D9 unchanged |
| O6 | Zero (or non-positive) market-index close: D13 | (a) a typed refusal, `NumericalError("PRICE_DOMAIN", "market.close")`, matching how security closes are treated; (b) `crashRegime.status = "unavailable_nonpositive_index_close"` | either way, no `ZeroDivisionError` |

Proposed successor identifiers. These are options only, not registered and not decided:

- `momentum-screener-1.1.0`
- `momentum-pit-availability-1.1.0`
- a new ranking helper, for example `ranking_eval` v2 as a separate function or module. If the GF-M67 owner adopts it,
  that needs a `multifactor-ranking-1.1.0`.

Declaration and catalogue registration is S09's. No new GF-M identifier is involved.

## Mapping from #180 acceptance to this test

| #180 acceptance item | Pinned here (historical 1.0.0) | Still needed |
| --- | --- | --- |
| Owner decisions recorded; GF-M67 owner agrees, or a separate function is used | options O1–O6 | owner answers |
| Successor versions declared; 1.0.0 still reproduces all 27 recorded observations | 1.0.0 behaviour pinned on equivalent synthetic vectors | successor code and declarations (S09); the F01–F27 snapshot (S08/#1241) |
| F18 unchanged, F19 still refused | D1 and D4 controls | assert again against the successor |
| F20 and F04 not A +100 % | D2 and D3 pin today's +100 % | successor per O1a |
| Conflicting same-event ratios refused | D5 pins today's acceptance (+200 %) | successor per O1b |
| F10–F15 spread withheld with a reason | D6 pins the +0.2 / 0 / −0.2 pattern | successor per O2 |
| F06–F09, F24, F25 invariant or refused | D10, D11 and D12 pin today's order and spelling dependence | successor per O3 |
| F16 refused, F17 unchanged | D8 and D9 | successor per O5 |
| Zero index close: typed error | D13 pins `ZeroDivisionError` | successor per O6 |

## What stays blocked, and who decides

- Successor versions and any behaviour change: repository owner (GF-M68 owner). For the shared helper, also the GF-M67
  owner.
- F01–F27 shared regression snapshot with historical and policy expectations: S08, #1241.
- Successor declaration, catalogue registration and model-page availability: S09, with S11/S12/S13 for pages.
- Authorised runs and durable admission: S06 and #82. Permitted dated equity, earnings, expectations and cost data: S07,
  #85 and the repository owner. Scheduled statistical tier: S02.
- Empirical GF-M67 and GF-M68 studies stay `not_run`, and admission stays `not_admitted`. The retained GF-M67-WF
  attempts (development inconclusive, final passed) and the GF-M68 point-in-time attempts (attempt 1 failed 8 of 15,
  attempt 2 passed 15/15) are unchanged.
- The GF-M67 readback named in the brief (PR #949, `/evaluation/ranking-backtest`) is already merged. This slice adds
  nothing to it.
