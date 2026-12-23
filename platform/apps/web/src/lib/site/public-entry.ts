/**
 * Public home entry (G01-S01): the four ways in, and what the header may say about this
 * browser's session. The only signal is the HTTP status of GET /api/workspace/access;
 * nothing from its body (identity, projects) is ever read on a public page.
 *
 * "Session ended" has no server signal of its own (a 401 looks the same whether or not
 * there was an earlier session). It is inferred only from a browser-local marker that
 * this page sets after an earlier 200, and the copy says no more than that.
 */

export const ACCESS_CHECK_URL = "/api/workspace/access";
export const SESSION_SEEN_KEY = "gefi.session-seen";
export const TRY_HREF = "/explore/models/cash-flow-runway#try";
export const ORGANIZATION_ENTRY_HREF = "/workspace/access";
export const REQUEST_ACCESS_HREF = "/contact?topic=access";

export type EntryCard = {
  id: "available" | "fictional" | "access" | "contact";
  label: string;
  heading: string;
  needs: string;
  keeps: string;
  action: { href: string; label: string };
};

export const ENTRY_CARDS: readonly EntryCard[] = [
  {
    id: "available",
    label: "Available now",
    heading: "Model a financial outcome in your browser",
    needs: "Nothing: no account and no service",
    keeps: "Nothing. The result stays in this tab and is gone on reload",
    action: { href: TRY_HREF, label: "Try the runway example" },
  },
  {
    id: "fictional",
    label: "Fictional records",
    heading: "Look around the demo workspace",
    needs: "Nothing. It does not sign you in",
    keeps: "Nothing of yours. It shows fictional Northwind Analytics (demo) records only",
    action: { href: "/home", label: "Open the demo workspace" },
  },
  {
    id: "access",
    label: "Needs access",
    heading: "Use GeFi with your organization",
    needs: "A current organization session and a project membership",
    keeps: "Your organization’s projects, runs and evidence, under its access rules",
    action: { href: ORGANIZATION_ENTRY_HREF, label: "Sign in through your organization" },
  },
  {
    id: "contact",
    label: "Contact form",
    heading: "Ask for access or a call",
    needs: "Your name and a work email",
    keeps: "Your request is sent to GeFi only when you choose Send request. It does not create an account or grant access",
    action: { href: REQUEST_ACCESS_HREF, label: "Request access" },
  },
];

/** "unchecked": the check has not answered, or answered something that supports no claim (403, 503, network error). */
export type EntryState = "firstvisit" | "returned" | "expired" | "offline" | "unchecked";

export function entryState({ online, accessStatus, hadSession }: { online: boolean; accessStatus: number | null; hadSession: boolean }): EntryState {
  if (!online) return "offline";
  if (accessStatus === 200) return "returned";
  if (accessStatus === 401) return hadSession ? "expired" : "firstvisit";
  return "unchecked";
}

/** `short` is the visible text of the desktop header button; `label` is its accessible name and the menu text. */
export type EntryHeader = { href: string; label: string; short: string };

/** The header's organization link for a state. Every variant leads to organization entry. */
export function entryHeaderLink(state: EntryState): EntryHeader {
  if (state === "returned") return { href: ORGANIZATION_ENTRY_HREF, label: "Open your workspace", short: "Workspace" };
  if (state === "expired") return { href: ORGANIZATION_ENTRY_HREF, label: "Go to organization entry", short: "Organization entry" };
  return { href: ORGANIZATION_ENTRY_HREF, label: "Sign in through your organization", short: "Sign in" };
}

export type EntryStateCopy = { heading: string; message: string; action: { href: string; label: string }; announce: string };

export const ENTRY_STATE_COPY: Record<Exclude<EntryState, "unchecked">, EntryStateCopy> = {
  firstvisit: {
    heading: "Nothing is stored for you yet",
    message: "The page shows the ways in. No result, project or session exists for this browser.",
    action: { href: TRY_HREF, label: "Try the runway example" },
    announce: "",
  },
  returned: {
    heading: "Your organization session is still current",
    message: "Your earlier sign-in is still valid, so you can open your workspace directly. This public page shows no private data.",
    action: { href: ORGANIZATION_ENTRY_HREF, label: "Open your workspace" },
    announce: "Session current. Open your workspace is available.",
  },
  expired: {
    heading: "You are signed out",
    message: "The earlier session has ended. Nothing from it is displayed. Sign in through your organization again, or request access.",
    action: { href: ORGANIZATION_ENTRY_HREF, label: "Go to organization entry" },
    announce: "You are signed out.",
  },
  offline: {
    heading: "You are offline",
    message: "Pages already loaded stay readable and the browser calculation still runs. Opening the workspace or sending the contact form needs a connection.",
    action: { href: TRY_HREF, label: "Try the runway example" },
    announce: "You are offline",
  },
};
