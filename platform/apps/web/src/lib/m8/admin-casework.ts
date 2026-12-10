// #112: labelled administration casework prototype. Moderation, security and support cases are separate queues,
// each tied to exact resource IDs, the permission an action needs and a timeline. Every outcome stays in this
// browser tab: no account, grant, notice, deletion or content change is written anywhere.

export type Queue = "moderation" | "security" | "support";
export type Permission = "moderate_content" | "handle_security" | "handle_support";

export type DemoActor = { id: string; name: string; detail: string; permissions: readonly Permission[] };

/** Demo perspectives only. Choosing one never changes the current user's real access. */
export const ACTORS: readonly DemoActor[] = [
  { id: "kenji", name: "Kenji Mori", detail: "Demo moderator and support agent. Cannot handle security cases.", permissions: ["moderate_content", "handle_support"] },
  { id: "ana", name: "Ana Ruiz", detail: "Second demo moderator. Reviews appeals on content another moderator hid.", permissions: ["moderate_content"] },
  { id: "sam", name: "Sam Okafor", detail: "Demo security and support agent. Cannot moderate content.", permissions: ["handle_security", "handle_support"] },
  { id: "author", name: "Post author", detail: "Demo community member who wrote the reported post. No administrative permission.", permissions: [] },
  { id: "viewer", name: "Workspace viewer", detail: "Demo project viewer. No administrative permission.", permissions: [] },
];

export const PERMISSION_LABEL: Record<Permission, string> = {
  moderate_content: "Moderate public content",
  handle_security: "Handle security cases",
  handle_support: "Handle support requests",
};

export const SUPPORT_CASE_ID = "SUP-0118";
export const SUPPORT_TAB_KEY = "gefi.admin.support-case.v1";

export const SECURITY_CASE_ID = "SEC-0004";

/** Exact case routes only: an unknown, repeated or differently cased ID never falls back to another case. */
export function caseSelection(value: string | string[] | undefined): "queues" | "support" | "security" | "unavailable" {
  return value === undefined ? "queues" : value === SUPPORT_CASE_ID ? "support" : value === SECURITY_CASE_ID ? "security" : "unavailable";
}
/** Kept for existing callers; routes the same exact IDs as caseSelection. */
export const supportCaseSelection = caseSelection;

export type CaseSelection = ReturnType<typeof caseSelection>;

export type Resource = { id: string; label: string; href?: string };
export type TimelineEntry = { at: string; text: string };

export type ActionType =
  | "hide"
  | "dismiss"
  | "appeal"
  | "restore"
  | "uphold"
  | "review_latest"
  | "contain"
  | "false_positive"
  | "explain_access"
  | "escalate_owner"
  | "route_claim_review"
  | "start_identity_check"
  | "delete_profile_data";

type ActionRule = {
  label: string;
  /** Permission needed; "author" means only the content author may act. */
  needs: Permission | "author";
  needsDirectory?: boolean;
  /** Planned capability with no service behind it: always refused. */
  planned?: boolean;
};

export const ACTION_RULES: Record<ActionType, ActionRule> = {
  hide: { label: "Hide with reason", needs: "moderate_content" },
  dismiss: { label: "Dismiss the reports", needs: "moderate_content" },
  appeal: { label: "Appeal the decision", needs: "author" },
  restore: { label: "Restore the post", needs: "moderate_content" },
  uphold: { label: "Keep the post hidden", needs: "moderate_content" },
  review_latest: { label: "Review the latest account state", needs: "handle_security", needsDirectory: true },
  contain: { label: "Propose a 7-day suspension", needs: "handle_security", needsDirectory: true },
  false_positive: { label: "Mark as false positive", needs: "handle_security" },
  explain_access: { label: "Check the requester's effective access", needs: "handle_support", needsDirectory: true },
  escalate_owner: { label: "Ask the project owner to decide", needs: "handle_support" },
  route_claim_review: { label: "Route to model claim review", needs: "handle_support" },
  start_identity_check: { label: "Start the identity check", needs: "handle_support", needsDirectory: true },
  delete_profile_data: { label: "Delete the profile data", needs: "handle_support", planned: true },
};

export type CaseStatus =
  | "reported"
  | "hidden"
  | "appealed"
  | "restored"
  | "upheld"
  | "dismissed"
  | "open"
  | "suspension_proposed"
  | "closed_false_positive"
  | "answered"
  | "with_owner"
  | "routed"
  | "identity_pending";

export const STATUS_LABEL: Record<CaseStatus, string> = {
  reported: "Reported · awaiting a moderator",
  hidden: "Hidden · author may appeal",
  appealed: "Appealed · awaiting a different moderator",
  restored: "Restored after appeal",
  upheld: "Kept hidden after appeal",
  dismissed: "Reports dismissed",
  open: "Open",
  suspension_proposed: "Suspension proposed · not applied",
  closed_false_positive: "Closed as false positive",
  answered: "Answered",
  with_owner: "Waiting for the project owner",
  routed: "Routed to model claim review",
  identity_pending: "Identity check started · deletion still planned",
};

export type AdminCase = {
  id: string;
  queue: Queue;
  title: string;
  priority: "High" | "Normal";
  status: CaseStatus;
  resources: readonly Resource[];
  evidence: readonly string[];
  timeline: readonly TimelineEntry[];
  /** Server-side version of the case; `seenVersion` is what this tab last read. A mismatch blocks writes. */
  version: number;
  seenVersion: number;
  moderationDecision?: { id: string; resourceId: string; moderatorId: string; reason: string };
  appealOf?: string;
  scope: string;
};

export const HIDE_REASONS = [
  { id: "", label: "Choose a reason" },
  { id: "performance_claim", label: "Unsupported performance claim" },
  { id: "spam", label: "Spam or promotion" },
  { id: "personal_data", label: "Exposes personal data" },
] as const;

export const INITIAL_CASES: readonly AdminCase[] = [
  {
    id: "MOD-0031",
    queue: "moderation",
    title: "Community post claims “guaranteed 30% returns”",
    priority: "Normal",
    status: "reported",
    resources: [{ id: "POST-0412", label: "Public community post (fixture; live posting is not connected)" }],
    evidence: ["Reported by 2 members", "Automated flag: performance claim (a suggestion, not a decision)"],
    timeline: [
      { at: "1 Dec 2026, 09:12 UTC", text: "Post published by the author" },
      { at: "1 Dec 2026, 10:05 UTC", text: "Second member report received" },
    ],
    version: 1,
    seenVersion: 1,
    scope: "Public content only. Model release approval and dataset rights are reviewed in Governance, not here.",
  },
  {
    id: "SEC-0004",
    queue: "security",
    title: "Repeated failed report exports by guest-7731",
    priority: "High",
    status: "open",
    resources: [
      { id: "guest-7731", label: "Guest account" },
      { id: "RPT-0012", label: "Report", href: "/reports" },
      { id: "DS-0102", label: "Dataset metadata", href: "/data" },
      { id: "PRJ-011", label: "Project · viewer access" },
    ],
    evidence: ["Export rate rule (demo log): 41 attempts, 0 succeeded", "No geolocation is shown for synthetic records"],
    timeline: [
      { at: "30 Nov 2026, 22:40 UTC", text: "First failed export of RPT-0012" },
      { at: "30 Nov 2026, 23:12 UTC", text: "41st failed attempt; rule raised SEC-0004" },
    ],
    // Another admin changed the account after this tab loaded it: writes are refused until it is re-read.
    version: 2,
    seenVersion: 1,
    scope: "Affects PRJ-011 viewer access only. 0 running jobs; 1 open discussion.",
  },
  {
    id: SUPPORT_CASE_ID,
    queue: "support",
    title: "“I can't open FR-118”",
    priority: "Normal",
    status: "open",
    resources: [
      { id: "FR-118", label: "Federated round", href: "/federations" },
      { id: "guest-7731", label: "Requester" },
    ],
    evidence: ["Requester message: the round page says access denied", "Due 2 Dec 2026"],
    timeline: [{ at: "1 Dec 2026, 08:30 UTC", text: "Request opened in-app" }],
    version: 1,
    seenVersion: 1,
    scope: "Support can read the requester's grant summary. Only the FR-118 project owner can grant access.",
  },
  {
    id: "SUP-0120",
    queue: "support",
    title: "Dispute of the AUC claim on LST-0029",
    priority: "Normal",
    status: "open",
    resources: [{ id: "LST-0029", label: "Marketplace listing", href: "/marketplace" }],
    evidence: ["Requester says the stated AUC does not match the published evaluation", "Due 8 Dec 2026"],
    timeline: [{ at: "2 Dec 2026, 14:02 UTC", text: "Dispute opened in-app" }],
    version: 1,
    seenVersion: 1,
    scope: "A model claim is decided in claim review with its evaluation evidence, not by support or moderation.",
  },
  {
    id: "SUP-0123",
    queue: "support",
    title: "Privacy request: delete my profile data",
    priority: "Normal",
    status: "open",
    resources: [{ id: "USR-0384", label: "Requester profile" }],
    evidence: ["Handled as a privacy request, not escalated as litigation", "Due 30 Dec 2026"],
    timeline: [{ at: "30 Nov 2026, 16:45 UTC", text: "Request opened in-app" }],
    version: 1,
    seenVersion: 1,
    scope: "Identity must be checked first. Deletion itself is planned: no deletion service exists.",
  },
];

/** Actions offered for a case in its current state. Permission is checked when the action runs. */
export function availableActions(c: AdminCase): ActionType[] {
  switch (c.id) {
    case "MOD-0031":
      return c.status === "reported" ? ["hide", "dismiss"] : c.status === "hidden" ? ["appeal"] : c.status === "appealed" ? ["restore", "uphold"] : [];
    case "SEC-0004":
      if (c.status !== "open") return [];
      return c.seenVersion < c.version ? ["review_latest", "contain", "false_positive"] : ["contain", "false_positive"];
    case SUPPORT_CASE_ID:
      return c.status === "open" ? ["explain_access", "escalate_owner"] : [];
    case "SUP-0120":
      return c.status === "open" ? ["route_claim_review"] : [];
    case "SUP-0123":
      return c.status === "open" ? ["start_identity_check", "delete_profile_data"] : c.status === "identity_pending" ? ["delete_profile_data"] : [];
    default:
      return [];
  }
}

export type Outcome =
  | "done"
  | "no_permission"
  | "not_author"
  | "same_admin"
  | "conflict"
  | "reason_required"
  | "service_unavailable"
  | "not_available"
  | "not_now";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  done: "Done in this tab",
  no_permission: "Refused · missing permission",
  not_author: "Refused · only the author can appeal",
  same_admin: "Refused · needs a different moderator",
  conflict: "Refused · the case changed",
  reason_required: "Refused · reason required",
  service_unavailable: "Not completed · directory unavailable",
  not_available: "Not available · planned capability",
  not_now: "Refused · not available in this state",
};

export type LogEntry = { seq: number; caseId: string; actorId: string; actor: string; action: ActionType; outcome: Outcome; message: string };

export type CaseworkState = { cases: Record<string, AdminCase>; log: LogEntry[]; directoryAvailable: boolean };

export function startCasework(): CaseworkState {
  const cases: Record<string, AdminCase> = {};
  for (const c of INITIAL_CASES) cases[c.id] = { ...c };
  return { cases, log: [], directoryAvailable: true };
}

export function casesIn(state: CaseworkState, queue: Queue): AdminCase[] {
  return INITIAL_CASES.filter((c) => c.queue === queue).map((c) => state.cases[c.id]);
}

export function lastFor(state: CaseworkState, caseId: string): LogEntry | undefined {
  for (let i = state.log.length - 1; i >= 0; i--) if (state.log[i].caseId === caseId) return state.log[i];
  return undefined;
}

function isSupportResponse(action: unknown): action is "explain_access" | "escalate_owner" {
  return action === "explain_access" || action === "escalate_owner";
}

const SECURITY_STEPS = ["review_latest", "contain", "false_positive"] as const;
function isSecurityStep(action: unknown): action is (typeof SECURITY_STEPS)[number] {
  return SECURITY_STEPS.includes(action as (typeof SECURITY_STEPS)[number]);
}

/**
 * Store only a demo perspective, the completed response to SUP-0118 and the completed SEC-0004 steps, so a
 * related-resource visit and Back return to the same case. Steps are replayed through act() on read.
 */
export function saveSupportTab(state: CaseworkState, actorId: string): string {
  const done = state.log.find(entry => entry.caseId === SUPPORT_CASE_ID && entry.outcome === "done" && isSupportResponse(entry.action));
  const security = state.log
    .filter(entry => entry.caseId === SECURITY_CASE_ID && entry.outcome === "done" && isSecurityStep(entry.action))
    .map(entry => ({ actorId: entry.actorId, action: entry.action }));
  return JSON.stringify({ actorId, response: done ? { actorId: done.actorId, action: done.action } : null, security });
}

export function readSupportTab(raw: string | null) {
  const initial = startCasework();
  let data: { actorId?: unknown; response?: { actorId?: unknown; action?: unknown }; security?: unknown } | null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  const perspective = data?.actorId;
  const actorId = ACTORS.find(actor => actor.id === perspective)?.id ?? "kenji";
  const response = data?.response;
  const responder = ACTORS.find(actor => actor.id === response?.actorId && actor.permissions.includes("handle_support"));
  let state = responder && isSupportResponse(response?.action)
    ? act(initial, responder.id, SUPPORT_CASE_ID, { type: response.action })
    : initial;
  // Replay security steps in order; stop at the first one that is not a permitted, completed step.
  for (const stepEntry of Array.isArray(data?.security) ? data.security.slice(0, SECURITY_STEPS.length) : []) {
    const handler = ACTORS.find(a => a.id === stepEntry?.actorId && a.permissions.includes("handle_security"));
    if (!handler || !isSecurityStep(stepEntry?.action)) break;
    const next = act(state, handler.id, SECURITY_CASE_ID, { type: stepEntry.action });
    if (next.log.at(-1)?.outcome !== "done") break;
    state = next;
  }
  return { state, actorId };
}

export function act(
  state: CaseworkState,
  actorId: string,
  caseId: string,
  action: { type: ActionType; reason?: string },
): CaseworkState {
  const actor = ACTORS.find((a) => a.id === actorId);
  const current = state.cases[caseId];
  const rule = ACTION_RULES[action.type];
  const record = (outcome: Outcome, message: string, next?: AdminCase): CaseworkState => ({
    ...state,
    cases: next ? { ...state.cases, [caseId]: next } : state.cases,
    log: [...state.log, { seq: state.log.length + 1, caseId, actorId, actor: actor?.name ?? actorId, action: action.type, outcome, message }],
  });
  if (!actor || !current) throw new Error(`Unknown actor or case: ${actorId} ${caseId}`);
  if (!availableActions(current).includes(action.type)) {
    return record("not_now", `${rule.label} does not apply while ${caseId} is “${STATUS_LABEL[current.status]}”.`);
  }
  if (rule.needs === "author") {
    if (actor.id !== "author") return record("not_author", `Only the post author can appeal. ${actor.name} is not the author.`);
  } else if (!actor.permissions.includes(rule.needs)) {
    return record("no_permission", `${actor.name} does not have “${PERMISSION_LABEL[rule.needs]}”. Nothing changed.`);
  }
  if (rule.planned) {
    return record("not_available", "Profile data deletion is planned. No deletion service exists, so nothing was deleted and no confirmation was sent.");
  }
  if (rule.needsDirectory && !state.directoryAvailable) {
    return record("service_unavailable", "The account directory did not respond. Nothing changed. Retry when it is available.");
  }
  const step = (status: CaseStatus, text: string, extra: Partial<AdminCase> = {}): AdminCase => ({
    ...current,
    ...extra,
    status,
    timeline: [...current.timeline, { at: "This tab", text }],
  });

  switch (action.type) {
    case "hide": {
      const reason = HIDE_REASONS.find((r) => r.id === action.reason && r.id !== "");
      if (!reason) return record("reason_required", "Choose a reason before hiding. The author sees it with the appeal option.");
      const decision = { id: `${current.id}-D${current.version}`, resourceId: current.resources[0].id, moderatorId: actor.id, reason: reason.label };
      return record(
        "done",
        `${decision.resourceId} marked hidden in this tab for “${reason.label}”. The author can appeal; no notice was delivered.`,
        step("hidden", `${actor.name} hid ${decision.resourceId}: ${reason.label} · ${decision.id}`, { moderationDecision: decision }),
      );
    }
    case "dismiss":
      return record("done", "Reports dismissed in this tab. POST-0412 stays public.", step("dismissed", `${actor.name} dismissed the reports`));
    case "appeal": {
      const decision = current.moderationDecision;
      if (!decision) return record("not_now", "The original moderation decision is unavailable.");
      return record("done", `Appeal of ${decision.id} for ${decision.resourceId} recorded in this tab. A different moderator must decide.`,
        step("appealed", `Author appealed decision ${decision.id}`, { appealOf: decision.id }));
    }
    case "restore":
    case "uphold": {
      const decision = current.moderationDecision;
      if (!decision || current.appealOf !== decision.id) {
        return record("not_now", "The appeal could not be matched to its original moderation decision.");
      }
      if (decision.moderatorId === actor.id) {
        return record("same_admin", `${actor.name} hid this post, so a different moderator must decide the appeal.`);
      }
      return action.type === "restore"
        ? record("done", `${decision.resourceId} restored in this tab after appeal. No notice was delivered.`,
          step("restored", `${actor.name} restored ${decision.resourceId} on appeal of ${decision.id}`))
        : record("done", `${decision.resourceId} stays hidden after appeal (${decision.reason}). No notice was delivered.`,
          step("upheld", `${actor.name} kept ${decision.resourceId} hidden on appeal of ${decision.id}`));
    }
    case "review_latest":
      return record(
        "done",
        "Latest account state read. Kenji Mori had already limited guest-7731 to read-only on PRJ-011. You can now decide.",
        step("open", "Re-read guest-7731: read-only on PRJ-011 since 23:20 UTC (changed by Kenji Mori)", { seenVersion: current.version }),
      );
    case "contain":
      if (current.seenVersion < current.version) {
        return record("conflict", "guest-7731 changed after you opened this case. Review the latest account state before continuing.");
      }
      return record(
        "done",
        "Suspension of guest-7731 on PRJ-011 for 7 days proposed in this tab only. No account was suspended: the account service is not connected.",
        step("suspension_proposed", `${actor.name} proposed a 7-day suspension on PRJ-011`),
      );
    case "false_positive":
      if (current.seenVersion < current.version) {
        return record("conflict", "guest-7731 changed after you opened this case. Review the latest account state before continuing.");
      }
      return record("done", "SEC-0004 closed as a false positive in this tab. Access is unchanged.", step("closed_false_positive", `${actor.name} closed SEC-0004 as false positive`));
    case "explain_access":
      return record(
        "done",
        "guest-7731 has no grant on FR-118 (demo directory). Support cannot grant it; ask the project owner.",
        step("answered", `${actor.name} explained the effective access: no FR-118 grant`),
      );
    case "escalate_owner":
      return record("done", "Request handed to the FR-118 project owner in this tab. No message was sent.", step("with_owner", `${actor.name} asked the FR-118 owner to decide`));
    case "route_claim_review":
      return record(
        "done",
        "Dispute routed to model claim review in this tab. Support and moderation do not decide model claims.",
        step("routed", `${actor.name} routed the dispute to claim review`),
      );
    case "start_identity_check":
      return record(
        "done",
        "Identity check started in this tab. No verification has happened, and deletion remains unavailable.",
        step("identity_pending", `${actor.name} started the identity check`),
      );
    default:
      return record("not_now", `${rule.label} is not handled.`);
  }
}

export const QUEUE_INFO: Record<Queue, { title: string; summary: string }> = {
  moderation: {
    title: "Content moderation",
    summary: "Public community content only. These actions apply to a reported post.",
  },
  security: { title: "Security cases", summary: "Cases raised by detection rules, tied to the accounts and resources involved." },
  support: { title: "Support requests", summary: "Member requests, answered from the records they name or routed to the owner who decides." },
};
