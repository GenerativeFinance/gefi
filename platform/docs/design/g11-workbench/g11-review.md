# G11 · Evidence-bound review

> Board specification for the review half of `/reviews/bundle` (#98 brief of 14 December 2026, #1295). It was written after the page, from the page's own state tables. Nothing here was exported from a design canvas.

**Route:** `/reviews/bundle?project=<project id>&kind=<kind>&id=<result id>` · **File:** `(workspace)/reviews/bundle/page.tsx`

**Contracts:** the review routes in `docs/financial/evidence-reviews.md` (#1264) and the evidence bundle (#1262). Tables marked "generated" come from `apps/web/scripts/review-export-boards.mjs`, which reads the page's messages from the code. Change the source, then run the script with `--write`; do not edit the tables here.

## Who uses it

A partner decides whether one stored evidence bundle supports one stated use, and records approve or reject with a reason. The analyst who made the run asks for the review and cannot decide it.

| Role | Can do here | Needs |
|---|---|---|
| Analyst | Read the evidence; ask other members for a review | project read and `evidence:write` |
| Reviewer | Decide a review that names them | project read and `results:review` |
| Other project member | Read the evidence and the decisions | project read |
| Anyone without a current grant | See an access message and no evidence | none |

The service decides every permission. The page never treats a role name in the browser as permission.

## The four uses

An approval covers one use. It says nothing about the others.

<!-- generated:scopes -->
| Use | API value | What an approval means |
|---|---|---|
| Numbers | `numerical_validation` | The arithmetic follows from the recorded inputs and method. |
| Scientific evaluation | `scientific_evaluation` | The method and evidence support the stated finding. |
| Research use | `research_use` | The result may be used in research, within its limits. |
| Paper use | `paper_use` | The result may be used in a paper portfolio or exercise, with no real money. |
<!-- /generated:scopes -->

**Example, fictional fixture.** RUN-2292 is approved for research use and still pending for paper use. The export panel allows a pack for research use. For paper use it prints "Review pending" and the button stays disabled.

## Screens

| Screen | Content |
|---|---|
| `G11-S30` Reviewer queue | Not built. See "Not implemented" |
| `G11-S31` Header and state of each use | Result id as heading, model, project, outcome, both digests, a link to the run record, then the four uses with their state in words |
| `G11-S32` Reviewer account | Not built. See "Not implemented" |
| `G11-S33` What the review covers | The twelve evidence items, drawn by the run record's own component (`G11-S12`) |
| `G11-S34` Decision form | A required reason, "Approve for" the named use, and "Reject". Shown only to a reviewer the request names who has not decided. The request sends the digest shown on the page |
| `G11-S35` Requests and decisions | Every request with who asked, what to check, reviewers and each decision. Decisions are added, never edited |
| `G11-S36` Ask for a review | One use, one to five reviewers, and what they should check. Every reviewer chosen must approve |

## States

Generated. "Shown by" names the unit test, says "Browser check" for a step of `evidence-review-browser-check.mjs`, or says "Wording only" when a test confirms the text in the page source and nothing opens the state.

<!-- generated:states -->
| State ID | State | Shown when | Title | Message | Main action | Shown by |
|---|---|---|---|---|---|---|
| `G11-S31.loading` | Loading | requests in flight | Loading the evidence and its reviews… | none | none | Wording only |
| `G11-S31.none` | Not requested | `states[scope]` is `none` | Not sent for review | No review has been requested for this use of the result. | Ask for a review | Unit test "every derived state prints text; an unknown state is never mapped to a known one"; Browser check |
| `G11-S31.pending` | Pending | `states[scope]` is `pending` | Review pending | An assigned reviewer has not decided, or a reviewer who approved may no longer review. Nothing can be exported yet. | Decide, if you are assigned | Unit test "every derived state prints text; an unknown state is never mapped to a known one"; Browser check |
| `G11-S31.approved` | Approved for one use | `states[scope]` is `approved` | Approved for this use | Every assigned reviewer approved exactly this evidence. Export is allowed. | Export the pack | Unit test "every derived state prints text; an unknown state is never mapped to a known one"; Browser check |
| `G11-S31.rejected` | Rejected | `states[scope]` is `rejected` | Rejected | A reviewer rejected exactly this evidence, with the reason shown. Nothing can be exported. | none for this evidence | Unit test "every derived state prints text; an unknown state is never mapped to a known one"; Browser check |
| `G11-S31.stale` | Stale | `states[scope]` is `stale` | Stale · a new review is required | A record the review covered has changed since. Export is blocked. | Ask for a review | Unit test "every derived state prints text; an unknown state is never mapped to a known one"; Browser check |
| `G11-S31.unrecognised` | Unknown answer | a state this page does not know | Unrecognised answer | The API returned "\<state>", which this page does not know. Nothing is assumed. | none | Unit test "every derived state prints text; an unknown state is never mapped to a known one" |
| `G11-S31.invalid` | Invalid link | project, kind or id missing | This link does not name a project and a run. | none | Go to your projects | Browser check |
| `G11-S31.noaccess` | No current access | the project is not in the reader's grants | You do not have access to this project now. | The service does not say whether access was removed, expired or never given. Ask a project owner. | none | Browser check |
| `G11-S31.notfound` | Not found | 404 | Not found or not shared with you. | Check the link with the person who sent it. | none | Browser check |
| `G11-S31.signin` | Session ended | 401 | Your session has ended. Nothing from the record is shown. | none | Sign in again | Wording only |
| `G11-S31.unavailable` | Service unavailable | no usable answer | The run service did not answer. Nothing is shown in its place. | Prints the code. | Try again | Wording only |
| `G11-S33.absent` | Item missing | a bundle item is absent | Not recorded for this run | Followed by the contract's reason for that item. | none | Wording only |
| `G11-S34.incomplete` | No reason given | a decision is pressed without a reason | Give your reason | Nothing was recorded. | Write a reason | Unit test "a decision needs the reviewer's reason and the digest they read"; Browser check |
| `G11-S34.recorded` | Decision recorded | the API returned the stored review | Your approval is recorded. | It cannot be changed. | none | Browser check |
| `G11-S34.unconfirmed` | Decision not confirmed | no answer, 499 or 5xx | Decision not confirmed | No usable answer came back (\<code>). The decision may have been recorded. Reload the review before you decide again. | Reload the review | Unit test "a lost or failed answer never says that no decision was recorded" |
| `G11-S34.requester` | You requested this review | `reviewer_is_requester` | You requested this review | The person who requested a review cannot decide it. An assigned reviewer must. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.creator` | You created this run | `reviewer_is_run_creator` | You created this run | The person who created the run, or adopted the experiment, cannot review its result. An assigned reviewer must. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.notperson` | Decisions need a signed-in person | `reviewer_not_a_person` | Decisions need a signed-in person | An AI tool, job or service principal cannot record a review decision. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.notauthorized` | You may not review in this project | `reviewer_not_authorized` | You may not review in this project | Your current role or project permissions do not include reviewing this result. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.notassigned` | This review is not assigned to you | `reviewer_not_assigned` | This review is not assigned to you | Only the reviewers named when the review was requested can decide it. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.changed` | The evidence changed before your decision | `evidence_review_stale` | The evidence changed before your decision | Your decision named a digest that is no longer current, so it was not recorded. A new review is required. | none | Unit test "each #1264 refusal of a decision prints its own state"; Browser check |
| `G11-S34.decided` | You already decided this review | `evidence_review_decision_recorded` | You already decided this review | Your first decision stands and cannot be replaced. Reload to read it. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.notshared` | Not found or not shared with you | `not_found` | Not found or not shared with you | The review does not exist in this project, or your access does not cover its evidence. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S34.refused` | Other refusal | a code this page does not know | Decision refused | The API refused the decision with "\<code>". No decision was recorded. | none | Unit test "each #1264 refusal of a decision prints its own state" |
| `G11-S35.uncounted` | Approval no longer counts | `decisions[].counted` is `false` | This approval no longer counts, because the reviewer may not review now. | The decision stays in the list. | Ask for a review | Browser check |
| `G11-S35.empty` | No request yet | `reviews` is empty | No review has been requested. | none | Ask for a review | Wording only |
| `G11-S36.incomplete` | Request incomplete | no reviewer, or nothing to check | Choose at least one reviewer | Nothing was sent. | Complete the form | Browser check |
| `G11-S36.unconfirmed` | Request not confirmed | no answer, 499 or 5xx | Request not confirmed | No usable answer came back (\<code>). It may have been recorded. Send it again unchanged; that cannot create a second request. | Ask for a review, unchanged | Browser check |
| `G11-S36.refused` | Request refused | any other refusal | Request refused | The API refused the request with "\<code>". | none | Wording only |
| `G11-S36.nopermission` | May not ask | `eligibleReviewers` is `null` | You need permission to write evidence in this project before you can ask for a review. | none | none | Wording only |
| `G11-S36.nobody` | Nobody to ask | `eligibleReviewers` is empty | Nobody else in this project may review now. | The person who made the run cannot review it. Ask a project owner to add a reviewer. | none | Wording only |
<!-- /generated:states -->

## Not implemented

Generated. These states are listed and not drawn as if they worked.

<!-- generated:missing -->
| State ID | Asked for | In the brief | Why the page cannot show it |
|---|---|---|---|
| `G11-S30.queue` | Reviewer queue, with its loading and empty states | Screen 1 | No route lists a project's reviews. `GET …/evidence-reviews` needs the kind and id of one result. |
| `G11-S32.account` | Reviewer account in seven parts | Screen 3 | No single field holds the information boundary or the intended use. The page lists the twelve evidence items instead. |
| `G11-S33.withheld` | Account shown, evidence withheld | Reviewer without data access | The API answers 404 when the reader may not read the evidence, so the page shows `G11-S31.notfound`. |
| `G11-S35.changesrequested` | Changes requested | Screen 6 | #1264 records approve or reject only; no changes-requested decision exists. |
| `G11-S35.voided` | Voided by a correction, with the cause | Banner naming the corrected dataset | A review keeps one digest of the evidence, so the API cannot name which record changed. The page shows `G11-S31.stale`. |
| `G11-S35.ai` | AI review provider not connected | AI state | No AI review or finding is recorded for a bundle (#1295 out of scope). |
| `G11-S36.reassign` | Change the reviewers of a request | Not in the brief; listed by the page | Reviewers are named when the review is requested; no route reassigns them. |
<!-- /generated:missing -->

A correction to a dataset reaches the page only as `G11-S31.stale`, and only when a record the review covered changed. The page then blocks the export but cannot say which record changed.

## Field to source

Generated. Fields are those of `GET /v1/projects/:projectId/evidence-reviews` unless the row says otherwise.

<!-- generated:fields -->
| Screen | Shown value | Field |
|---|---|---|
| G11-S31 | Kind and result id | `subject.kind`, `subject.id` |
| G11-S31 | Model and version | `bundle.subject.modelDefinitionId`, `bundle.subject.modelVersionId` |
| G11-S31 | Project | the link, checked against `bundle.subject.scope.projectId` |
| G11-S31 | Outcome | `bundle.subject.status` |
| G11-S31 | Evidence reviewed | `subjectDigest` |
| G11-S31 | Whole bundle | `bundle.bundleDigest` |
| G11-S31 | State of each use | `states[scope]` |
| G11-S31 | Limitations | `limitations[]` |
| G11-S33 | Twelve evidence items | `bundle.items`, as board G11-S12 lists them |
| G11-S34 | What a decision binds | `reviewId` in the route; `decision`, `reason` and `subjectDigest` in the body |
| G11-S35 | Asked by, date, what to check | `reviews[].requestedBy`, `.createdAt`, `.reason` |
| G11-S35 | Reviewers | `reviews[].reviewerIds`; names from `eligibleReviewers[].displayName`, or the member id |
| G11-S35 | Decision, reason, date | `reviews[].decisions[].decision`, `.reason`, `.createdAt` |
| G11-S35 | Whether an approval counts | `reviews[].decisions[].counted` |
| G11-S35 | Earlier reviews without a use | `unscopedReviews[]` |
| G11-S36 | Who can be asked | `eligibleReviewers[]` |
| G11-S36 | Your role | `viewer.role` |
| G11-S30 | Age of a request | Not recorded: no list route |
| G11-S32 | Information boundary; intended use | Not recorded as single fields |
<!-- /generated:fields -->

## Layout and access

- Colour never carries a state alone: each state has a title and a sentence.
- The result heading takes focus when the page opens. Results of a decision or request are announced in a `role="status"` region beside the button.
- Buttons are 44 px high. Digests wrap and are never shortened.
- At 1440, 1024, 390 and 320 px the page does not scroll sideways.

## Checked and not checked

- **Checked by test:** `src/lib/m8/review-export-boards.test.mjs` confirms that the tables match the code, that every state the code can print is on a board, and that each test, browser step or text named in "Shown by" exists.
- **Checked in a browser:** the steps marked "Browser check", with fixture identities on a local build. That is not a real sign-in. For an invalid link, no access and not found, it confirms that no evidence is shown, not the wording.
- **Not checked:** double-size text, screen readers, physical devices and a signed-in second person.
- **For the owner:** the 14 December comment on #98 proposes narrower readings of its criteria. The owner has not confirmed them, so this board does not close #98.
