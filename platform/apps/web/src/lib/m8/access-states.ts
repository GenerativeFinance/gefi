/**
 * G01-S16 reference: every way workspace access can be missing, what the person is told, what causes it and where
 * it appears. Messages that already exist in code are derived from their source, not retyped. A row's link opens
 * the page where the state appears; it shows whatever the current answer is and never forces a state.
 */
import { missingState } from "./missing-object.ts";
import { joinProblem } from "./join.ts";
import { signInHref } from "./organization-sign-in.ts";
import { accessMessage } from "./workspace-access-state.ts";
import { workspaceProjectHref } from "./workspace-project-link.ts";

/** current: distinguishable with today's answers; the others wait on a service that does not exist yet. */
export type AccessStateAvailability = "current" | "needs-organization-sign-in" | "needs-owner-api";

export type AccessStateRow = {
  state: string;
  message: string;
  causedBy: string;
  appearsOn: string;
  nextStep: string;
  availability: AccessStateAvailability;
  link: { href: string; label: string } | null;
};

/** The first sentence of a longer message, as the person reads it first. */
export function firstSentence(text: string): string {
  const match = /^(.*?[.!?])(?:\s|$)/.exec(text);
  return match ? match[1] : text;
}

const ACCESS_HREF = "/workspace/access";
const EXAMPLE_PROJECT = "PRJ-014";
const projectAccess = workspaceProjectHref("/workspace/access", EXAMPLE_PROJECT);
const open = (state: string, href: string) => ({ href, label: `Open: ${state}` });

const row = (
  state: string, message: string, causedBy: string, appearsOn: string, nextStep: string,
  availability: AccessStateAvailability, href: string | null,
): AccessStateRow => ({ state, message, causedBy, appearsOn, nextStep, availability, link: href ? open(state, href) : null });

export const ACCESS_STATES: readonly AccessStateRow[] = [
  row("Signed out", firstSentence(accessMessage({ kind: "signed_out" })),
    "The access check finds no current sign-in", "Organization entry", "Sign in through your organization",
    "current", ACCESS_HREF),
  row("Session expired", firstSentence(accessMessage({ kind: "expired", hint: null })),
    "The sign-in ended after an earlier successful check", "Any workspace page", "Sign in again; return to the same address",
    "current", ACCESS_HREF),
  row("Session closed", firstSentence(accessMessage({ kind: "session_revoked", hint: null })),
    "The access service no longer accepts this session; it does not say why", "Any workspace page", "Sign in again; ask your administrator if that is refused",
    "current", ACCESS_HREF),
  row("Multi-factor sign-in missing", firstSentence(accessMessage({ kind: "mfa_required", hint: null })),
    "The organization requires a second factor and this sign-in did not show one", "Any workspace page",
    "Turn on multi-factor sign-in with your identity provider, then sign in again", "current", ACCESS_HREF),
  row("No membership", firstSentence(accessMessage({ kind: "denied" })),
    "Signed in, but the organization has given no workspace membership", "Organization entry",
    "Ask your organization administrator; request access", "current", ACCESS_HREF),
  row("No organization", "No organization is set up for this e-mail address.",
    "Sign-in finds no organization for the e-mail address", "Sign in through your organization",
    "Request access for your organization", "needs-organization-sign-in", signInHref(projectAccess)),
  row("No projects granted", firstSentence(accessMessage({ kind: "noprojects" })),
    "The access check returns no projects for you", "Project access", "Ask the project owner for a grant",
    "current", projectAccess),
  row("Grant removed", firstSentence(accessMessage({ kind: "revoked", hint: EXAMPLE_PROJECT, projectCount: 0, cause: "grant" })),
    "Project in the address is absent from the answer", "Project access, selected run", "Choose another project; ask the owner",
    "current", projectAccess),
  row("Invitation expired", firstSentence(joinProblem("invitation_expired") ?? ""),
    "The invitation is more than 7 days old", "Invitation page, after signing in with Google", "Ask the person who invited you for a new one",
    "current", "/join"),
  row("Missing profile", "Finish your profile to continue.",
    "Not reported by the access service yet", "Organization entry, once reported", "Complete the profile your organization requires",
    "needs-owner-api", null),
  row("Wrong or unknown project", "Not found in this project.",
    "The model registry has no such item for you", "Authorized models, selected run", "Choose from the list",
    "current", workspaceProjectHref("/workspace/models", EXAMPLE_PROJECT)),
  row("Bad link", firstSentence(accessMessage({ kind: "invalid", projectCount: 0 })),
    "Address names no valid project or several", "Project access", "Choose from the list",
    "current", projectAccess),
  row("Service unavailable", firstSentence(accessMessage({ kind: "unavailable", hint: null })),
    "Any other failure or no answer", "Any workspace page", "Check again; nothing was changed",
    "current", ACCESS_HREF),
  row("Sign-in not checked", firstSentence(accessMessage({ kind: "identity_unavailable", hint: null })),
    "The identity service did not answer", "Any workspace page", "Check again in a few minutes; nothing was decided",
    "current", ACCESS_HREF),
  row("Offline", firstSentence(accessMessage({ kind: "offline", hint: null, checkedAt: null })),
    "Browser reports no connection", "Any page", "Keep reading loaded pages; retry when online",
    "current", ACCESS_HREF),
  row("Page missing", `${missingState({ kind: "unknown_page", path: "/evidence/unknown" }).heading}.`,
    "Address matches no page", "Inside the shell", "Return to Home",
    "current", "/evidence/unknown"),
];

/** Shown instead of a link for a row that waits on a service. */
export function availabilityNote(availability: AccessStateAvailability): string | null {
  switch (availability) {
    case "current": return null;
    case "needs-organization-sign-in": return "Shown once organization sign-in is available";
    case "needs-owner-api": return "Shown as “No membership” until the access service reports it";
  }
}
