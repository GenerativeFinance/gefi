# Scenario Studio generation handoff

The controller at `/scenarios#controlled-stress-comparison` reads the public
ENG-28 worked pair. The pair retains its original cashflow-generator-1.3.1
outputs, 40 paths per condition, and `experimentStatus: not_run`. The URL
parameters `workedBase`, `workedCompare`, and `workedPath` select presentation
order and one recorded draw. They carry no execution authority. The separate
1.3.0 reference display and registered experiment keep their own identities.

## Generation capability still required

The canonical model registry’s `POST /v1/projects/:projectId/model-registry/:versionId/runs`
currently runs the allowlisted valuation producers. Exact-cash execution uses
its own route. Scenario Studio still needs an owner-approved entry point
for monthly cash-flow generation, with the following bindings.

- **Admission.** Resolve the authenticated tenant and project, a current activation
  of the admitted model definition/version and engine, and the rights to use
  every complete history snapshot for generation and the requested output.
  Use the existing `RunManifest` with exact `sourceRevision`, `sourceDigest`,
  `environmentDigest`, `engine`, `numericalSemanticsId` and `policies`.
  Each dataset binding must retain its `datasetId`, `snapshotId`,
  `snapshotDigest`, `schemaDigest`, and `policyDigest`. The worker must read
  those exact authorized bytes or participant-local records.
- **Parameters.** Freeze the consecutive monthly history and its information
  cutoff, minimum history requirement, method, currency and minor-unit exponent,
  opening cash in exact integer minor units, forecast origin and horizon, explicit
  condition flags for each month, path count, exact decimal int64 seed, and
  nonnegative operating flows with the cash identity and financing excluded.
  Capture them or immutable input references in `RunManifest.body.parameters`
  together with requested assurance and bounded resource ceilings. The displayed
  study summary omits the input observations needed to execute a request.
- **Execution.** Return a durable scoped `JobSpec` bound to the `runId` and
  `manifestId`. Provide current-authorized job status and cancellation, retry
  lineage through `Attempt.id` and `parentAttemptId`, and explicit blocked,
  failed and canceled outcomes. An activation or a saved form alone supplies
  no completed attempt.
- **Readback.** Return an authorized `OutputReceipt` with `scope`, `runId`,
  `attemptId`, `manifestId`, `modelVersionId` and `artifact` identity
  (`id`, `sha256`, `mediaType`, `bytes`). On read and export, recheck current
  rights and verify the receipt and output bytes against that exact attempt.
  The versioned output needs the complete path population, reporting months,
  exact amounts and units, method and conditioning semantics, quantile rule,
  separate computation, experiment, and assurance states, and limitations.
  The UI must withhold incomplete output and incompatible comparisons rather
  than substituting the public worked pair.

These are requirements for an owner-approved composition of the existing
contracts. The configuration form remains an unsubmitted draft until that
composition and its authorization, recovery and byte-identity tests exist.
