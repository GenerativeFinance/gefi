# Evidence reviews

A review approves or rejects one exact [evidence bundle](../../packages/schemas/src/domain/evidence-bundle.ts) for one use. It
covers cash runs, valuation runs and admitted GF-M experiments. Code: `apps/api/src/evidence-reviews.ts` (#1264).

| Route, under `/v1/projects/:projectId/evidence-reviews` | What it does |
| --- | --- |
| `GET ?kind=…&id=…` | The bundle, its reviews, and one state for each scope. `viewer` holds the caller's own id, role and project permissions. `eligibleReviewers` lists who a request could name now, for a caller with `evidence:write`; for anyone else it is `null` |
| `POST` with an `Idempotency-Key` | Requests a review: `{subject: {kind, id}, scope, reviewerIds, reason}` |
| `GET /:reviewId` | One review with the current bundle |
| `POST /:reviewId/decisions` | `{decision: "approve" \| "reject", reason, subjectDigest}`. The digest is the one the reviewer read |

`kind` is `cash_run` (cash run id), `valuation_run` (run id) or `gfm_experiment` (result id). `scope` is `numerical_validation`,
`scientific_evaluation`, `research_use` or `paper_use`. There is no live scope; asking for one returns `review_scope_live_refused`.

## States

| State | Meaning |
| --- | --- |
| `none` | No review was requested for this scope |
| `pending` | A reviewer has not decided, or an approving reviewer may no longer review |
| `approved` | Every assigned reviewer approved this exact evidence |
| `rejected` | A reviewer rejected this exact evidence. No other review of it can outweigh that; a corrected run is a new subject |
| `stale` | A record the review covered has changed |

The state is worked out on each read and is never stored. An approval stops counting while its reviewer lacks access. A
rejection always counts.

## Who may review

The caller needs `models:read`, `runs:read` and `evidence:read`, plus `datasets:read` when the run used a dataset snapshot.
Without them every route answers 404. Requesting also needs `evidence:write`, and deciding needs `results:review`.

A **pilot reviewer** also gets `replay:read`, `replay:run` and `runs:write` on that project, so they can
[replay a run](valuation-api.md) before they decide (owner decision, 24 December 2026, #1265). The operator grants these per
project; no role carries them. A replay does not make the reviewer the run's creator, and one made after a decision leaves the
approval standing. A replay needs `runs:write`, but the `reviewer` role still cannot start a new run. A member with another role who
starts one cannot review it.

| Code (403) | The reviewer |
| --- | --- |
| `reviewer_is_requester` | asked for the review |
| `reviewer_is_run_creator` | created the run, or adopted the experiment into the project |
| `reviewer_not_a_person` | has no GitHub or Google account identity |
| `reviewer_not_authorized` | has no current role or permission to review |
| `reviewer_not_assigned` | is not one of the review's reviewers |

Other refusals: 409 `evidence_review_stale`, `evidence_review_rejected`, `evidence_review_decision_recorded`,
`review_run_creator_unrecorded` (an experiment adopted before adoptions were audited) and `idempotency_conflict`; 503
`evidence_protocol_unavailable` when the protocol the manifest names cannot be found.

## In the web app

`apps/web/src/lib/m8/bundle-review.ts` reads, decides and prints these states, and `evidence-pack-download.ts` checks an
[export](evidence-exports.md) before offering it. `/reviews/bundle` shows the evidence, takes requests and decisions, and exports (#1295).

- An answer about another project or result, or a bundle whose digests do not recompute, is refused.
- After a lost or failed answer the page must say the decision may have been recorded. Sending the same decision again is safe.
- The web proxy forwards `X-Contents-SHA256` for an evidence export only, and only a well-formed digest. A download is checked
  against it when it arrives; without it, the check covers the pack's own contents list only and says so.

## Limits

- An approval is not a proof, and it does not promote or deploy a model.
- The state follows the stored records. Today's dataset rights are not among them; an [export](evidence-exports.md) checks those as well.
- Cash results also keep their own reviews on `/v1/financial/cash-runs/:id/reviews`. Those have no scope. They are listed here
  as `unscopedReviews` and approve nothing here.
