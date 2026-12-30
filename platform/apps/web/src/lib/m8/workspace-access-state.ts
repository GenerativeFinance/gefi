/**
 * Access states of the authorized workspace (G01-S04, G01-S06) and the service header (G01-S13). The access check
 * answers with an HTTP status; the browser says whether it is online. Nothing here is remembered across page loads:
 * "expired" needs an earlier successful answer on the same page.
 */
import { signInHref } from "./organization-sign-in.ts";

export type AccessOutcome = "current" | "signed_out" | "expired" | "denied" | "unavailable" | "offline" | AccessReason;

/** Refusals the service names itself, by the code it returns. Any other code is dropped and only the status is used. */
export type AccessReason = "mfa_required" | "session_revoked" | "identity_unavailable";
const REASONS: Record<string, { status: number; reason: AccessReason }> = {
  mfa_required: { status: 401, reason: "mfa_required" },
  session_revoked: { status: 401, reason: "session_revoked" },
  identity_verifier_unavailable: { status: 503, reason: "identity_unavailable" },
};

/** The reason for a service code, only where the code arrives with its own status. */
export function accessReason(status: number | null, code: unknown): AccessReason | null {
  const known = typeof code === "string" && Object.hasOwn(REASONS, code) ? REASONS[code] : null;
  return known && known.status === status ? known.reason : null;
}

/** The `error` code of a refused answer, or null. Never throws: an unreadable body leaves the status to decide. */
export async function refusalCode(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : null;
}

/** status null means no answer arrived (a network error or an unreadable answer). */
export function accessOutcome(status: number | null, { online, hadSession }: { online: boolean; hadSession: boolean }, code: string | null = null): AccessOutcome {
  if (!online) return "offline";
  const reason = accessReason(status, code);
  if (reason) return reason;
  if (status !== null && status >= 200 && status < 300) return "current";
  if (status === 401) return hadSession ? "expired" : "signed_out";
  if (status === 403) return "denied";
  return "unavailable";
}

/** Refusal codes that mean "sign in again": no session, or one that expired or was ended. Every other refusal is an answer. */
const ENDED = new Set(["session_required", "session_revoked", "unauthorized", "verified_identity_required"]);
export const endedSession = (code: string) => ENDED.has(code);

/** Minute precision, UTC: "14:05 UTC". */
export function formatCheckedAt(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

const kept = (hint: string | null) => (hint ? ` The address keeps ${hint} for your return.` : "");
const projects = (count: number) => `${count} ${count === 1 ? "project" : "projects"}`;

export type AccessMessage =
  | { kind: "loading"; hint: string | null }
  | { kind: "signed_out" }
  | { kind: "expired"; hint: string | null }
  | { kind: "denied" }
  | { kind: AccessReason; hint: string | null }
  | { kind: "unavailable"; hint: string | null }
  | { kind: "offline"; hint: string | null; checkedAt: Date | null }
  | { kind: "invalid"; projectCount: number }
  | { kind: "revoked"; hint: string; projectCount: number; cause: "grant" | "identity" }
  | { kind: "active"; projectId: string; discarded: boolean }
  | { kind: "choose"; projectCount: number }
  | { kind: "noprojects" };

/** The status line of the access panel, as plain sentences. */
export function accessMessage(state: AccessMessage): string {
  switch (state.kind) {
    case "loading":
      return state.hint
        ? `Checking workspace access… The project named in the address (${state.hint}) is kept, but no project, role or next step is shown until the answer arrives.`
        : "Checking workspace access… The page is asking the access service who you are. No project is shown while the answer is pending.";
    case "signed_out":
      return "A current browser session is required. Sign in through your organization and check again. Nothing private is shown on this page until the check succeeds.";
    case "expired":
      return state.hint
        ? `Your session has ended. The check answered that you are signed out, so the project list was cleared at once. The address keeps ${state.hint} for your return. Sign in through your organization to continue.`
        : "Your session has ended. You were signed in earlier. For your protection nothing from that session is shown. Sign in through your organization to continue.";
    case "denied":
      return "This session does not have workspace access. You are signed in, but your organization has not given you a GeFi workspace membership. Ask your organization administrator to confirm your GeFi profile and workspace membership, then check access again.";
    case "mfa_required":
      return `Your organization requires multi-factor sign-in. This sign-in did not show that a second factor was used, so no project is shown.${kept(state.hint)} Turn on multi-factor sign-in with your identity provider, then sign in again. If you already use it, ask your organization administrator to check the requirement.`;
    case "session_revoked":
      return `This session is no longer open. You may have signed out elsewhere, an administrator may have ended it, your membership may have changed, or it may have expired; the service does not say which.${kept(state.hint)} Sign in again. If that is refused, ask your organization administrator.`;
    case "identity_unavailable":
      return `Your sign-in could not be checked. The identity service did not answer, so nothing was decided about your access.${kept(state.hint)} No demo user or demo data is shown in its place. Check access again in a few minutes.`;
    case "unavailable":
      return state.hint
        ? `The workspace access service is unavailable. The service did not answer, so your projects are unknown: not zero, and not refused. The address keeps ${state.hint}; no project, role or next step is shown.`
        : "The workspace access service is unavailable. The service did not answer. This is not a refusal: nothing was decided about your access and nothing was changed.";
    case "offline":
      if (state.checkedAt)
        return `You are offline. The projects shown were true at ${formatCheckedAt(state.checkedAt)} and cannot be rechecked now, so the next-step links are disabled rather than shown as current.`;
      return state.hint
        ? `You are offline. Access cannot be checked without a connection. The page keeps your project link (${state.hint}) and shows no cached private record.`
        : "You are offline. Access cannot be checked without a connection, and no cached private record is shown.";
    case "invalid": {
      const base = "The project link is invalid or ambiguous. The address names no valid project or names more than one. A link is a hint, never a grant, so nothing was opened.";
      return state.projectCount
        ? `${base} Choose an authorized project below. If you still need the previous project, ask its owner to confirm your access.`
        : `${base} This session has no authorized projects. Ask the project owner to grant you access, then check access again.`;
    }
    case "revoked": {
      const cause = state.cause === "grant"
        ? `${state.hint} was in your address, but the latest check did not return it.`
        : `${state.hint} was chosen by a different user or organization than the one now signed in.`;
      const base = `Your previous project is no longer available in this session. ${cause} The next-step links were removed and nothing from ${state.hint} is shown.`;
      return state.projectCount
        ? `${base} Choose an authorized project below. If you still need the previous project, ask its owner to confirm your access.`
        : `${base} This session has no authorized projects. Ask the project owner to grant you access, then check access again.`;
    }
    case "active":
      return `Active project ${state.projectId}. This link preserves your choice; every page checks your access again.${state.discarded ? " Unsaved Atlas Runway Plan assumptions were discarded only because you chose to discard them." : ""}`;
    case "choose":
      return `Choose an authorized project. Your session is current: the access service answered with your organization and ${projects(state.projectCount)}. The address names none, so no project is assumed for you.`;
    case "noprojects":
      return "This session has no authorized projects. You are a member of the organization, but no project has been granted to you. Ask the project owner to grant you access, then check access again. There is no project to choose yet.";
  }
}

/** What a service page tells the shared header. No request is made for it. */
export type ServiceSessionView =
  | { outcome: "checking" }
  | { outcome: "current"; userId: string; projectId: string | null }
  | { outcome: Exclude<AccessOutcome, "current"> };

export type ServiceHeader = {
  identity: string;
  project: string;
  projectHref: string;
  action: { label: string; href: string } | null;
  /** One polite announcement for a session change; empty while checking. */
  announce: string;
};

const NO_PROJECT = "No project selected";
const ACCESS = "/workspace/access";

/** Header text for the three service pages. `path` is the current path and query, used as the return address. */
export function serviceHeader(view: ServiceSessionView, path: string): ServiceHeader {
  // These two offer the sign-in themselves. The other pages below /workspace/access need the way back.
  const onAccessPage = path === ACCESS || path.startsWith(`${ACCESS}?`) || path.startsWith(`${ACCESS}/sign-in`);
  const signIn = onAccessPage ? null : { label: "Sign in through your organization", href: signInHref(path) };
  const plain = { project: NO_PROJECT, projectHref: ACCESS };
  switch (view.outcome) {
    case "checking":
      return { ...plain, identity: "Checking session", action: null, announce: "" };
    case "current": {
      const projectHref = view.projectId ? `${ACCESS}?${new URLSearchParams({ project: view.projectId })}` : ACCESS;
      return {
        identity: `Signed in · ${view.userId}`,
        project: view.projectId ?? NO_PROJECT,
        projectHref,
        action: onAccessPage ? null : { label: "See project access", href: projectHref },
        announce: view.projectId ? `Header: signed in, project ${view.projectId}.` : "Header: signed in, no project selected.",
      };
    }
    case "signed_out":
      return { ...plain, identity: "Signed out", action: signIn, announce: "Header: signed out." };
    case "expired":
      return { ...plain, identity: "Signed out", action: signIn, announce: "Header: session ended, signed out, no project selected." };
    case "session_revoked":
      return { ...plain, identity: "Signed out", action: signIn, announce: "Header: session closed, signed out, no project selected." };
    case "mfa_required":
      return { ...plain, identity: "Multi-factor sign-in needed", action: signIn, announce: "Header: multi-factor sign-in needed." };
    case "offline":
      return { ...plain, identity: "Offline", action: onAccessPage ? null : { label: "Check project access", href: ACCESS },
        announce: "Header: offline, session not checked." };
    case "denied":
      return { ...plain, identity: "No workspace membership", action: onAccessPage ? null : { label: "See project access", href: ACCESS },
        announce: "Header: no workspace membership." };
    case "identity_unavailable":
    case "unavailable":
      return { ...plain, identity: "Session not confirmed", action: onAccessPage ? null : { label: "See project access", href: ACCESS },
        announce: "Header: session not confirmed." };
  }
}
