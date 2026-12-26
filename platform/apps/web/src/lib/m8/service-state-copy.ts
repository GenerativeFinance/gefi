// One wording for the two states every service-backed page can meet before it has a record to show: nobody is signed in,
// and the service behind the page gave no usable answer (none at all, or an error). A refusal, a missing record, an
// offline browser, a stale record and an answer that cannot be read are different states and keep their own words. Codes
// stay out of these sentences: a page shows serviceAnswer() in closed details.

export const SIGNED_OUT = {
  title: "Sign in to see this",
  text: "This page shows your organization's records, so you need to sign in.",
} as const;

/** `text` is true of any request. `readText` is for a read only: a request that may have recorded something must not say
 * that nothing was changed. The title also fits one part of a page whose other parts did load. */
export const NO_ANSWER = {
  title: "This could not be loaded",
  text: "The service behind this page gave no usable answer.",
  readText: "The service behind this page gave no usable answer. Nothing was changed.",
} as const;

/** The page that lists the ways to sign in and checks them. The personal sign-in page does not open these records. */
export const SIGN_IN_OPTIONS = { label: "Check project access", href: "/workspace/access" } as const;

/** What the service answered, for closed details, for example "HTTP 403 · permission_denied". */
export const serviceAnswer = (status: number | null, code = "") =>
  [status ? `HTTP ${status}` : "No answer received", code].filter(Boolean).join(" · ");
