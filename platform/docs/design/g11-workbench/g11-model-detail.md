# G11 · Public model detail: field-to-source table and evidence states (draft)

> **Draft, blocked.** The comment on #328 (CMT-15) makes this board apply once #1277 (the model evidence register) has merged and #1259 is exported. On 14 Dec 2026 #1277 has no PR and the #1259 export is draft PR #1342, so the register path and field names below are **placeholders**. They use the minimal entry `ModelRegisterEntry` that #1289 defines (PR #1341), which #1277 is asked to conform to. This is a specification written from the served page and repository records. It is not a Claude Design export, and it has not been rendered or browser-tested. Do not implement it before #1277 merges; #1280 PR 1 implements the evidence fields.

**Issues:** #328 #1280 #1259 #1277 #1289 #1227 · **Route:** `/explore/models/[slug]` (already mapped to #328 in `template-coverage.ts`; no new row).

## The three answers, never one badge

1. **Can it run here?** Two separate facts. In the browser, catalogue `inventory.ts` availability (`run`, `sample`, `spec`, `down`). In a project, catalogue availability plus the viewer's project activation (`modelDisplayLabel(entry, activation)` returns "Runnable in this project" only with an implemented entry, a passed experiment and an active activation).
2. **What evidence exists, for which version and when?** Register `evidenceState` as the #1259 model chip, then one row per experiment attempt and reference study (G11-S04, G11-S05).
3. **What kind of result is shown?** The #1259 result-origin label beside any worked result.

## Field-to-source table

A source of "None" means the element is drawn with no value.

| Element | Source | Today on `main` (`7ea8ec55`) | This board |
|---|---|---|---|
| Breadcrumb, name | `catalogue-definitions.json` via `inventory.ts` | Shown | Unchanged |
| Question | `inventory.ts` QUESTIONS | Shown where written | Unchanged; absent → no line |
| Summary | `model-leads.json` | Shown where written | Unchanged; absent → "The summary for this specification hasn't been written yet." |
| Browser availability chip | `inventory.ts` availability, labelled by #1289 `public_availability` | `AVAILABILITY_LABEL` | #1289 label (for example "Research specification") |
| Project run eligibility | Catalogue availability + project activation (`/v1/projects/…` activation status), #1289 `activation_status` | "Not runnable" on every generic page | Signed out: no chip. Signed in, no activation: "Not activated in this project". Denied: "Restricted · no access to this result" with a link to `/workspace/access` |
| Evidence chip | Register `evidenceState` → `modelDisplayLabel` | Slug branches; "Not evaluated" fallback | #1259 model chip; register unreadable → "Evidence not loaded" |
| Experiment attempts (id, version, outcome, date) | Register experiment attempts *(field names pending #1277)* | None | One row per attempt; a retry never hides an earlier attempt |
| Reference studies and disagreement | Register studies and the #1227 pairs *(pending #1277)* | None | Side by side, same size, weight and position, direction named |
| Current model version | Model-version declaration (#1278 schema) | None | "Current version not declared" until #1278 |
| Evidence for an older version | Register producer version ≠ declared current version | None | "Evaluated for version X; the current version is not evaluated" |
| Worked result (unit, horizon, as-of) | Run or study record by id | None on generic pages | "No worked result recorded" unless a record exists |
| Baseline, changed assumptions | Run or study record | None | None → not drawn |
| Method, inputs | Catalogue; declaration after #1278 | Partly | Unchanged |
| Limitations, permitted use | Study limitations; #1280 model card | None | None → not drawn until a card exists |
| Result origin | #1259 label from the record | None | #1259 origin word (#1255 part 3 open) |
| Privacy line | `/privacy` facts; "Not confirmed yet" when pending | Shown | Unchanged |
| Next action | Availability and register | Hand-written | One action per state below, or why none exists |
| Price, licence, publisher | None (#106) | "No confirmed model price" on Credit Oracle only | Unchanged; nothing added |
| Evidence date | Register generation commit | None | "Evidence as of `<commit>`"; absent → "Date not recorded" |

## States

| State | Availability chip | Evidence chip | Next action |
|---|---|---|---|
| Research specification, no evidence | Research specification | Research specification (`no_admitted_evidence`, catalogue planned) | Read the method |
| Summary missing | as recorded | as recorded | Read the method |
| Sample available | Sample result shown | as recorded | Open the sample |
| Available to run | Runs in this browser | as recorded | Run in the browser |
| Passed, not runnable | as recorded | Synthetic experiment passed | Request access (does not run) |
| Failed | as recorded | Experiment failed | Read the failed criterion |
| Inconclusive | as recorded | Experiment inconclusive | Read why it was not decided |
| Blocked | as recorded | Experiment blocked | Read the blocking reason |
| Not run | as recorded | Experiment not run | None; says why |
| Reference studies only | as recorded | Reference studies only | Read each study |
| Experiment and study disagree | as recorded | both, side by side | Read both records |
| Older version | as recorded | outcome, marked "earlier version" | Read the evaluated version |
| Temporarily unavailable | Temporarily unavailable | unchanged | Reason shown |
| Register not loaded | as recorded | Evidence not loaded | Reload |
| Not found | none | none | Back to models |
| Signed in, no project may run it (denied) | as recorded | as recorded | Open `/workspace/access` |

Worked examples are GF-M32 and GF-M64 exactly as in [`g11-status.md`](g11-status.md) G11-S04, with each record's commit printed at export.

## Checked by hand versus design-only

- Checked by hand: this file against every category of the closing must-not-show list in the #328 CMT-15 prompt. No category appears. `python3 platform/ci/design_claims.py platform/docs/design/g11-workbench` reports no match.
- Design-only: every state and layout (1440, 1024, 390, 320 px; double-size zoom; the three answers in the first screen at 390 px), keyboard order, and the data file `data/g11-model-detail.json` (not written: its fields wait for #1277).
