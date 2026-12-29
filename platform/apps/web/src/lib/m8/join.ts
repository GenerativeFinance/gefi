/** Joining an organisation by invitation (#1276). The link carries the invitation after `#`, which browsers never send to a server. */
export const joinLink = (origin: string, token: string) => `${origin}/join#${token}`;
export const invitationIn = (hash: string) => /^#([A-Za-z0-9_-]{43})$/.exec(hash)?.[1] ?? null;

/** What each refusal means for the invited person, and what to do next. The codes are those `google-session.ts` passes on. */
export const JOIN_PROBLEMS: Readonly<Record<string, string>> = {
  not_found: "This invitation link is not complete or not known here. Open the whole link again, or ask for a new one.",
  invitation_identity_mismatch: "This invitation is for another email address. Open the link again and choose the Google account that it was sent to.",
  invitation_expired: "This invitation has ended. Ask the person who invited you for a new one.",
  invitation_revoked: "This invitation was withdrawn. Ask the person who invited you for a new one.",
  account_unavailable: "Your account here is turned off. Ask your organisation's administrator.",
  email_in_use: "This email address already belongs to another account here. Ask your organisation's administrator.",
  unanswered: "The service did not answer, so you may or may not have joined. Open the link again: it is safe to use it twice.",
};
export const joinProblem = (code: unknown) => typeof code === "string" && Object.hasOwn(JOIN_PROBLEMS, code) ? JOIN_PROBLEMS[code] : undefined;
