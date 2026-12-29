// #95: builds the pilot-shell board's data and its generated tables. Messages the product already shows are read from
// the code that shows them; the others are marked as proposals with the issue that has to supply the code.
//   node --import ./scripts/ts-extension-hook.mjs scripts/pilot-shell-board.mjs --write | --check
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { firstSentence } from "../src/lib/m8/access-states.ts";
import { SEARCH_PAGES } from "../src/lib/m8/navigation.ts";
import { accessMessage } from "../src/lib/m8/workspace-access-state.ts";
import { noticeRefusal, PILOT_ENTRY_KEYS, PILOT_NOTICE, PROTOTYPE_LABEL } from "../src/lib/pilot-notice.ts";

const platform = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, platform), "utf8");
export const DATA = "docs/design/g11-workbench/data/g11-pilot-shell.json";
export const BOARD = "docs/design/g11-workbench/g11-pilot-shell.md";

const code = (kind, extra = {}) => firstSentence(accessMessage({ kind, hint: null, projectCount: 0, cause: "grant", ...extra }));
/** [id, state, API answer, where the code is, cause, who can fix it, next action, message] */
const built = (id, state, answer, source, cause, fixer, action, message) => ({ id, state, answer, source, cause, fixer, action, message, status: "In code" });
const proposed = (id, state, answer, issue, cause, fixer, action, message) => ({ id, state, answer, source: null, issue, cause, fixer, action, message, status: `Code pending: ${issue}` });
/** The API answers with this code; no page shows it yet, so the message is a proposal. */
const answered = (id, state, answer, source, issue, ...rest) => ({ ...proposed(id, state, answer, issue, ...rest), source, status: `Page pending: ${issue}` });
const API = "apps/api/src/authorization.ts", SESSIONS = "apps/api/src/browser-sessions.ts", MEMBERS = "apps/api/src/member-routes.ts", NOTICE = "apps/api/src/pilot-notice.ts";
const SIGN_IN = "Sign in again", ADMIN = "Organization administrator";

export const STATES = [
  built("G11-S33.signedout", "Signed out", "401 `unauthorized`, or no session cookie", { file: API, code: "unauthorized" }, "No current sign-in", "You", "Sign in", code("signed_out")),
  built("G11-S33.expired", "Session expired", "401 after an earlier success on the page", { file: API, code: "unauthorized" }, "The sign-in ended", "You", SIGN_IN, code("expired")),
  built("G11-S34.mfa", "MFA missing", "401 `mfa_required`", { file: API, code: "mfa_required" }, "The organization requires a second factor; this sign-in did not show one", "You, or your administrator", "Turn it on with the identity provider, then sign in again", code("mfa_required")),
  built("G11-S34.revoked", "Session revoked", "401 `session_revoked`", { file: SESSIONS, code: "session_revoked" }, "Signed out elsewhere, ended by an administrator, membership changed, or expired; the code does not say which", "You, then your administrator", SIGN_IN, code("session_revoked")),
  built("G11-S34.provider", "Identity-provider outage", "503 `identity_verifier_unavailable`", { file: API, code: "identity_verifier_unavailable" }, "The identity service did not answer", "GeFi operator or the provider", "Check access again", code("identity_unavailable")),
  built("G11-S34.membership", "Missing profile, or no organization", "403 `membership_required`", { file: API, code: "membership_required" }, "One code for both; the page names both and does not guess", ADMIN, "Request access", code("denied")),
  proposed("G11-S34.permission", "No permission for this action", "403 `permission_denied`", "#95, page wiring", "Your role does not include the action", "Project owner", "Go back to the project", "Your role in this project does not allow this action. Nothing was changed."),
  built("G11-S34.project", "Wrong or lost project", "Project absent from the grant list", null, "Grant removed, or a link to another project", "Project owner", "Choose another project", code("revoked", { hint: "PRJ-014" })),
  built("G11-S34.noprojects", "No projects yet", "200 with an empty list", null, "No grant for you", "Project owner", "Ask for a grant", code("noprojects")),
  built("G11-S34.service", "Workspace service failure", "503, or an unreadable answer", null, "The access service did not answer", "GeFi operator", "Check access again", code("unavailable")),
  built("G11-S34.offline", "Offline", "No request made", null, "The browser has no connection", "You", "Reconnect, then check again", code("offline", { checkedAt: null })),
  built("G11-S34.checking", "Checking", "Pending", null, "The answer has not arrived", "Nobody yet", "Wait", code("loading")),
  answered("G11-S35.accepted", "Invitation accepted", "201 with the organization and role, and no project", null, "#1276", "Signed in as the invited person", "Nobody", "Open Projects", "You have joined [organization] as [role]."),
  answered("G11-S35.expired", "Invitation expired", "409 `invitation_expired`", { file: MEMBERS, code: "invitation_expired" }, "#1276", "More than 7 days since it was sent", "The person who invited you", "Ask for a new invitation", "This invitation has expired. No access was granted."),
  answered("G11-S35.used", "Invitation already used", "409 `invitation_used`", { file: MEMBERS, code: "invitation_used" }, "#1276", "An invitation works once", "You, or the person who invited you", "Check workspace access", "This invitation has already been used. If you used it, check your workspace access."),
  answered("G11-S35.revoked", "Invitation withdrawn", "409 `invitation_revoked`", { file: MEMBERS, code: "invitation_revoked" }, "#1276", "Withdrawn, or the person who sent it can no longer give this role; the code does not say which", "The person who invited you", "Ask for a new invitation", "This invitation is no longer valid. No access was granted."),
  answered("G11-S35.mismatch", "Invitation for someone else", "403 `invitation_identity_mismatch`", { file: MEMBERS, code: "invitation_identity_mismatch" }, "#1276", "The signed-in account is not the invited one", "You", "Sign in with the invited account", "This invitation is for a different account. No access was granted, and the invitation can still be used."),
  built("G11-S32.notice", "Notice not acknowledged", "403 `pilot_notice_not_acknowledged`", { file: NOTICE, code: "pilot_notice_not_acknowledged" }, "A run was asked for before the notice was accepted", "You", "Read and accept the notice", firstSentence(noticeRefusal("pilot_notice_not_acknowledged"))),
];

export function build() {
  const pilot = PILOT_ENTRY_KEYS.map((key) => SEARCH_PAGES.find((item) => item.key === key));
  return {
    identity: "Fictional fixture: Northwind Analytics / PRJ-014 Atlas Runway Plan",
    meta: { g: "G11", title: "Pilot shell and identity states", issues: ["#95", "#1293", "#1272", "#1273", "#1276"], generatedBy: "apps/web/scripts/pilot-shell-board.mjs" },
    notice: PILOT_NOTICE, prototypeLabel: PROTOTYPE_LABEL,
    navigation: pilot.map((item) => ({ label: item.label, route: `\`${item.href}\`` })),
    hidden: SEARCH_PAGES.filter((item) => !PILOT_ENTRY_KEYS.includes(item.key)).map((item) => item.label),
    states: STATES,
  };
}

const table = (head, rows) => [head, head.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
export function tables(data) {
  return {
    navigation: table(["Entry", "Route"], data.navigation.map((n) => [n.label, n.route])),
    hidden: data.hidden.join(", ") + ".",
    states: table(["State ID", "State", "API answer", "Cause", "Who can fix it", "Next action", "First sentence", "Status"],
      data.states.map((s) => [`\`${s.id}\``, s.state, s.answer, s.cause, s.fixer, s.action, s.message, s.status])),
  };
}

export function outputs() {
  const data = build();
  let board = read(BOARD);
  for (const [name, body] of Object.entries(tables(data))) {
    const open = `<!-- generated:${name} -->`, close = `<!-- /generated:${name} -->`;
    const start = board.indexOf(open), end = board.indexOf(close);
    if (start < 0 || end < start) throw new Error(`the board has no ${name} block`);
    board = `${board.slice(0, start + open.length)}\n${body}\n${board.slice(end)}`;
  }
  return { [DATA]: `${JSON.stringify(data, null, 1)}\n`, [BOARD]: board };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = Object.entries(outputs());
  if (process.argv.includes("--write")) for (const [path, text] of want) writeFileSync(new URL(path, platform), text);
  else if (want.some(([path, text]) => read(path) !== text)) { console.error("Stale. Run with --write."); process.exit(1); }
}
