// #1295 criterion 4: builds the review board (#98 brief) and the evidence-pack board (#108 brief) from the page's own
// state tables, so a board cannot print a message the page does not, and every state names what shows it or what is missing.
//   node --import ./scripts/ts-extension-hook.mjs scripts/review-export-boards.mjs --write | --check
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DECISION_REFUSALS, UNSUPPORTED_REVIEW_STATES, printedRefusal, printedRequestRefusal, printedReviewState } from "../src/lib/m8/bundle-review.ts";
import { EXPORT_REFUSALS, checkArchive, verifyPack } from "../src/lib/m8/evidence-pack-download.ts";
import { SCOPES } from "../src/lib/m8/review-scopes.ts";
import { fill, table as plainTable } from "./run-record-board.mjs";
export { fill };

const platform = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, platform), "utf8");
const FOLDER = "docs/design/g11-workbench/";
export const BOARDS = { review: `${FOLDER}g11-review.md`, pack: `${FOLDER}g11-evidence-pack.md` };
export const DATA = { review: `${FOLDER}data/g11-review.json`, pack: `${FOLDER}data/g11-evidence-pack.json` };

const WEB = "apps/web/";
export const SOURCES = {
  rules: `${WEB}src/lib/m8/bundle-review.test.mjs`,
  download: `${WEB}src/lib/m8/evidence-pack-download.test.mjs`,
  browser: `${WEB}scripts/evidence-review-browser-check.mjs`,
  page: `${WEB}src/components/m8/review/bundle-review-view.tsx`,
  request: `${WEB}src/components/m8/review/request-review.tsx`,
  panel: `${WEB}src/components/m8/export/export-panel.tsx`,
  closed: `${WEB}src/components/m8/run-record/run-record-view.tsx`,
};
/** What shows a state: a named unit test, a browser-check step, or only the wording in the page source. `find` must be in the file. */
const unit = (file, find) => ({ how: "unit test", file: SOURCES[file], find });
const browser = (find) => ({ how: "browser check", file: SOURCES.browser, find });
const wording = (file, find) => ({ how: "wording only", file: SOURCES[file], find });

const STATES_TEST = "every derived state prints text; an unknown state is never mapped to a known one";
const REFUSALS_TEST = "each #1264 refusal of a decision prints its own state";
const LOST_TEST = "a lost or failed answer never says that no decision was recorded";
const NOTHING_TEST = "a missing header, an unapproved archive, an oversize body and an error answer offer nothing";
const OFFERED_TEST = "a pack is offered only when its bytes, contents and bundle are the ones shown";

const shown = (id, name, when, title, message, action, evidence) => ({ id, name, when, title, message, action, evidence });
/** A state the brief asks for that the page cannot produce. It names the field or route that is missing. */
const missing = (id, name, brief, gap) => ({ id, name, brief, gap });
const printed = (id, name, when, state, action, evidence) => shown(id, name, when, state.title, state.meaning, action, evidence);
const unsupported = (key) => {
  const entry = UNSUPPORTED_REVIEW_STATES.find((item) => item.id === key);
  if (!entry) throw new Error(`${key} is not listed in bundle-review.ts`);
  return entry.missing;
};

const refusalId = { reviewer_is_requester: "requester", reviewer_is_run_creator: "creator", reviewer_not_a_person: "notperson", reviewer_not_authorized: "notauthorized",
  reviewer_not_assigned: "notassigned", evidence_review_stale: "changed", evidence_review_decision_recorded: "decided", not_found: "notshared" };

function reviewStates() {
  const state = (key, name, when, action, evidence) => printed(`G11-S31.${key}`, name, when, printedReviewState(key), action, evidence);
  return [
    shown("G11-S31.loading", "Loading", "requests in flight", "Loading the evidence and its reviews…", "", "none", [wording("page", "Loading the evidence and its reviews…")]),
    state("none", "Not requested", "`states[scope]` is `none`", "Ask for a review", [unit("rules", STATES_TEST), browser('scopeState(reader.page, "none")')]),
    state("pending", "Pending", "`states[scope]` is `pending`", "Decide, if you are assigned", [unit("rules", STATES_TEST), browser('scopeState(analyst.page, "pending")')]),
    state("approved", "Approved for one use", "`states[scope]` is `approved`", "Export the pack", [unit("rules", STATES_TEST), browser('scopeState(second.page, "approved")')]),
    state("rejected", "Rejected", "`states[scope]` is `rejected`", "none for this evidence", [unit("rules", STATES_TEST), browser('scopeState(partner.page, "rejected")')]),
    state("stale", "Stale", "`states[scope]` is `stale`", "Ask for a review", [unit("rules", STATES_TEST), browser('scopeState(partner.page, "stale")')]),
    printed("G11-S31.unrecognised", "Unknown answer", "a state this page does not know", printedReviewState("<state>"), "none", [unit("rules", STATES_TEST)]),
    shown("G11-S31.invalid", "Invalid link", "project, kind or id missing", "This link does not name a project and a run.", "", "Go to your projects", [wording("closed", "This link does not name a project and a run."), browser('"invalid"')]),
    shown("G11-S31.noaccess", "No current access", "the project is not in the reader's grants", "You do not have access to this project now.", "The service does not say whether access was removed, expired or never given. Ask a project owner.", "none", [wording("closed", "You do not have access to this project now."), browser('"no_current_access"')]),
    shown("G11-S31.notfound", "Not found", "404", "Not found or not shared with you.", "Check the link with the person who sent it.", "none", [wording("closed", "Not found or not shared with you."), browser('"not_found"')]),
    shown("G11-S31.signin", "Session ended", "401", "Your session has ended. Nothing from the record is shown.", "", "Sign in again", [wording("closed", "Your session has ended. Nothing from the record is shown.")]),
    shown("G11-S31.unavailable", "Service unavailable", "no usable answer", "The run service did not answer. Nothing is shown in its place.", "Prints the code.", "Try again", [wording("closed", "The run service did not answer. Nothing is shown in its place.")]),
    shown("G11-S33.absent", "Item missing", "a bundle item is absent", "Not recorded for this run", "Followed by the contract's reason for that item.", "none", [wording("page", "<EvidenceItems bundle={bundle} />")]),
    shown("G11-S34.incomplete", "No reason given", "a decision is pressed without a reason", "Give your reason", "Nothing was recorded.", "Write a reason", [unit("rules", "a decision needs the reviewer's reason and the digest they read"), browser('data-state="decision-incomplete"')]),
    shown("G11-S34.recorded", "Decision recorded", "the API returned the stored review", "Your approval is recorded.", "It cannot be changed.", "none", [wording("page", "Your approval is recorded."), browser('data-state="decision-recorded"')]),
    printed("G11-S34.unconfirmed", "Decision not confirmed", "no answer, 499 or 5xx", printedRefusal(503, "<code>"), "Reload the review", [unit("rules", LOST_TEST)]),
    ...Object.entries(DECISION_REFUSALS).map(([code, state]) => printed(`G11-S34.${refusalId[code]}`, state.title, `\`${code}\``, state, "none",
      code === "evidence_review_stale" ? [unit("rules", REFUSALS_TEST), browser('data-state="refused-stale"')] : [unit("rules", REFUSALS_TEST)])),
    printed("G11-S34.refused", "Other refusal", "a code this page does not know", printedRefusal(409, "<code>"), "none", [unit("rules", REFUSALS_TEST)]),
    shown("G11-S35.uncounted", "Approval no longer counts", "`decisions[].counted` is `false`", "This approval no longer counts, because the reviewer may not review now.", "The decision stays in the list.", "Ask for a review", [wording("page", "This approval no longer counts, because the reviewer may not review now."), browser("This approval no longer counts")]),
    shown("G11-S35.empty", "No request yet", "`reviews` is empty", "No review has been requested.", "", "Ask for a review", [wording("page", "No review has been requested.")]),
    shown("G11-S36.incomplete", "Request incomplete", "no reviewer, or nothing to check", "Choose at least one reviewer", "Nothing was sent.", "Complete the form", [wording("request", "Choose at least one reviewer"), browser('data-state="request-incomplete"')]),
    printed("G11-S36.unconfirmed", "Request not confirmed", "no answer, 499 or 5xx", printedRequestRefusal(503, "<code>"), "Ask for a review, unchanged", [browser('data-state="request-unconfirmed"')]),
    printed("G11-S36.refused", "Request refused", "any other refusal", printedRequestRefusal(409, "<code>"), "none", [wording("request", "printedRequestRefusal(answer.status, answer.error)")]),
    shown("G11-S36.nopermission", "May not ask", "`eligibleReviewers` is `null`", "You need permission to write evidence in this project before you can ask for a review.", "", "none", [wording("request", "You need permission to write evidence in this project before you can ask for a review.")]),
    shown("G11-S36.nobody", "Nobody to ask", "`eligibleReviewers` is empty", "Nobody else in this project may review now.", "The person who made the run cannot review it. Ask a project owner to add a reviewer.", "none", [wording("request", "Nobody else in this project may review now.")]),
  ];
}

function reviewMissing() {
  return [
    missing("G11-S30.queue", "Reviewer queue, with its loading and empty states", "Screen 1", "No route lists a project's reviews. `GET …/evidence-reviews` needs the kind and id of one result."),
    missing("G11-S32.account", "Reviewer account in seven parts", "Screen 3", "No single field holds the information boundary or the intended use. The page lists the twelve evidence items instead."),
    missing("G11-S33.withheld", "Account shown, evidence withheld", "Reviewer without data access", "The API answers 404 when the reader may not read the evidence, so the page shows `G11-S31.notfound`."),
    missing("G11-S35.changesrequested", "Changes requested", "Screen 6", unsupported("changes-requested")),
    missing("G11-S35.voided", "Voided by a correction, with the cause", "Banner naming the corrected dataset", `${unsupported("changed-item")} The page shows \`G11-S31.stale\`.`),
    missing("G11-S35.ai", "AI review provider not connected", "AI state", unsupported("ai-suggestion")),
    missing("G11-S36.reassign", "Change the reviewers of a request", "Not in the brief; listed by the page", unsupported("reviewer-assignment-edit")),
  ];
}

const answer = (status, body, headers = {}) => new Response(body, { status, headers });
async function packStates() {
  const digest = "0".repeat(64);
  const refusal = async (code) => checkArchive(answer(403, JSON.stringify({ error: code })));
  const reviewRefusals = await Promise.all(Object.entries(EXPORT_REFUSALS).map(async ([code, state]) => {
    const result = await refusal(code);
    return shown(`G11-S42.review${state}`, `Refused: ${printedReviewState(state).title.toLowerCase()}`, `403 \`${code}\``, result.title, result.detail, "none",
      [unit("download", NOTHING_TEST)]);
  }));
  const noHeader = await checkArchive(answer(200, "x"));
  const mismatch = await checkArchive(answer(200, "x", { "x-content-sha256": digest }));
  const tooLarge = await checkArchive(answer(200, "xx", { "x-content-sha256": digest }), null, 1);
  const failed = await checkArchive(answer(503, JSON.stringify({ error: "<code>" })));
  const badAnchor = await verifyPack(new Uint8Array(0), "not-a-digest");
  const gate = (state) => printedReviewState(state);
  return [
    shown("G11-S40.blocked", "Export blocked", "the chosen use is not `approved`", gate("none").title, "The button is disabled and points to the review state of that use.", "Ask for a review", [unit("rules", "export follows the current approval for the same use and evidence"), browser('getByRole("button", { name: "Download and check the pack" }).isDisabled()')]),
    shown("G11-S40.ready", "Export allowed", "the chosen use is `approved`", gate("approved").title, gate("approved").meaning, "Download and check the pack", [unit("rules", "export follows the current approval for the same use and evidence"), browser('exported(page, "export-ready")')]),
    shown("G11-S40.inconsistent", "Approval not shown", "`approved`, but no review gives it for this evidence", "Approval not shown", "The API reports an approval but returned no review that gives it. Export is blocked.", "none", [unit("rules", "export follows the current approval for the same use and evidence")]),
    shown("G11-S42.preparing", "Downloading", "request in flight", "Downloading and checking…", "", "none", [wording("panel", "Downloading and checking…")]),
    ...reviewRefusals,
    shown("G11-S42.unavailable", "Not returned", "any other refusal, or no answer", failed.title, failed.detail.replace("503", "<status>"), "Download and check the pack", [unit("download", NOTHING_TEST)]),
    shown("G11-S42.nodigest", "No digest", "no `x-content-sha256` header", noHeader.title, noHeader.detail, "Download and check the pack", [unit("download", NOTHING_TEST)]),
    shown("G11-S42.mismatch", "Digest mismatch", "the bytes do not hash to the header", mismatch.title, mismatch.detail, "Download and check the pack", [unit("download", "a digest mismatch is shown and the file is not offered"), browser('exported(page, "export-digest_mismatch")')]),
    shown("G11-S42.toolarge", "Too large", "over the page's limit of 64 MiB", tooLarge.title, "Prints the limit.", "none", [unit("download", NOTHING_TEST)]),
    shown("G11-S42.altered", "Contents altered", "a member differs from the contents list", "Pack verification failed at <item> · the pack is not offered", "Names the item and prints the code.", "Download and check the pack", [unit("download", "an altered member, an unlisted member or an unanchored contents digest is refused and names the item")]),
    shown("G11-S42.badanchor", "Contents digest malformed", "`x-contents-sha256` is not a SHA-256", badAnchor.title, "Prints the code.", "none", [unit("download", "an altered member, an unlisted member or an unanchored contents digest is refused and names the item")]),
    shown("G11-S42.changed", "Evidence record changed", "the pack holds another bundle", "The evidence record changed · the file is not offered", "The archive holds a different bundle from the one shown here. A review or replay may have been added. Reload, then download again.", "Reload", [unit("download", OFFERED_TEST)]),
    shown("G11-S42.saved", "Checked, with a contents digest", "every check passed and `x-contents-sha256` came", "Every file in the pack matches its digest, and the contents list matches the digest the service sent.", "Shows both digests, the contents list and the offline commands.", "Save the file", [unit("download", OFFERED_TEST), wording("panel", "Every file in the pack matches its digest, and the contents list matches the digest the service sent."), browser('exported(page, "export-ready")')]),
    shown("G11-S42.unanchored", "Checked, without a contents digest", "every check passed and `x-contents-sha256` did not come", "Every file in the pack matches its own contents list. The service sent no separate digest, so an edit to both could not be detected.", "", "Save the file", [unit("download", OFFERED_TEST), wording("panel", "The service sent no separate digest, so an edit to both could not be detected.")]),
    shown("G11-S42.withheld", "Item withheld for rights", "`members[].inclusion` is `digest_only`", "Digest only", "Listed with its digest, the reason and the dataset snapshot.", "none", [unit("download", "the contents manifest uses the #1358 schema: included and digest-only members with rights reasons")]),
  ];
}

function packMissing() {
  return [
    missing("G11-S40.preview", "Contents before download, with excluded items", "Screen 1", "The export route returns the archive only. The contents list is known after the download, and it does not list what was never a member, such as drafts and logs."),
    missing("G11-S41.summary", "Investment-committee summary on the page", "Screen 2", "The page does not render it. `summary.md` is in the archive, built from recorded fields by the exporter."),
    missing("G11-S43.reopen", "Reopen check: matches, differs, unknown format", "Screen 4", "Out of scope of #1295. `pnpm evidence:verify` gives the same answer offline and names the altered item."),
    missing("G11-S44.share", "Share and publication", "Screen 5", "No delivery service exists. The page offers a local file only and does not print the unavailable actions."),
    missing("G11-S40.noproject", "Empty project", "Empty state", "The page opens one result by link, so it has no project list to be empty."),
  ];
}

const REVIEW_FIELDS = [
  ["G11-S31", "Kind and result id", "`subject.kind`, `subject.id`"],
  ["G11-S31", "Model and version", "`bundle.subject.modelDefinitionId`, `bundle.subject.modelVersionId`"],
  ["G11-S31", "Project", "the link, checked against `bundle.subject.scope.projectId`"],
  ["G11-S31", "Outcome", "`bundle.subject.status`"],
  ["G11-S31", "Evidence reviewed", "`subjectDigest`"],
  ["G11-S31", "Whole bundle", "`bundle.bundleDigest`"],
  ["G11-S31", "State of each use", "`states[scope]`"],
  ["G11-S31", "Limitations", "`limitations[]`"],
  ["G11-S33", "Twelve evidence items", "`bundle.items`, as board G11-S12 lists them"],
  ["G11-S34", "What a decision binds", "`reviewId` in the route; `decision`, `reason` and `subjectDigest` in the body"],
  ["G11-S35", "Asked by, date, what to check", "`reviews[].requestedBy`, `.createdAt`, `.reason`"],
  ["G11-S35", "Reviewers", "`reviews[].reviewerIds`; names from `eligibleReviewers[].displayName`, or the member id"],
  ["G11-S35", "Decision, reason, date", "`reviews[].decisions[].decision`, `.reason`, `.createdAt`"],
  ["G11-S35", "Whether an approval counts", "`reviews[].decisions[].counted`"],
  ["G11-S35", "Earlier reviews without a use", "`unscopedReviews[]`"],
  ["G11-S36", "Who can be asked", "`eligibleReviewers[]`"],
  ["G11-S36", "Your role", "`viewer.role`"],
  ["G11-S30", "Age of a request", "Not recorded: no list route"],
  ["G11-S32", "Information boundary; intended use", "Not recorded as single fields"],
];
const PACK_FIELDS = [
  ["G11-S40", "Approved use", "`states[scope]`, and the review that gives it for `subjectDigest`"],
  ["G11-S42", "File name", "first 16 characters of `bundle.bundleDigest`"],
  ["G11-S42", "Pack SHA-256", "computed from the bytes; must equal `x-content-sha256`"],
  ["G11-S42", "Contents SHA-256", "computed from `contents.json`; must equal `x-contents-sha256` when sent"],
  ["G11-S42", "Path and digest of each member", "`contents.json` `members[].path`, `.sha256`"],
  ["G11-S42", "Evidence item of a member", "`members[].bundleItem`"],
  ["G11-S42", "Included or digest only, and why", "`members[].inclusion`, `.reason`, `.snapshotId`"],
  ["G11-S42", "Offline commands", "the file name and contents digest above"],
  ["G11-S41", "Summary figures, footnotes, origin", "Not shown on the page; `summary.md` and `records/summary.json` in the pack"],
  ["G11-S44", "Recipients and delivery", "Not recorded: no delivery service"],
];

export async function build() {
  const common = { g: "G11", generatedBy: "apps/web/scripts/review-export-boards.mjs", route: "/reviews/bundle?project=<project id>&kind=<kind>&id=<result id>" };
  return {
    review: { meta: { ...common, title: "Evidence-bound review", issues: ["#98", "#1295", "#1264"] },
      scopes: SCOPES.map(({ scope, label, meaning }) => ({ scope, label, meaning })), states: reviewStates(), missing: reviewMissing(),
      fields: REVIEW_FIELDS.map(([screen, label, source]) => ({ screen, label, source })) },
    pack: { meta: { ...common, title: "Evidence-pack export", issues: ["#108", "#1295", "#1267"] },
      states: await packStates(), missing: packMissing(), fields: PACK_FIELDS.map(([screen, label, source]) => ({ screen, label, source })) },
  };
}

/** A placeholder such as <code> would be read as an HTML tag and disappear, so its bracket is escaped. */
const table = (head, rows) => plainTable(head, rows.map((row) => row.map((value) => value.replaceAll("<", "\\<"))));

const evidenceText = (evidence) => ["unit test", "browser check", "wording only"].flatMap((how) => {
  const files = evidence.filter((entry) => entry.how === how).map((entry) => (how === "unit test" ? `"${entry.find}"` : null));
  if (!files.length || (how === "wording only" && evidence.some((entry) => entry.how !== "wording only"))) return [];
  return [files[0] ? `Unit test ${files.join(", ")}` : how === "browser check" ? "Browser check" : "Wording only"];
}).join("; ");

export function tables(board) {
  return {
    states: table(["State ID", "State", "Shown when", "Title", "Message", "Main action", "Shown by"],
      board.states.map((s) => [`\`${s.id}\``, s.name, s.when, s.title, s.message || "none", s.action, evidenceText(s.evidence)])),
    missing: table(["State ID", "Asked for", "In the brief", "Why the page cannot show it"], board.missing.map((s) => [`\`${s.id}\``, s.name, s.brief, s.gap])),
    fields: table(["Screen", "Shown value", "Field"], board.fields.map((f) => [f.screen, f.label, f.source])),
    ...(board.scopes ? { scopes: table(["Use", "API value", "What an approval means"], board.scopes.map((s) => [s.label, `\`${s.scope}\``, s.meaning])) } : {}),
  };
}

export async function outputs() {
  const data = await build();
  return Object.fromEntries(Object.keys(BOARDS).flatMap((key) => [
    [DATA[key], `${JSON.stringify(data[key], null, 1)}\n`], [BOARDS[key], fill(read(BOARDS[key]), tables(data[key]))]]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = await outputs();
  if (process.argv.includes("--write")) for (const [path, text] of Object.entries(want)) writeFileSync(new URL(path, platform), text);
  else {
    const stale = Object.entries(want).filter(([path, text]) => { try { return read(path) !== text; } catch { return true; } }).map(([path]) => path);
    if (stale.length) { console.error(`Stale: ${stale.join(", ")}. Run with --write.`); process.exit(1); }
    console.log("The review and evidence-pack boards match the page.");
  }
}
