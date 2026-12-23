# Saved model definitions (#1542)

`createModelDefinitions` (`apps/api/src/model-definition-versions.ts`) saves versions of a model definition for one project, on migration `0042`. No route or screen uses it yet.

**What a definition says.** Typed inputs (currency and minor units or a rate, sign, timing, range, uncertainty, source), formulas from a closed list of operations, constraints, outputs and pinned dependencies. There is no field for code, a script or a file. A formula uses inputs and earlier formulas only, so it cannot loop, and it cannot mix currencies or scales.

**Saving.** A save names the newest version the editor saw and the version they started from. If someone saved meanwhile, it is refused with who, why and what changed. Starting from an older version makes a new draft at the end; nothing is overwritten.

**Approval.** A reviewer who did not write the content approves it. The approval follows the content: changing only the notes keeps it, and any other change, including a label, makes a draft. It means "reviewed", not permission to run a model or use its numbers.

**Replay.** `replayDefinition` recomputes a sealed package, then runs a candidate on the same inputs. A material change or a dependency that is not exactly the packaged one blocks the old approval and gives a new side-by-side comparison. Outputs whose unit changed are shown but never called equal.

## Limits

- Six operations over single values: no time series, tables or solver. The three-statement reference is separate Python code.
- The existing `/models/builder` screen and `domain_model_versions` are unchanged.
- All tests use synthetic definitions.
