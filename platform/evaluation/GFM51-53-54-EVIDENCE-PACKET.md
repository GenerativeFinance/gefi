# GF-M51, GF-M53 and GF-M54 evidence packet — Refs #163 #165 #166

This packet brings together the evidence for the three directional models in one place. It only reads existing
records. It runs no producer, rescores no population and admits no result, and it changes no producer, protocol,
attempt, declaration or shared reader.

- Script: `evaluation/directional_evidence_packet.py`
- Output: `evaluation/packets/gfm51-53-54-directional.json`
- Tests: `evaluation/tests/test_directional_evidence_packet.py` (python evaluation lane)
- GF-M53 shared readback: `apps/api/src/model-results/breakout-retained-reader.test.mjs` (API vitest)

The output sits outside `evaluation/results/` on purpose. `ci/registered-studies.mts` treats every folder there as
a registered study and would refuse one that has no protocol.

```sh
cd platform
python3 evaluation/directional_evidence_packet.py --verify   # exit 0: committed packet regenerates byte-identically
python3 evaluation/directional_evidence_packet.py            # rewrite it (only after a reviewed change to the inputs)
```

## What the packet proves

For each model the packet does four things:

1. **Pins:** it recomputes the SHA-256 of every byte the declaration pins and refuses any mismatch
   (`pin_mismatch:<path>`). That covers the producer and its dependencies, the protocol, the attempts, the
   independent inputs and the archived observations. It also pins three files the declarations do not pin: the
   declaration itself, the GF-M51 `retained-readback.json` and the GF-M54 `reference-python311.json`.
2. **Retained outcomes:** for every registered criterion of each retained attempt, it reads the recorded outcome,
   value, denominator, unit and interval verbatim. It then recomputes the outcome from the registered protocol
   criterion: `eq 0` for the error counts, and the GF-M51 interval rule for `sharpe-difference`. A contradiction is
   refused (`outcome_contradiction`).
3. **No promotion:** the expected status of each record is fixed in the script. A relabelled status, an admission,
   a full-model status other than `not_run`, or a GF-M54 Python 3.11 reference that is no longer failed (or has lost
   its differences) is refused (`retained_status_changed`).
4. **Collected tests:** it maps each named property to its collected unittest ids. The test suite checks that every
   id exists as a `test_` method of that class in that file.

The packet has no clock or revision field, so `--verify` is a byte comparison.

| Model | Named property | Retained criterion (attempt) | Recorded | Value / denominator | Collected tests |
| --- | --- | --- | --- | --- | --- |
| GF-M51 #163 | Position lag | `replay-mismatch-count`, `lookahead-violation-count` (development-attempt-1, final-attempt-1) | passed | 0 / 640 items; 0 / 320 truncations | `test_trend_following.TrendFollowingTests.test_future_bar_perturbation_cannot_change_past_exposure`, `…test_shifted_timestamps_shift_positions_and_leakage_is_detectable`, `test_gfm51_trend_experiment.Market.test_exposure_is_lagged_signal`, `…test_lookahead_check_passes_and_detects`, `test_trend_following_declaration.TrendFollowingDeclarationTests.test_exposure_is_the_lagged_closed_bar_signal` |
| GF-M51 | Roll and parameter refusals | `planted-refusal-failure-count` | passed | 0 / 80 plants | `test_gfm51_trend_experiment.Market.test_plants`, `test_trend_following.TrendFollowingTests.test_contract_roll_continuity` |
| GF-M51 | Primary Sharpe difference | `sharpe-difference` | **inconclusive** (both attempts) | final 0.057642915458113925, interval −0.16637651784937882 to 0.29085863921150834 | `test_gfm51_trend_experiment.Protocol.test_stored_attempts_are_consistent`, `test_trend_following_declaration…test_pins_bind_the_bytes_the_retained_attempts_measured` |
| GF-M53 #165 | Confirmation lag | `timing-errors` (gfm53-event-replay attempt-1) | passed (mechanical) | 0 / 38,755 | `test_breakout.BreakoutTests.test_pre_event_levels_freeze_and_states_appear_only_when_observable`, `test_gfm53_event_replay.BreakoutEventReplayTests.test_prefixes_do_not_backdate_confirmation_or_outcomes`, `…test_next_bar_paper_entry_does_not_use_later_confirmation`, `…test_confirmation_cannot_enter_after_horizon_exhaustion` |
| GF-M53 | Duplicate events | `duplicate-errors` | passed (mechanical) | 0 / 250 (97 suppressed crossings in coverage) | `test_breakout.BreakoutTests.test_duplicates_suppressed_opposite_directions_overlap`, `test_gfm53_event_replay…test_resolution_bar_is_still_suppressed`, `…test_duplicate_daily_timestamps_and_order_are_refused` |
| GF-M53 | Prior-only levels | `prior-level-errors` | passed (mechanical) | 0 / 18,978 | `test_breakout.BreakoutTests.test_future_bars_cannot_change_frozen_event_fields`, `test_gfm53_event_replay…test_hand_levels_confirmation_and_outcome_are_independent`, `…test_future_values_do_not_change_earlier_state_or_levels` |
| GF-M54 #166 | Purged partitions | `purge-errors` (gfm54-purged-replay attempt-1) | passed (mechanical) | 0 / 1,040 | `test_reversal_detector.ReversalDetectorTests.test_purge_and_embargo_prevent_overlapping_target_windows`, `test_gfm54_purged_replay.PurgedReversalReplayTests.test_purge_closed_intervals_catches_touching_boundary`, `…test_outer_origins_do_not_share_target_windows` |
| GF-M54 | Label availability | `label-reference-errors` | passed (mechanical) | 0 / 3,036 | `test_reversal_detector…test_hand_reference_labels_and_confirmation_bars`, `test_gfm54_purged_replay…test_manual_labels_first_confirmation_and_maturity_are_independent` |
| GF-M54 | Feature provenance | `feature-provenance-errors` | passed (mechanical) | 0 / 9,364 | `test_reversal_detector…test_features_read_no_future_bars_and_leakage_trap_detects_future_reads`, `test_gfm54_purged_replay…test_feature_allowlist_excludes_future_only_labels_and_hash` |
| GF-M54 | Future controls | `future-control-errors` | passed (mechanical) | 0 / 22,418 | `test_gfm54_purged_replay…test_shifted_source_with_fresh_digest_is_refused`, `…test_delayed_source_abstains_then_recovers_without_forward_fill` |

The packet also keeps these non-pass records unchanged:

- GF-M51 development and final attempts: both **inconclusive**, `not_admitted`. The final attempt is bound to the
  protocol by its canonical-JSON digest; GF-M53 and GF-M54 are bound by bytes.
- GF-M54 `reference-python311.json`: **failed**, "changed complete observations". It records three last-digit
  binary64 differences:
  - `trainingBaseRateBrier`: 0.13894139886578452 against an archived 0.1389413988657845
  - `brierScore`: 0.010000000000000007 against 0.010000000000000002
  - calibration bin 0 `meanProbability`: 0.10000000000000005 against 0.1

  The producer bytes match the base.

**Shared readbacks.** Each model's study can now be read back through the shared registered-study reader at its
exact bytes:

- GF-M51: `trend-retained-reader.test.mjs`.
- GF-M54: `ci/tests/registered-studies.test.mts`.
- GF-M53: the new consumer-only `breakout-retained-reader.test.mjs`. It reads the protocol `943ab841…` and attempt
  `b6ee1ace…` through the existing `discoverRegisteredStudies` and `experimentCoverage`. The outcome is `passed`,
  `not_admitted`, `experiment: null` and availability `unavailable`. A changed protocol, a re-identified attempt or
  a re-bound protocol digest is refused. The shared reader itself is not edited.

## What it does not prove, and who decides

"Passed" here means passed mechanical criteria on authored synthetic populations. It is not empirical or predictive
performance.

| Blocker | Models | State | Decision owner |
| --- | --- | --- | --- |
| Registered empirical studies on permitted point-in-time price, volume and roll histories | all three | `not_run` | Repository owner and counsel (#85, DEC-04 #1257) |
| Empirical thresholds and retrospective-access policy | all three | undecided; the default was not applied | Repository owner (DEC-05 #1258) |
| Shared admission, registry version, activation, API producer and UI availability (criteria 2, 4 and the UI part of 6) | all three | `not_admitted` | S09, S13 and S12 through #82 |
| Scheduled or release tier for broader statistics (criterion 5), including registering this packet in a CI lane | all three | absent | S02 |
| GF-M51 final per-market rows, window receipts and bootstrap draws | GF-M51 | `sealed_final_rows_not_retained` | Repository owner via S01/S02; recovering them needs a new execution |
| GF-M54 Python 3.11 reference replay | GF-M54 | `failed`, preserved | Repository owner and the S08 numerical-fixture owner; a successor version is needed, and none exists |
| Further shared public page or status edits (PR #744 is merged) | GF-M54 | routed | S11 |

Hand-off items for other owners. None of these is edited here.

- **S02:** add the new Python test to the evaluation lane. `ci/run.py` already discovers `evaluation/tests/test_*.py`,
  so nothing needs registering. Optionally run `directional_evidence_packet.py --verify` in the financial lane.
- **S13:** if the capability register should show this packet, it is read-only JSON at
  `evaluation/packets/gfm51-53-54-directional.json`.

Updating the packet:

- If a declaration, attempt or pinned file changes through its owner's approved successor version, issue a new
  packet version with new pins.
- Do not edit `PINNED` or `EXPECTED` to make a refused packet pass.
