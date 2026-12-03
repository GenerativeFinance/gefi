# Controlled malformed-input failures

The final invalid-configuration review found arrays/objects in accrual account roles/facility IDs and null/non-list acquisition debt periods could escape as Python TypeErrors or an unrelated unavailable state. A funding-blocked merger could also hide malformed reporting-period objects until the dated-share adapter accessed them, leaking TypeError/KeyError.

The focused fix checks role/ID/container types before set lookup or iteration, and validates the dated adapter's reporting context before reading dates. It preserves all valid numerical outputs, funding/unavailable semantics and the existing API shapes. It adds no fallback figures, accounting relationship or financing policy.

`tests/numerical-validation-before.json` preserves the original failed outcome: only3 of19 explicit expected controlled-error cases matched. `tests/numerical-validation-after.json` records all19 matching their expected NumericalError code, with full inputs/expected/observed exception outputs, source digests, actual commands/runtime and input immutability. The historical failure is retained, not overwritten by the successful retry.

Fresh source `a0f80bccf9ea83f57a163115e7060f44948f34e9`:182 collected Python methods,43 calc tests and calc typecheck pass. All194 complete prior outputs across44 components replay exactly with unchanged inputs, including the transaction/native timing/share/accrual/journal and typed cash producer fixtures. Actual command/environment/source/artifact digests and logs are in `tests/session03-validation-observed.json` and `tests/session03-validation-evidence/`. Full GF-M experiments remain `not_run`; proof remains unsupported.
