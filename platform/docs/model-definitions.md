# Saved model definitions (#1542)

`createModelDefinitions` (`apps/api/src/model-definition-versions.ts`) saves versions of a model definition for one project, on migration `0051`. The project backtest routes use it (`project-backtests.md`).

**What a definition says.** Typed inputs (currency and minor units or a rate, sign, timing, range, uncertainty, source), formulas from a closed list of operations, constraints, outputs and pinned dependencies. There is no field for code, a script or a file. A formula uses inputs and earlier formulas only, so it cannot loop, and it cannot mix currencies or scales.

**Saving.** A save names the newest version the editor saw and the version they started from. If someone saved meanwhile, it is refused with who, why and what changed. Starting from an older version makes a new draft at the end; nothing is overwritten.

**Approval.** A reviewer who did not write the content approves it. The approval follows the content: changing only the notes keeps it, and any other change, including a label, makes a draft. It means "reviewed", not permission to run a model or use its numbers.

**Calculating from an approved version.** `approvedInput` returns the request a pinned Python model may run on. The version must be approved at that moment and must list the input's digest and model version as a dependency. A different input is a different dependency, so it needs a new version and a new approval. `approved_sensitivity` (`gefi_quant/venture_sensitivity.py`) accepts only such a request and copies the version and reviewer into its result.

**Replay.** `replayDefinition` recomputes a sealed package, then runs a candidate on the same inputs. A material change or a dependency that is not exactly the packaged one blocks the old approval and gives a new side-by-side comparison. Outputs whose unit changed are shown but never called equal.

## Saved runs

`createApprovedRuns` in `apps/api/src/approved-runs.ts` runs a pinned calculation and saves the result (migration 0052).

- The caller sends a request key, a definition version, the input and the changes. Any other field is refused, so a caller cannot send its own approved request. The server builds that from the stored definition.
- The approval is checked in the transaction that records the attempt, and the calculation starts straight after it commits. Retries go through the same check.
- The database checks again as the attempt is inserted, under a lock shared with new reviews. A withdrawal that is already being written finishes first and blocks the run.
- The attempt records the review that allowed it, chosen by the database, with the digests of the Python modules and the interpreter.
- A result must name the same definition, model version and input, or the attempt is saved as failed.
- One request key gives one calculation. A repeat returns the saved attempt. The same key with another request is refused.
- An attempt with no outcome after 60 seconds is shown as abandoned. It stays in the history and a retry is a new attempt.
- Attempts and outcomes cannot be changed or deleted.

Run the tests with `bash scripts/test-approved-runs.sh`.

## Limits

- `approvedInput` hands out a request without recording anything, and a request already handed out is not recalled. Saved runs do not use it: they build their own.
- Withdrawing an approval does not stop a calculation that has already started. Its result is saved and shown as `approvalNow: "withdrawn"`.
- The request is not signed. Code that can call the Python function directly could make one up. The only HTTP route that starts a saved run is for project backtests (`project-backtests.md`).
- Only the venture sensitivity calculation and project backtests can be run and saved this way.
- The definition's own formulas are not checked against the pinned model's input.
- Six operations over single values: no time series, tables or solver. The three-statement reference is separate Python code.
- The existing `/models/builder` screen and `domain_model_versions` are unchanged.
- All tests use synthetic definitions.
