/**
 * G09 · Funding and learning decisions (#110, #111).
 *
 * Board copy comes from g09-decisions-board.json, a trimmed copy of
 * platform/docs/design/g01-g10/data/g09.json (screens, states, held decisions
 * and fixture rows only). Every amount shown by the working parts is derived
 * from the funding fixtures here, never typed in. Nothing in this module sends,
 * records, collects, awards or pays anything: states that need a service that
 * does not exist are reachable only as labelled demo states.
 */
import board from "./g09-decisions-board.json" with { type: "json" };
import { SUBJECT_LABELS, formatUsdCents, parseUsdCents } from "./funding-brief";
import { BOUNTIES, STATUS_LABEL, SPONSORSHIP, act, sponsorshipAmounts, startJourney, type Bounty, type Journey, type Sponsorship } from "./funding-programme";

export type BoardRowAction = { act: string; to: string; ctx?: string; st?: string; alias?: string };
export type BoardRow = (string | BoardRowAction)[];
export type BoardTable = { title: string; cols: string[]; rows: BoardRow[] };
export type BoardCard = { title: string; tag: string; tone: string; rows: [string, string][]; act?: string; to?: string; off?: string; ctx?: string };
export type BoardState = {
  key: string; label: string; tone: string; title: string; text: string; task?: string; cta?: string; to?: string; chip?: string;
  kv?: [string, string][]; rows?: BoardRow[];
};
export type BoardGate = { title: string; text: string; owner: string; needs: string; until: string; options: string[]; cta: string };
export type BoardChart = { title: string; unit: string; period: string; decimals: number; labels: string[]; series: { name: string; values: number[] }[]; note: string };
export type BoardScreen = {
  id: string; route: string; h1: string; lede?: string; ctx?: string; chip?: string; kv?: [string, string][];
  cardsTitle?: string | null; cards?: BoardCard[] | null; tableLabel?: string; cols?: string[]; rows?: BoardRow[];
  tables?: BoardTable[] | null; chart?: BoardChart; gate?: BoardGate; states: BoardState[]; actions?: (string | null)[][]; search?: string;
};
export type ScreenKey =
  | "hub" | "brief" | "mine" | "sponsorship" | "bounties" | "claim" | "review"
  | "settle" | "payout" | "invest" | "learn" | "paths" | "certs" | "community";

const SCREENS = (board as unknown as { screens: Record<ScreenKey, BoardScreen> }).screens;

export function boardScreen(key: ScreenKey): BoardScreen {
  return SCREENS[key];
}

/** The state a `?state=` value selects on one screen, or null. Unknown keys select nothing. */
export function boardState(key: ScreenKey, stateKey: string | null | undefined): BoardState | null {
  if (!stateKey) return null;
  return SCREENS[key].states.find((s) => s.key === stateKey) ?? null;
}

/**
 * Where a board link goes in the product. The board's "screens" are sections of
 * /funding and /learn or pages of their own; the anchors are the section headings.
 */
const FUNDING_SECTIONS = new Set(["hub", "brief", "brief-bot", "sponsorship", "bounties", "claim", "review"]);

export function boardHref(to: string, state?: string | null): string {
  // /funding holds several board screens, so its states are named `<screen>.<state>`.
  const q = state ? `state=${FUNDING_SECTIONS.has(to) ? `${to}.` : ""}${encodeURIComponent(state)}` : "";
  const routes: Record<string, [string, string]> = {
    hub: ["/funding", "funding-overview-title"],
    brief: ["/funding", "brief-title"],
    "brief-bot": ["/funding?subject=bot", "brief-title"],
    mine: ["/funding/requests", ""],
    sponsorship: ["/funding?instrument=rd_sponsorship", "fp-sp"],
    bounties: ["/funding", "fp-bl"],
    claim: ["/funding?bounty=BNT-0007", "fp-j"],
    review: ["/funding?bounty=BNT-0007&step=review", "fp-review"],
    settle: ["/funding/collection", ""],
    payout: ["/funding/payouts", ""],
    invest: ["/funding/investment", ""],
    learn: ["/learn", ""],
    paths: ["/learn/paths", ""],
    certs: ["/learn/certificates", ""],
    community: ["/community/groups", ""],
  };
  const [path, anchor] = routes[to] ?? ["/funding", ""];
  const joined = q ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path;
  return anchor ? `${joined}#${anchor}` : joined;
}

/** The state key a page was opened with, from Next search params. */
export function stateParam(params: Record<string, string | string[] | undefined>, name = "state"): string | null {
  const value = params[name];
  return typeof value === "string" && /^([a-z]{1,16}\.)?[a-z0-9]{1,24}$/.test(value) ? value : null;
}

/** Splits a /funding `?state=<screen>.<key>` into the state for each screen it names (one at most). */
export function fundingStates(value: string | null) {
  const out: Partial<Record<ScreenKey, BoardState>> = {};
  if (!value || !value.includes(".")) return out;
  const [screen, key] = value.split(".") as [ScreenKey, string];
  if (!["hub", "brief", "sponsorship", "bounties", "claim", "review"].includes(screen)) return out;
  const state = boardState(screen, key);
  if (state) out[screen] = state;
  return out;
}

// ---------------------------------------------------------------- G09-S01 overview

export function fundingOverview(project: Sponsorship = SPONSORSHIP, bounties: readonly Bounty[] = BOUNTIES) {
  const amounts = sponsorshipAmounts(project);
  const [target, committed, available, paid] = amounts.rows.map((r) => r.cents);
  const live = bounties.filter((b) => ["open", "claimed", "submitted", "changes_requested"].includes(b.status));
  const livePledged = live.reduce((sum, b) => sum + b.budgetCents, 0);
  return {
    target, committed, available, paid, share: amounts.committedShare,
    bounties: bounties.length, liveCount: live.length, livePledged,
    tiles: [
      ["Sponsorship " + project.id, `${formatUsdCents(committed)} committed of ${formatUsdCents(target)} target (${amounts.committedShare}%)`],
      ["Bounties", `${bounties.length} · ${live.length} open, claimed or in review · ${formatUsdCents(livePledged)} in demo pledges`],
      ["Available", `${formatUsdCents(available)} · collection is not implemented`],
      ["Paid", `${formatUsdCents(paid)} · payouts are not implemented`],
    ] as [string, string][],
  };
}

// ---------------------------------------------------------------- G09-S02 brief subject

export const SUBJECTS = SUBJECT_LABELS;
export type Subject = keyof typeof SUBJECTS;
export function parseSubject(value: string | null | undefined): Subject | null {
  return value && value in SUBJECTS ? (value as Subject) : null;
}

// ---------------------------------------------------------------- G09-S03 requests and pledges

/** The three example briefs from the board, in the payload shape a retained brief stores. */
export const EXAMPLE_REQUESTS: readonly Readonly<Record<string, string>>[] = [
  {
    instrument: "task_bounty", subject: "model", amount: "400000",
    deliverable: "Receivables-lag step for the cash-flow template, with unit tests",
    evidence: "Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1",
    milestone: "Draft module by 15 Dec 2026",
    rights: "Contributor licenses the code under Apache-2.0; Northwind keeps its data",
    reviewer: "Model owner for MDL-0007",
    dispute: "One change request, then a second reviewer within 5 business days",
  },
  {
    instrument: "rd_sponsorship", subject: "model", amount: "1000000",
    deliverable: "Loan schedule template (milestone M3)",
    evidence: "Template loads and reproduces the published loan schedule example",
    milestone: "Milestone M3 by 26 Feb 2027",
    rights: "Contributor licenses the template under Apache-2.0; Northwind keeps its data",
    reviewer: "Model owner for MDL-0007",
    dispute: "One change request, then a second reviewer within 5 business days",
  },
  {
    instrument: "task_bounty", subject: "bot", amount: "300000",
    deliverable: "Simulated-order test harness for a paper rebalancing bot",
    evidence: "The harness replays the labelled paper orders and reports every rejected order",
    milestone: "Harness by 31 Jan 2027",
    rights: "Contributor licenses the code under Apache-2.0; Northwind keeps its data",
    reviewer: "Bot owner for the paper rebalancing bot",
    dispute: "One change request, then a second reviewer within 5 business days",
  },
];

export type RequestRow = { id: string; title: string; type: string; cents: number; state: string; seenBy: string };

const INSTRUMENT_LABEL: Record<string, string> = { task_bounty: "Task bounty", rd_sponsorship: "Research sponsorship" };

/** First line of the deliverable, which is what a person recognises a brief by. */
export function requestRow(id: string, payload: Readonly<Record<string, string>>): RequestRow {
  const subject = parseSubject(payload.subject);
  return {
    id,
    title: payload.deliverable.replace(/, with unit tests$/, ""),
    type: `${INSTRUMENT_LABEL[payload.instrument] ?? payload.instrument}${subject ? ` · ${SUBJECTS[subject].replace(/^A /, "a ")}` : ""}`,
    cents: Number(payload.amount),
    state: "Draft · kept in this tab",
    seenBy: "Only you",
  };
}

/** Search over the briefs in this tab; the total is over every brief, the count over the ones shown. */
export function requestsView(rows: readonly RequestRow[], query: string) {
  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => [r.id, r.title, r.type, r.state].join(" ").toLowerCase().includes(q)) : [...rows];
  const totalCents = rows.reduce((sum, r) => sum + (Number.isSafeInteger(r.cents) ? r.cents : 0), 0);
  const state: "none" | "nomatch" | "local" = rows.length === 0 ? "none" : shown.length === 0 ? "nomatch" : "local";
  return {
    shown, state, totalCents,
    count: `${shown.length} of ${rows.length} ${rows.length === 1 ? "request" : "requests"}`,
    hidden: rows.length - shown.length,
  };
}

/** Pledges whose sponsor is the signed-in demo organisation. */
export function myPledges(sponsor = "Northwind Analytics (demo)", project: Sponsorship = SPONSORSHIP) {
  return project.pledges.filter((p) => p.sponsor === sponsor);
}

// ---------------------------------------------------------------- G09-S04 sponsorship chart and draft pledge

/** Five stages, in order, all derived from the sponsorship record. */
export function sponsorshipStages(project: Sponsorship = SPONSORSHIP) {
  const { rows } = sponsorshipAmounts(project);
  const all = project.pledges.reduce((sum, p) => sum + p.amountCents, 0);
  const cents = (key: string) => rows.find((r) => r.key === key)!.cents;
  return [
    { label: "Target", cents: cents("target") },
    { label: "All pledges", cents: all },
    { label: "Committed", cents: cents("committed") },
    { label: "Available", cents: cents("available") },
    { label: "Paid", cents: cents("paid") },
  ];
}

export const PLEDGE_SPONSORS = ["Northwind Analytics (demo)", "Harbor Credit Union (demo)", "Individual sponsor (demo)"] as const;
export const PLEDGE_AGREEMENTS = { draft: "Draft agreement", none: "No agreement" } as const;

export function stillUncommitted(project: Sponsorship = SPONSORSHIP) {
  const { rows } = sponsorshipAmounts(project);
  return rows[0].cents - rows[1].cents;
}

export type PledgeOutcome =
  | { kind: "invalid"; errors: Record<string, string> }
  | { kind: "refused"; title: string; message: string; cents: number }
  | { kind: "draft"; cents: number; counted: boolean; committedAfter: number; shareAfter: number; message: string };

/**
 * Checks a draft pledge against "Committed does not exceed target". A draft is
 * only a preview: no total changes until a pledge service acknowledges it.
 */
export function evaluatePledge(input: { sponsor?: string; amount?: string; agreement?: string }, project: Sponsorship = SPONSORSHIP): PledgeOutcome {
  const errors: Record<string, string> = {};
  const room = stillUncommitted(project);
  const { rows, committedShare } = sponsorshipAmounts(project);
  const target = rows[0].cents;
  const committed = rows[1].cents;
  if (!PLEDGE_SPONSORS.includes(input.sponsor as (typeof PLEDGE_SPONSORS)[number])) errors.sponsor = "Choose who is pledging.";
  if (!(input.agreement && input.agreement in PLEDGE_AGREEMENTS)) errors.agreement = "Choose the agreement state.";
  const cents = parseUsdCents(input.amount ?? "");
  const amountHint = `Enter an amount above 0 and at most ${formatUsdCents(room)}, the amount still uncommitted, for example 2500 or 2,500.00.`;
  if (cents === null || cents <= 0) errors.pamount = amountHint;
  if (Object.keys(errors).length) return { kind: "invalid", errors };
  const amount = cents as number;
  const counted = input.agreement === "draft";
  if (counted && committed + amount > target)
    return {
      kind: "refused",
      cents: amount,
      title: "Not kept · this would exceed the target",
      message: `A pledge of ${formatUsdCents(amount)} would bring committed to ${formatUsdCents(committed + amount)}, above the ${formatUsdCents(target)} target. The most that can still be committed is ${formatUsdCents(room)}. Your other entries are kept and no total changed.`,
    };
  if (!counted && amount > room)
    return { kind: "invalid", errors: { pamount: amountHint } };
  const committedAfter = counted ? committed + amount : committed;
  const shareAfter = target ? Math.round((committedAfter / target) * 100) : 0;
  return {
    kind: "draft",
    cents: amount,
    counted,
    committedAfter,
    shareAfter,
    message: counted
      ? `${formatUsdCents(amount)} from ${input.sponsor} with a draft agreement. If it were recorded, committed would be ${formatUsdCents(committedAfter)} (${shareAfter}% of target). It has not been recorded: only you can see it and the totals above are unchanged.`
      : `${formatUsdCents(amount)} from ${input.sponsor} with no agreement. If it were recorded it would not be counted as committed, which stays ${formatUsdCents(committed)} (${committedShare}% of target). It has not been recorded: only you can see it and the totals above are unchanged.`,
  };
}

// ---------------------------------------------------------------- G09-S05 bounty search

/** Text search beside the status filter; it matches ID, title, status and claimant. */
export function searchBounties(rows: readonly Bounty[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((b) => [b.id, b.title, STATUS_LABEL[b.status], b.claimant ?? "", b.evaluation].join(" ").toLowerCase().includes(q));
}

// ---------------------------------------------------------------- G09-S06 / S07 journey for a chosen bounty

/**
 * "Open review" from the list: the same simulated rules replayed to submission 1, so the reviewer reads a log that
 * shows how the submission got there (post, claim, a refused unreadable PR, a readable PR). Nothing is recorded.
 */
export function replayToReview(bounty: Bounty): Journey {
  let j = startJourney(bounty, "draft");
  j = act(j, "sponsor", { type: "post" });
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-unreachable" });
  return act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
}

/** The checks shown beside the decision, from the static reference "Submission S-1". */
export const REVIEW_CHECKS: readonly { check: string; boundTo: string; result: string }[] = [
  { check: "C-01 reconciliation", boundTo: "RUN-2296", result: "Passes (simulated)" },
  { check: "Private test set held by the sponsor", boundTo: "PR #212 @ 5be0d14", result: "3 of 4 passed · negative days-sales-outstanding accepted without validation" },
  { check: "Acceptance criterion", boundTo: "RUN-2291 inputs", result: "Not met by the checks: one private test fails · the reviewer decides" },
];

/** Evidence cards for "Artifact to submit": what each artifact covers and what it is bound to. */
export const EVIDENCE_CARDS: Record<string, { covers: string; boundTo: string; check: string; off?: string }> = {
  "pr-reachable": { covers: "Pull request to gefi-models, formula spec and reconciliation test", boundTo: "Model MDL-0007 v1.4-draft · run RUN-2296", check: "GeFi can read this pull request" },
  "pr-unreachable": { covers: "The same change, in a private fork", boundTo: "No model version or run can be read from it", check: "GeFi cannot read this pull request", off: "Cannot be submitted. Link a readable pull request instead; your claim is kept." },
};

export const MAX_CHANGE_REQUESTS = 1;
export function changeRequestsUsed(journey: Journey) {
  return journey.log.filter((e) => e.action === "request_changes" && e.outcome === "done").length;
}

// ---------------------------------------------------------------- amounts and shares

/** round(part ÷ whole × 100), or null when the denominator is empty (shown as unavailable, never 0% or NaN). */
export function share(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}
