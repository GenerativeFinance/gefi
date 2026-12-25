# Design-partner workflow-test protocol

Status: **draft revision for owner approval** (Refs #1251). The owner approves a named
revision (the commit of this file) on #1251 before the first partner session. Until then
no partner session runs under this protocol.

This protocol defines one comparable session. It does not recruit partners, set prices,
send proposals or authorize real company data. Those are owner actions or open decisions
(#1254, #1255, #1257, #1287).

## 1. Decisions this protocol reads

Each input's status (open, answered, or "default applied, not decided") is kept only in
the decision register, `platform/docs/architecture/decisions.md`, under the row named here.
This table states what the protocol does, not the decision's status.

| Input | Source | Register row | What the protocol does until it is answered |
|---|---|---|---|
| Workflow under test | #1255 part 1 (by 24 Dec 2026) | 1255-1a | Written for the venture round pack, the owner's choice. Every record names the workflow it tested; a different answer changes section 3 only. |
| Results store | #1255 part 2 (default applies from day 1, 15 Dec 2026) | 1255-2d | Records go only to a private store outside this repository. No store is named here. |
| Real company figures | #1257 row 1, #1287 "go" | 1257-1 | Not allowed while #1287 has not recorded "go". Inputs are fictional fixtures or numbers the partner invents during the session. |
| Entity and counsel | #1254 questions 1 and 6 | 1254-1, 1254-6 | Sessions are unpaid research sessions. No proposal is sent before counsel reviews the pilot template. |
| Staging build | #1284 | (not a decision) | Sessions run on a local build of a named commit with synthetic data while #1284 provides no staging build. |

Never record a default as a decision. Where a default has applied on its date, write
"default applied, not decided" and the date, as #1250 does.

## 2. Roles

- **Facilitator**: runs the session and records the measures. Not the reviewer.
- **Analyst**: the partner's person who does the task.
- **Reviewer**: a different person who reviews the analyst's result. If the partner brings no
  second person, review time is `not_run` with the reason.

## 3. The task

Default workflow, the venture round pack (#1255 part 1 option (a), chosen by the owner on 23 December 2026, row 1255-1a):

1. Price a priced round with the VC method (GF-M32), from the target exit value, target
   return, holding period and expected future dilution.
2. Check the company's runway to that round (GF-M38) from the fixture's opening cash and
   monthly burn inputs: in `northwind_vc_series_a`, the `runway.base.cash` inputs of
   `northwind-vc.inputs.json`; in `northwind_atlas`, opening cash `A-01` and the revenue,
   margin and operating-expense assumptions `A-02` to `A-06` that give its net monthly burn.
3. Record a result the analyst accepts, with its assumptions.
4. The reviewer reviews the result and states accept, reject or change, with the reason.

GF-M31 is in the reproduction suite only (#1279), not in the session. If the build at the
named commit cannot execute a step (for example, a commit before GF-M32 project execution
merged in #777 on 15 December 2026), the session records that step as `blocked` with the
issue or PR it waits on, and does not substitute a mock-up for a result.

If #1255 part 1 selects the fund workflow (option (b)), steps 1 to 2 become the GF-M39
fund cash-flow forecast and GF-M40 performance (after #775), and the rest is unchanged.

## 4. Inputs

Only one of:

- `fictional_fixture`: the fictional organisation "Northwind Analytics (demo)" and project
  "Atlas Runway Plan" (`platform/apps/web/src/lib/m8/fixtures.ts`), and the synthetic
  `reference-two-round-dilution` case of
  `platform/apps/web/src/lib/m8/vc-valuation-evidence.json`, which carries reference values.
  For the venture round pack, the "Northwind Series A" case
  (`platform/docs/design/g11-workbench/data/northwind-vc.inputs.json`, fictional, analyst-entered)
  and its generated GF-M32 and GF-M38 results (`northwind-vc.json` beside it, from #1317) are the
  reference values for both steps of section 3. The record's `fixture` field names which one was used.
- `partner_invented`: numbers the partner makes up in the session. The facilitator asks
  the partner to confirm aloud that they are invented and not their company's or a
  portfolio company's figures. If the partner cannot confirm, the session stops and is
  recorded `blocked` with the reason "inputs not confirmed fictional".

No real company figures, files or documents are used before #1287 records "go" (row
1257-1, decided by the owner on 23 December 2026; counsel has not reviewed it). The facilitator does not copy any input into the
results store: only the measures below are stored.

## 5. Build

Each session names the full 40-character commit it ran on (`commit`) and the build kind
(`local_named_commit` until a staging build exists under #1284). The facilitator records
the exact start commands used. The session records which steps actually executed on that
commit; a design board or static page is never counted as an executed step.

## 6. The five measures

Each measure records a `status` from the five shared outcomes (`not_run`, `blocked`,
`failed`, `passed`, `inconclusive`; `platform/packages/schemas/src/domain/common.ts`).
`passed` means the measurement was taken and is usable; it says nothing about whether the
partner liked the product. Every other status needs a reason. A measure that was not
taken is `not_run` with the reason, never zero.

| Measure | How it is taken | Unit and value | Recorded `not_run` (no value) when |
|---|---|---|---|
| Task time | Facilitator's clock from the analyst opening the workflow to the analyst stating the result is accepted. Pauses for facilitator questions are excluded and noted. No accepted result: `failed`, with the reason. | `minutes`, whole minutes | The session was not held, or the clock was not started at the opening of the workflow. |
| Result quality | The rubric below, scored by the facilitator after the session. On a fixture with reference values, `reference_check` compares the accepted result with them (`matched` or `mismatched`); on partner-invented inputs it is `not_applicable`. | `rubric_points_0_10`, with the rubric revision (commit of this file) | No accepted result exists to score, or the facilitator did not score it; `reference_check` is then `not_run` too. |
| Review time (review effort) | Reviewer's clock from opening the result to stating accept, reject or change. | `minutes`, whole minutes | The partner brought no second person (section 2), the analyst reviewed their own result, or no result reached review. |
| Cost | (a) The partner's stated band for what this workflow costs them today, from the band list below, or `not_disclosed`; with its basis (staff time, tools, both). (b) The session's tool cost: exact decimal string and currency, with its basis (`none_local_build` for a local build). | band; decimal string | (a) The question was not asked: band `not_asked`. A partner who declines to answer is `not_disclosed`, which is a taken measure, never an amount. (b) The tool cost was not recorded: `session_tool_cost` is `not_run` with no amount. |
| Renewal intent | One question at the end: "If this were available on these terms, how likely are you to use it for the next round you price?" 1 (would not) to 5 (would, and would pay). The partner's reason is recorded, paraphrased without names or figures. | `intent_scale_1_5` | The question was not asked, or the partner gave no score. |

**Quality rubric** (0, 1 or 2 points each, 10 in total):

1. Inputs and assumptions are stated with units and dates.
2. The calculation matches the reference values, or the facilitator can recompute it.
3. Limitations and refusals shown by the product are visible in the result (for example,
   dilution above 100% refused).
4. The result is traceable to a run, model version and commit.
5. The reviewer could decide from the result without asking the analyst.

**Cost bands** (partner's current monthly cost of this workflow, USD equivalent; these are
the partner's costs, not GeFi prices): `band_1` under 1,000; `band_2` 1,000 to 4,999;
`band_3` 5,000 to 19,999; `band_4` 20,000 or more; `not_disclosed`; `not_asked`.

## 7. Records and storage

- Records follow `partner-results.schema.json` (this directory): partner, test and proposal
  kinds, pseudonymous ids (`P-001`, `T-001`, `PP-001`), no names, contact details, domains or
  company financial figures.
- Records are kept only in the private store #1255 part 2 names (default: a private store
  outside this repository, not decided). The mapping from a pseudonymous id to a real
  organisation is kept only there.
- Only counts go to #1250, using `tracker-count-template.md`.
- Notes, recordings and screenshots are not taken unless the partner agrees in writing, and
  are never committed.

## 8. After the session

The facilitator validates each record against the schema before storing it:

```bash
cd platform && python3 -m unittest discover -s ci/tests -p test_partner_results_schema.py
```

(The test checks the schema itself. Records are validated in the private store with the
same schema and `jsonschema.Draft202012Validator`.)

## 9. Revision log

| Revision | Change | Owner approval |
|---|---|---|
| first draft (#1348) | First draft (S01, 14 Dec 2026) | not yet requested |
| this commit | Runway inputs named by fixture id; Northwind Series A fixture (#1317) added; #777 example updated (merged 15 Dec 2026); a `not_run` rule per measure (S01, 15 Dec 2026) | not yet requested |
