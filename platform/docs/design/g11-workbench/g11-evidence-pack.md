# G11 · Evidence-pack export

> Board specification for the export half of `/reviews/bundle` (#108 brief of 14 December 2026, #1295). It was written after the page, from the page's own state tables. Nothing here was exported from a design canvas.

**Route:** `/reviews/bundle?project=<project id>&kind=<kind>&id=<result id>`. The same panel is on the run record and the venture round pack.

**Contracts:** `docs/financial/evidence-exports.md` (#1267). Tables marked "generated" come from `apps/web/scripts/review-export-boards.mjs`. Change the source, then run the script with `--write`; do not edit the tables here.

## Who uses it

An analyst has a result approved for a stated use and decides what leaves the firm. The recipient can check the archive without GeFi.

## Screens

| Screen | Content |
|---|---|
| `G11-S40` Export panel | The use, its review state in words, and one button. The button works only for an approved use |
| `G11-S41` Summary | Not on the page. See "Not implemented" |
| `G11-S42` Download and verify | The outcome of the check, both digests, how many files are included or listed by digest only, the contents list and the two offline commands |
| `G11-S43` Reopen check | Not built. See "Not implemented" |
| `G11-S44` Destinations | A local file only |

The page checks the archive before it offers it. When any check fails there is no file to save.

## What the archive holds

| Member | Content |
|---|---|
| `contents.json` | Path, role, size and SHA-256 of every member |
| `bundle.json` | The twelve evidence items, with a reason for each absent one |
| `records/` | The records the bundle names, including review decisions |
| `artifacts/` | The output, or only its digest when dataset rights deny the bytes |
| `summary.md` | Recorded fields in a fixed template, each figure with its run id, field, evidence label and input origin |

Drafts and logs are never members. The summary carries the line "Analysis, not investment advice. Inputs as labelled."

## States

Generated. "Shown by" names the unit test, says "Browser check" for a step of `evidence-review-browser-check.mjs`, or says "Wording only" when a test confirms the text in the page source and nothing opens the state.

<!-- generated:states -->
| State ID | State | Shown when | Title | Message | Main action | Shown by |
|---|---|---|---|---|---|---|
| `G11-S40.blocked` | Export blocked | the chosen use is not `approved` | Not sent for review | The button is disabled and points to the review state of that use. | Ask for a review | Unit test "export follows the current approval for the same use and evidence"; Browser check |
| `G11-S40.ready` | Export allowed | the chosen use is `approved` | Approved for this use | Every assigned reviewer approved exactly this evidence. Export is allowed. | Download and check the pack | Unit test "export follows the current approval for the same use and evidence"; Browser check |
| `G11-S40.inconsistent` | Approval not shown | `approved`, but no review gives it for this evidence | Approval not shown | The API reports an approval but returned no review that gives it. Export is blocked. | none | Unit test "export follows the current approval for the same use and evidence" |
| `G11-S42.preparing` | Downloading | request in flight | Downloading and checking… | none | none | Wording only |
| `G11-S42.reviewnone` | Refused: not sent for review | 403 `evidence_export_review_missing` | Not sent for review · nothing was downloaded | No review has been requested for this use of the result. | none | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.reviewpending` | Refused: review pending | 403 `evidence_export_review_pending` | Review pending · nothing was downloaded | An assigned reviewer has not decided, or a reviewer who approved may no longer review. Nothing can be exported yet. | none | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.reviewrejected` | Refused: rejected | 403 `evidence_export_review_rejected` | Rejected · nothing was downloaded | A reviewer rejected exactly this evidence, with the reason shown. Nothing can be exported. | none | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.reviewstale` | Refused: stale · a new review is required | 403 `evidence_export_review_stale` | Stale · a new review is required · nothing was downloaded | A record the review covered has changed since. Export is blocked. | none | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.unavailable` | Not returned | any other refusal, or no answer | The archive was not returned · nothing was downloaded | The API answered \<status> (\<code>). | Download and check the pack | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.nodigest` | No digest | no `x-content-sha256` header | No digest came with the archive · the file is not offered | The response carried no x-content-sha256 header, so the bytes cannot be checked. | Download and check the pack | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.mismatch` | Digest mismatch | the bytes do not hash to the header | Digest mismatch · the file is not offered | The bytes received do not hash to the digest the API sent. Nothing was saved. | Download and check the pack | Unit test "a digest mismatch is shown and the file is not offered"; Browser check |
| `G11-S42.toolarge` | Too large | over the page's limit of 64 MiB | The archive is larger than this page accepts · the file is not offered | Prints the limit. | none | Unit test "a missing header, an unapproved archive, an oversize body and an error answer offer nothing" |
| `G11-S42.altered` | Contents altered | a member differs from the contents list | Pack verification failed at \<item> · the pack is not offered | Names the item and prints the code. | Download and check the pack | Unit test "an altered member, an unlisted member or an unanchored contents digest is refused and names the item" |
| `G11-S42.badanchor` | Contents digest malformed | `x-contents-sha256` is not a SHA-256 | The recorded contents digest is not a SHA-256 | Prints the code. | none | Unit test "an altered member, an unlisted member or an unanchored contents digest is refused and names the item" |
| `G11-S42.changed` | Evidence record changed | the pack holds another bundle | The evidence record changed · the file is not offered | The archive holds a different bundle from the one shown here. A review or replay may have been added. Reload, then download again. | Reload | Unit test "a pack is offered only when its bytes, contents and bundle are the ones shown" |
| `G11-S42.saved` | Checked, with a contents digest | every check passed and `x-contents-sha256` came | Every file in the pack matches its digest, and the contents list matches the digest the service sent. | Shows both digests, the contents list and the offline commands. | Save the file | Unit test "a pack is offered only when its bytes, contents and bundle are the ones shown"; Browser check |
| `G11-S42.unanchored` | Checked, without a contents digest | every check passed and `x-contents-sha256` did not come | Every file in the pack matches its own contents list. The service sent no separate digest, so an edit to both could not be detected. | none | Save the file | Unit test "a pack is offered only when its bytes, contents and bundle are the ones shown" |
| `G11-S42.withheld` | Item withheld for rights | `members[].inclusion` is `digest_only` | Digest only | Listed with its digest, the reason and the dataset snapshot. | none | Unit test "the contents manifest uses the #1358 schema: included and digest-only members with rights reasons" |
<!-- /generated:states -->

Access that ends between the page and the download answers as `G11-S42.unavailable` with the service's code. An approval that stops counting in between answers as `G11-S42.reviewpending`.

## Not implemented

Generated. These states are listed and not drawn as if they worked.

<!-- generated:missing -->
| State ID | Asked for | In the brief | Why the page cannot show it |
|---|---|---|---|
| `G11-S40.preview` | Contents before download, with excluded items | Screen 1 | The export route returns the archive only. The contents list is known after the download, and it does not list what was never a member, such as drafts and logs. |
| `G11-S41.summary` | Investment-committee summary on the page | Screen 2 | The page does not render it. `summary.md` is in the archive, built from recorded fields by the exporter. |
| `G11-S43.reopen` | Reopen check: matches, differs, unknown format | Screen 4 | Out of scope of #1295. `pnpm evidence:verify` gives the same answer offline and names the altered item. |
| `G11-S44.share` | Share and publication | Screen 5 | No delivery service exists. The page offers a local file only and does not print the unavailable actions. |
| `G11-S40.noproject` | Empty project | Empty state | The page opens one result by link, so it has no project list to be empty. |
<!-- /generated:missing -->

## Field to source

Generated.

<!-- generated:fields -->
| Screen | Shown value | Field |
|---|---|---|
| G11-S40 | Approved use | `states[scope]`, and the review that gives it for `subjectDigest` |
| G11-S42 | File name | first 16 characters of `bundle.bundleDigest` |
| G11-S42 | Pack SHA-256 | computed from the bytes; must equal `x-content-sha256` |
| G11-S42 | Contents SHA-256 | computed from `contents.json`; must equal `x-contents-sha256` when sent |
| G11-S42 | Path and digest of each member | `contents.json` `members[].path`, `.sha256` |
| G11-S42 | Evidence item of a member | `members[].bundleItem` |
| G11-S42 | Included or digest only, and why | `members[].inclusion`, `.reason`, `.snapshotId` |
| G11-S42 | Offline commands | the file name and contents digest above |
| G11-S41 | Summary figures, footnotes, origin | Not shown on the page; `summary.md` and `records/summary.json` in the pack |
| G11-S44 | Recipients and delivery | Not recorded: no delivery service |
<!-- /generated:fields -->

## Checked and not checked

- **Checked by test:** `src/lib/m8/review-export-boards.test.mjs` confirms that the tables match the code, that every refusal of the export route is listed, and that each test, browser step or text named in "Shown by" exists.
- **Checked in a browser:** the steps marked "Browser check", with fixture identities on a local build. The same check runs both offline commands on the saved file.
- **Not checked:** double-size text, screen readers, a printed summary and a recipient outside the project.
- **For the owner:** the 14 December comment on #108 proposes narrower readings of its criteria. The owner has not confirmed them, so this board does not close #108.
