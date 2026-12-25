// #95: builds the pilot-shell board's data and its generated tables. Messages the product already shows are read from
// the code that shows them; the others are marked as proposals with the issue that has to supply the code.
//   node --import ./scripts/ts-extension-hook.mjs scripts/pilot-shell-board.mjs --write | --check
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { firstSentence } from "../src/lib/m8/access-states.ts";
import { NAV } from "../src/lib/m8/navigation.ts";
import { accessMessage } from "../src/lib/m8/workspace-access-state.ts";
import { PILOT_ENTRY_KEYS, PILOT_NOTICE, PROTOTYPE_LABEL } from "../src/lib/pilot-notice.ts";

const platform = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, platform), "utf8");
export const DATA = "docs/design/g11-workbench/data/g11-pilot-shell.json";
export const BOARD = "docs/design/g11-workbench/g11-pilot-shell.md";

const code = (kind, extra = {}) => firstSentence(accessMessage({ kind, hint: null, projectCount: 0, cause: "grant", ...extra }));
/** [id, state, API answer, where the code is, cause, who can fix it, next action, message] */
const built = (id, state, answer, source, cause, fixer, action, message) => ({ id, state, answer, source, cause, fixer, action, message, status: "In code" });
const proposed = (id, state, answer, issue, cause, fixer, action, message) => ({ id, state, answer, source: null, issue, cause, fixer, action, message, status: `Code pending: ${issue}` });
const API = "apps/api/src/authorization.ts", SESSIONS = "apps/api/src/browser-sessions.ts";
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
  proposed("G11-S35.accepted", "Invitation accepted", "Success answer not named yet", "#1276", "Signed in as the invited person", "Nobody", "Open the named project", "You have joined [organization] as [role]. You can open [project]."),
  proposed("G11-S35.expired", "Invitation expired", "`invitation_expired` (proposed)", "#1276", "More than 7 days since it was sent", "The person who invited you", "Ask for a new invitation", "This invitation has expired. No access was granted."),
  proposed("G11-S35.used", "Invitation already used", "`invitation_used` (proposed)", "#1276", "An invitation works once", "You, or the person who invited you", "Check workspace access", "This invitation has already been used. If you used it, check your workspace access."),
  proposed("G11-S35.mismatch", "Invitation for someone else", "`invitation_identity_mismatch` (proposed)", "#1276", "The signed-in account is not the invited one", "You", "Sign in with the invited account", "This invitation is for a different account. No access was granted, and the invitation can still be used."),
  proposed("G11-S32.notice", "Notice not acknowledged", "403 `pilot_notice_not_acknowledged` (proposed)", "#1293", "A run was asked for before the notice was accepted", "You", "Read and accept the notice", "Accept the synthetic-data notice before you calculate."),
];

/** The five pilot entries. Labels in code are read from NAV; the others arrive with their page. */
const FUTURE = [["Venture round pack", "`/venture-round-pack` (proposed)", "#1294"], ["Run records", "`/workspace/runs` (proposed)", "#1292"], ["Export", "route not chosen", "#1295"]];

export function build() {
  const items = NAV.flatMap((group) => group.items);
  const now = PILOT_ENTRY_KEYS.map((key) => items.find((item) => item.key === key)).map((item) => ({ label: item.label, route: `\`${item.href}\``, status: "Page exists" }));
  const later = FUTURE.map(([label, route, issue]) => ({ label, route, status: `Page pending: ${issue}` }));
  return {
    identity: "Fictional fixture: Northwind Analytics / PRJ-014 Atlas Runway Plan",
    meta: { g: "G11", title: "Pilot shell and identity states", issues: ["#95", "#1293", "#1272", "#1273", "#1276"], generatedBy: "apps/web/scripts/pilot-shell-board.mjs" },
    notice: PILOT_NOTICE, prototypeLabel: PROTOTYPE_LABEL,
    navigation: [now[0], ...later.slice(0, 2), ...now.slice(1), later[2]],
    hidden: items.filter((item) => !PILOT_ENTRY_KEYS.includes(item.key)).map((item) => item.label),
    states: STATES,
  };
}

const table = (head, rows) => [head, head.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
export function tables(data) {
  return {
    navigation: table(["Entry", "Route", "Status"], data.navigation.map((n) => [n.label, n.route, n.status])),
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
