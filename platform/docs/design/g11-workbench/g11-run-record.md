# G11 · Run record: where a result came from

> Board specification for implementation (#1260). Written from repository records and the evidence bundle contract; not exported from a design canvas. No screen here has been rendered or tested in a browser. #1292 builds the page.

**Route:** `/workspace/runs?project=<project id>&run=<run id>` (proposed) · **File:** `(services)/workspace/runs/page.tsx`

**Contracts:** `packages/schemas/src/domain/evidence-bundle.ts` (#1262) and `apps/web/src/lib/m8/run-record.ts` (#1292). Tables marked "generated" come from [`data/g11-run-record.json`](data/g11-run-record.json). Change the source or `apps/web/scripts/run-record-board.mjs`, then run it with `--write`; do not edit them here.

**Decided:** the result-origin words and what closes a design issue ([#1255 part 3](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201), 24 December 2026).

## Who uses it

A reviewer decides whether the evidence is complete enough to approve or reject a result. The analyst who ran the model checks what is missing before asking. The project owner grants access and permission to run.

| Role | Can do here | API permission |
|---|---|---|
| Analyst | Read the record; ask the owner to run again | project read; run creation needs a current run grant |
| Reviewer | Read the record; follow the link to the review | project read; the decision itself is #98 and #1264 |
| Project owner | Read the record; manage access elsewhere | project read |
| Anyone without a current grant | See an access message and no record content | none |

The page reads permissions from the service. It never hides a control only because of a role name held in the browser.

## Journey

1. See which run this is and what state it is in: `G11-S10`
2. See how far it has got and who acts next: `G11-S11`
3. Check the twelve evidence items: `G11-S12` and `G11-S13`
4. Read stored evidence, or ask for a new run: `G11-S14`
5. Quote the record exactly: `G11-S15`
6. Compare it with another run: `G11-S16`

## Screens

### G11-S10 · Header

In reading order: run id as the page heading; result-origin label; outcome chip with its reason; model and version; input snapshot, or "No dataset: inputs entered by the analyst"; cutoff; review state; bundle digest.

- The origin label and outcome chip are the `G11-S02` and `G11-S03` components, unchanged.
- A study record has no run id. Its heading is the model name and "recorded study"; its identity is the study id and protocol digest, and the run id reads "Not recorded for this run".
- Without a bundle, the digest line reads "No evidence bundle". It is never blank.

### G11-S11 · Stages

An ordered list, not a progress bar. Each stage shows its state in words and, when someone must act, who.

| Stage | Done when | Not done | Does not apply |
|---|---|---|---|
| Inputs recorded | the run read returns a `manifestId` | "Not recorded for this run" | never |
| Calculated | the attempt has a stored output receipt | "No output stored" with the outcome reason | never |
| Checked | attempt evidence has a status other than `not_run` | "Not run" | "Not applicable to this model" when no check is registered |
| Awaiting review | a review was requested and none is current | names the reviewer role | "No review requested" |
| Reviewed | `items.review` is bound | the review reason text below | as above |

A failed check still completes the stage "Checked"; the outcome chip carries the failure. "Awaiting review" needs a requested-review read from #1264. Until then the page prints "Review requests are not available yet" and does not guess.

### G11-S12 · Evidence items

One section with twelve rows in contract order, grouped under four headings: What ran (1, 4, 5, 6) · What it read (2, 3) · What was checked (7, 8, 9, 10) · Who decided and how to repeat it (11, 12). Groups keep the item numbers, so a reviewer can cite "item 9".

Each row has the item name, its value or "Not recorded for this run", the reason, and a "Show record ids" disclosure listing kind, id and full SHA-256 for every reference.

Generated: the twelve items and their source fields.

<!-- generated:items -->
| # | Item | Bundle field | Record kinds it can hold | Read from |
|---|---|---|---|---|
| 1 | Model and version | `items.modelVersion` | `model_version`, `engine` | manifest `modelDefinitionId`, `modelVersionId`, `engine` |
| 2 | Dataset snapshot and rights record | `items.datasets` | `dataset_snapshot`, `dataset_policy` | manifest `datasets[]`: `snapshotId`, `snapshotDigest`, `datasetId`, `policyDigest` |
| 3 | Cutoff and split | `items.cutoffAndSplit` | `protocol`, `cutoff`, `split` | a study's protocol file, or version-2 manifest `cutoff` and `split` |
| 4 | Configuration and assumptions | `items.configuration` | `configuration`, `input` | result `configurationDigest`; version-2 manifest `inputs[]` |
| 5 | Runtime and dependencies | `items.runtime` | `source`, `environment`, `dependencies` | manifest `sourceRevision`, `sourceDigest`, `environmentDigest`; version-2 `dependencies` |
| 6 | Seed and runtime profile | `items.randomness` | `randomness`, `runtime_profile` | version-2 manifest `randomness`, `runtimeProfile` |
| 7 | Schema validation | `items.validation` | `manifest`, `plan`, `attempt`, `result`, `receipt`, `artifact` | each stored record that passed its closed schema |
| 8 | Redacted logs | `items.logs` | none | none: no record type exists |
| 9 | Baseline and benchmark | `items.baseline` | `baseline` | a study's protocol `baseline` |
| 10 | Limitations and failure state | `items.outcome` | `outcome` | result `wire.status`, `wire.reason`, `states`, `limitations` |
| 11 | Reviewer decision | `items.review` | `review.numerical_validation`, `review.scientific_evaluation`, `review.research_use`, `review.paper_use` | `ReviewRecord` whose `subjectDigest` is this bundle's |
| 12 | Reproduction command | `items.reproduction` | `reproduction` | `Reproduction`: `replayClass`, `command` |
<!-- /generated:items -->

Generated: the reason printed for each absent item.

<!-- generated:reasons -->
| Contract reason | Printed text |
|---|---|
| `no_dataset_input` | No dataset: inputs entered by the analyst. |
| `cutoff_or_split_not_recorded` | The run manifest does not record both a cutoff and a data split. |
| `randomness_not_declared` | This manifest version does not declare a seed or a runtime profile. |
| `logs_not_recorded` | No run kind records redacted logs yet. |
| `baseline_not_recorded` | Only a registered study names a baseline. |
| `not_reviewed` | No review decision is recorded. |
| `review_scope_not_recorded` | A review exists, but it was recorded without a scope, so it cannot fill this item. |
| `review_stale` | The evidence changed after the review. A new review is needed. |
| `reproduction_not_available` | No way to repeat this kind of run is recorded. |
<!-- /generated:reasons -->

### G11-S13 · Logs

Always "Not recorded for this run" with the reason above. A link to `/deployments/jobs` sits beneath it, labelled "Preview · synthetic job snapshots". It must not suggest that those snapshots belong to this run.

### G11-S14 · Read back or run again

Two regions with separate headings, buttons and result areas.

| | Read stored evidence | Ask the owner to run again |
|---|---|---|
| What it does | Fetches stored records and compares the output digest with its receipt | Sends a new run request with a new idempotency key |
| Request | `GET` only | one `POST` per press |
| Calculates anything | No | Yes, on the service |
| Result area | "Read result" | "New run result" |
| Changes this record | No | No; the new run has its own id |
| When not permitted | not shown without project read | the button stays, disabled, with "You need permission to run models in this project" |

One control never fills the other's result area. A new run is never called a reproduction. Only an attempt with `parentAttemptId` is a replay, and its outcome is its own.

### G11-S15 · Provenance strip

Shown at the foot of every state that shows record content: record id, service name and API version, time read in UTC, viewer's role as returned by the service, and "Shows stored records for one run. It does not approve or validate the model."

If the service does not return a field, the strip prints "Not returned" for it.

### G11-S16 · History and comparison

History lists the runs of the model version, newest first: run id, time and outcome. It reads `GET /v1/projects/:projectId/model-registry/:versionId/runs`, which returns valuation runs in pages. That list has no review state, so the column is left out until it does. Comparison takes two run ids and shows one row per evidence item.

- **Same:** both items are bound and their sorted `(kind, id, sha256)` lists are equal.
- **Changed:** both are bound and the lists differ. The row names the kinds that changed.
- **Recorded in one run only:** one is bound and the other absent. The row prints the absent reason.
- **Not recorded in either:** both absent. This is never counted as "same".

Runs of different models are refused with "These runs use different models". No figure from one run is subtracted from another here; #103 owns result comparison.

## States

Generated. "Support on main" says whether the page can produce the state from today's API.

<!-- generated:states -->
| State ID | State | Shown when | Message | Main action | Focus | Support on main |
|---|---|---|---|---|---|---|
| `G11-S10.loading` | Loading | requests in flight | Loading the run record | none | stays where it was | ready |
| `G11-S10.complete` | Complete | `complete: true` | All twelve items are recorded. This does not mean the run passed or was approved. | Ask for a review | page heading on arrival by link | contract has no such run yet |
| `G11-S10.partial` | Partial | `complete: false` | <n> of 12 items recorded. Each missing item says why. | Go to the first missing item | page heading | blocked: no route returns the evidence bundle (#1264) |
| `G11-S10.unsaved` | Not stored | demo or browser-only run | This run is not stored. Most evidence items cannot be shown. | Calculate it in a project | page heading | ready |
| `G11-S10.failed` | Failed, kept | attempt evidence `status: failed` | Failed · <recorded reason>. The attempt and its records are kept. | Read stored evidence | page heading | ready |
| `G11-S10.superseded` | Superseded | no field exists | A corrected run replaces this one. This record stays readable. | Open the corrected run | page heading | blocked: no supersession field |
| `G11-S10.stalereview` | Review out of date | review item absent with `review_stale` | The evidence changed after the review. A new review is needed. | Ask for a new review | review item heading | blocked: no route returns the evidence bundle or a review (#1264) |
| `G11-S10.invalid` | Invalid link | `invalid_link` | This link does not name a project and a run. | Go to your projects | message heading | ready |
| `G11-S10.noaccess` | No current access | `no_current_access` | You do not have access to this project now. The service does not say whether access was removed, expired or never given. | Ask a project owner | message heading | ready |
| `G11-S10.signin` | Session ended | `unavailable` with status 401 | Your session has ended. Nothing from the record is shown. | Sign in again | message heading | ready |
| `G11-S10.notfound` | Not found | `not_found` | Not found or not shared with you. | Check the link with the person who sent it | message heading | ready |
| `G11-S10.unavailable` | Unavailable | `unavailable`, any other status | The run service did not answer. Nothing is shown in its place. | Try again | message heading | ready |
| `G11-S14.idle` | Nothing asked yet | no request made | No stored evidence has been read and no run has been asked for. | Read stored evidence | unchanged | ready |
| `G11-S14.match` | Stored evidence matches | artifact digest equals the receipt's | Stored evidence matches this record. It was read back; nothing was calculated. | Open the stored output | read result | ready |
| `G11-S14.mismatch` | Stored evidence differs | `artifact_*_mismatch` | Stored evidence does not match the opened result. The output is withheld. | Copy the two digests | read result | ready |
| `G11-S14.rerun` | New run recorded | run request accepted, `replayed: false` | New run, not a reproduction. The new run has its own id; this record is unchanged. | Compare the two runs | run-again result | ready |
| `G11-S14.repeated` | Repeated request | `replayed: true` | Stored result for a repeated request. No new run was made. | Open the stored run | run-again result | ready |
| `G11-S14.replay` | Replay attempt | attempt with `parentAttemptId` | A new attempt of this run, listed under the attempt it repeats, with its own outcome. | Compare output digests | run-again result | blocked: valuation replay route (#1265) |
| `G11-S14.refused` | Run again refused | the service refuses the run request | The owner did not run it: <recorded reason>. Nothing was added. | Read stored evidence | run-again result | ready |
| `G11-S16.empty` | No runs yet | no run for this model version | No runs of this model version in this project. | Open the model | unchanged | ready for valuation runs |
| `G11-S16.diff` | Two runs compared | two bundles of one model | <n> items differ. Each row says same, changed, or recorded in one run only. | Open the other run | comparison heading | blocked: no route returns the evidence bundle (#1264) |
<!-- /generated:states -->

Access removed, expired and never granted share one state because the service answers them alike. Telling them apart would need a new API answer, and would reveal that a project exists.

## Three records in one layout

Generated from `fixtures.ts`, the GF-M32 protocol, its declaration and evidence file, and the model evidence register. RUN-2291 and RUN-2292 are fictional demo runs that were never stored. GF-M32 is a real repository study on synthetic inputs, identified by its study id and protocol digest.

<!-- generated:records -->
| Item | RUN-2291 | RUN-2292 | GF-M32 study record |
|---|---|---|---|
| Model and version | MDL-0007 v1.3 | MDL-0007 v1.3 | vc-valuation-1.0.0 · declaration 37d872e340c3799283ce5616777d0f8f0b18487a762ed0d12df73de563ea5268 · producer 9da59aef0cb1cd99f89cbb0e894e8a52cf41cacff189fe75d05d7bcc87e06017 |
| Dataset snapshot and rights record | Not recorded for this run: No dataset: inputs entered by the analyst. | Not recorded for this run: No dataset: inputs entered by the analyst. | Not recorded for this run: No dataset: public synthetic hand-constructed cases; no customer, market or personal data. |
| Cutoff and split | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Frozen reference-study inputs dated 2026-12-04, identified by inputSha256; no data observed after registration enters the population. Test set: every case of the frozen reference study plus the declared perturbation grid. Protocol de3ae0359922a65c796a4ce5cd3cd0fa763ef53cb0f2543d134dda35ff4e536d |
| Configuration and assumptions | ASM-0007 v4 · no changed inputs | ASM-0007 v4 · Revenue growth 0.06 → 0.02 (%/month, as a fraction) | Study vc-valuation-2026-12-04 · 7 cases · input b55dc831329ad93654732eff5d0d6530f76ce3c059e551d01e926214039a9af2 |
| Runtime and dependencies | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: The two study files do not record it, and no evidence bundle for this study is stored in the repository. |
| Seed and runtime profile | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: The two study files do not record it, and no evidence bundle for this study is stored in the repository. |
| Schema validation | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: The two study files do not record it, and no evidence bundle for this study is stored in the repository. |
| Redacted logs | Not recorded for this run: No run kind records redacted logs yet. | Not recorded for this run: No run kind records redacted logs yet. | Not recorded for this run: No run kind records redacted logs yet. |
| Baseline and benchmark | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | independent hand derivation: reference text and checks of vc-valuation-2026-12-04-inputs.json, written before the engine was run on them |
| Limitations and failure state | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Passed in a recorded evidence check · 24 reference checks, 15 executions · No forecast, external benchmark or valuation recommendation. No fractional-year annual compounding in this version. A strategy sensitivity cell is not an observed market price. Complete-workload proof is unsupported. |
| Reviewer decision | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: No review decision is recorded. |
| Reproduction command | Not recorded for this run: Demo run: calculated in the browser and never stored. | Not recorded for this run: Demo run: calculated in the browser and never stored. | python ci/run.py financial (from platform/) · the register calls its replay "exact_reproduction", which is not a replay class of the bundle contract |
<!-- /generated:records -->

The complete state is drawn on a fourth record labelled "Fictional record · not a stored run". No stored run can reach it today, because no run kind records logs.

## Layout and access

| Width | Header | Evidence items | S14 regions | Comparison |
|---|---|---|---|---|
| 1440 px | two columns: identity, then state | group headings on the left, rows on the right | side by side | table |
| 1024 px | one column | one column, groups stacked | side by side | table |
| 390 px | one column, outcome chip first | label above value | stacked, read-back first | one block per item with both values |
| 320 px, and 1280 px at four-times zoom | as 390 px | as 390 px | as 390 px | as 390 px |

- Digests wrap at any character and are never shortened without the full value beside them.
- No part of the page scrolls sideways at 320 px. Double-size text keeps every control visible.
- Structure: one `h1`; `h2` per screen region; stages are an `ol`; items are a `dl` in each group; comparison is a table with row and column headers. The 390 px blocks keep the same order and labels.
- Tab order follows reading order: skip link, shell, header links, item disclosures, read-back button, run-again button, history, provenance links.
- Focus ring #B3AAFF, 2 px, on #0B0E1A or #121628. Targets are at least 24 by 24 px, and buttons 44 px high.
- Results of the two actions are announced through a `role="status"` region next to the button that caused them. Access and mismatch messages use `role="alert"` once. Loading does not move focus.
- Colour repeats what the words say and never carries meaning alone.

## Acceptance tests for #1292

1. **Success path.** Open a stored GF-M32 run by link. The heading takes focus, twelve items are listed, and "Read stored evidence" ends in `G11-S14.match` with only `GET` requests sent.
2. **Failure and recovery.** Answer the run read with 503, see `G11-S10.unavailable` with no record content, press "Try again", and reach the record.
3. Change one byte of the stored artifact: `G11-S14.mismatch`, and no output is offered.
4. Remove the project grant while the record is open, then read again: `G11-S10.noaccess`, and earlier content is cleared.
5. Press "Ask the owner to run again" twice with the same key: one new run id, and the second answer reads "Stored result for a repeated request".
6. Compare two runs where neither recorded a baseline: the row reads "Not recorded in either".
7. A status outside the five known outcomes prints "Not recorded", never "Passed".
8. Repeat 1 and 2 with the keyboard only at 1440, 1024, 390 and 320 px.

## Gaps for other issues

| Gap | Effect here | Owner |
|---|---|---|
| No supersession link between runs | `G11-S10.superseded` cannot be produced | #1262 or #1292 |
| The run list covers valuation runs only and has no review state | `G11-S16` cannot list other kinds of run or show whether a run was reviewed | #1264 and #1292 |
| No route returns a run's evidence bundle | `G11-S10.partial`, `G11-S10.stalereview` and `G11-S16.diff` cannot be produced | #1264 |
| Review requests and decisions are not served | "Awaiting review" and item 11 stay unrecorded | #1264 |
| Valuation replay route | `G11-S14.replay` works for cash runs only | #1265 |
| Demo runs and the GF-M32 study have no bundle, and the contract has no reason code for that | the board uses its own text, kept apart from contract reasons | #1262 |
| `runRecordItems` still says the bundle "has not merged" | the page would show an outdated reason | #1292 |

## Relation to other boards

This board carries the binding part of #103 criterion 3: every displayed result is tied to a run id, or to a study id and protocol digest. Units, sample sizes, periods and uncertainty stay with #103. Review decisions stay with #98, export with #108 and the activity view with #112. `/reviews/cash` is unchanged.

## Checked and not checked

- **Checked by test:** `src/lib/m8/run-record-board.test.mjs` confirms that the data and generated tables match their sources, that every contract item and reason is covered, and that the GF-M32 digests agree across four files.
- **Checked by hand (23 Dec 2026):** the brief's closing "must not appear" list against this file and its data. No category appears. `python3 platform/ci/design_claims.py` passes.
- **Design only:** every screen, layout, focus rule and message. The acceptance tests above are for #1292 and have not been run.
