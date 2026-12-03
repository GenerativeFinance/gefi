# Controlled malformed-input failures

The final invalid-configuration review found arrays/objects in accrual account roles/facility IDs and null/non-list acquisition debt periods could escape as Python TypeErrors or an unrelated unavailable state. A funding-blocked merger could also hide malformed reporting-period objects until the dated-share adapter accessed them, leaking TypeError/KeyError.

The focused fix checks role/ID/container types before set lookup or iteration, and validates the dated adapter's reporting context before reading dates. It preserves all valid numerical outputs, funding/unavailable semantics and the existing API shapes. It adds no fallback figures, accounting relationship or financing policy.

`tests/numerical-validation-before.json` preserves the original failed outcome: only3 of19 explicit expected controlled-error cases matched. `tests/numerical-validation-after.json` records all19 matching their expected NumericalError code, with full inputs/expected/observed exception outputs, source digests, actual commands/runtime and input immutability. The historical failure is retained, not overwritten by the successful retry.

Fresh source `a0f80bccf9ea83f57a163115e7060f44948f34e9`:182 collected Python methods,43 calc tests and calc typecheck pass. All194 complete prior outputs across44 components replay exactly with unchanged inputs, including the transaction/native timing/share/accrual/journal and typed cash producer fixtures. Actual command/environment/source/artifact digests and logs are in `tests/session03-validation-observed.json` and `tests/session03-validation-evidence/`. Full GF-M experiments remain `not_run`; proof remains unsupported.

The nested-action follow-up separately preserves12 additional failed/successful configurations in `tests/numerical-actions-before.json` and `tests/numerical-actions-after.json`. Null/array/string/boolean action records originally leaked AttributeError through the merger, dated-share and accrual adapters. They now produce `FORECAST_DEBT_ACTION_REQUIRED`; all12 pass with unchanged input. The original19-case history is preserved separately.

Final source `8cc7b1a9b2a75ee5f320fc4d4c1a79c9b8fc7e82`:183 Python methods,43 calc tests/typecheck and all194 complete outputs/44 components pass, plus all31 controlled-error cases. Exact commands, logs and digests are in `tests/session03-final-observed.json` and `tests/session03-final-evidence/`.
