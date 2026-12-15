# P0 security gate reviews

Owner issue: #1287. This directory has one writer: #1287.

No real customer financial data enters GeFi before a dated "go" record here, with evidence for each P0 row
and an external test. Even then, a "go" does not lift production refusal. Only a later PR that cites the
record, through the guard that #1271 adds, can lift it. `GEFI_MODE=production` start-up still fails on `main`.

## Files

| File | What it is |
|---|---|
| `packet-2026-12-14-no-candidate.json` | The 14 December 2026 gate packet. There is no candidate yet (#1284), so every row is `not_run` or `blocked` and the decision is **no-go**. This is not a review record. |
| `p0-record-template.md` | The template for the review record `<date>-p0.md`. Fill it in only at the review (month 5 or 6, mid-April to mid-June 2027). |
| `closure-handoff.md` | Each row's owner issue, its missing evidence, and how the row closes. Handed to #93 and #1250. |

The machine check is `assessGateReview` in `platform/packages/schemas/src/domain/gate-review.ts`, tested by
`gate-review.test.ts`. That test also reads the committed packet and asserts no-go.

## Production refusal (#1271)

Each decision record is one Markdown file whose first line is exactly one of:

```
decision: go
decision: no-go
```

The API permits `GEFI_MODE=production` only when `PRODUCTION_GATE_RECORD` in `platform/apps/api/src/runtime-config.ts` names a file in this directory whose first line is `decision: go` (#1271). That reference is committed as `null`, and this directory holds no go-record yet, so production refuses.

A record must be written by the people the gate review names. An AI session, or another account acting for one, must never write it.

## Rules the check enforces

- **The eleven rows.** There are eleven rows: the ten research P0 gates (R1 section 10.4, as listed in #1287) and the external test.
- **No-go.** Any of the following makes the decision "no-go":
  - a row that is missing, duplicated or not `passed`;
  - a `passed` row with no evidence link;
  - a `passed` row whose evidence names a commit other than the candidate.
- **Reasons.** Every row that is not `passed` must carry a reason.
- **The candidate.** The candidate needs all three of:
  - a source commit;
  - a release manifest digest (`gefi.image-release-manifest/v1`, PR #1314);
  - at least one image by digest.

  Without these, the reason is `candidate_absent:#1284`.
- **External test findings.** A finding must be `fixed` with a link, or `accepted` with an owner role and an expiry date that has not passed. An `open` finding keeps the decision "no-go".
- **Approvers.** The roles come from #1258 decision 7. Until that decision is recorded, the list is empty and the reason is `approvers_undecided:#1258`. Each required role needs exactly one dated `go`. Any `no-go` keeps the decision "no-go".
- **Results.** Results use the `Status` vocabulary in `common.ts`: `not_run`, `blocked`, `failed`, `passed` and `inconclusive`. Nothing upgrades `not_run`, `blocked` or `inconclusive` to `passed`.
- **Production refusal.** `productionRefusalLifted` is always `false`.

## Approvers needed (not decided)

#1258 decision 7 is open. The owner answers by 29 December 2026. If there is no answer, #1250 records
"default applied, not decided". The options are:

- (a) the founder alone;
- (b) the founder and an external security reviewer, whose written findings are attached;
- (c) the founder and a second engineer.

The issue's suggested default is (b). It is not applied here, and its date has not arrived. The external test
(#1258 decision 9) also needs a tester. The owner chooses the tester by month 4.

Nobody is named as an approver in this repository until the owner records the answer.
