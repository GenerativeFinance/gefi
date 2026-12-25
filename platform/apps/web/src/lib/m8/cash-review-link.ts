// #82: a reload or shared link to /reviews/cash names the project, returned model version and run. Every part is
// re-read from the owner before anything is shown; a part the owner does not list for this user gets its own
// recovery instead of a silent fallback to another selection.
import type { Recovery } from "./authorized-cash.ts";

export type ReviewLink = { project?: string; version?: string; run?: string; review?: string };

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ParsedLink = { ok: true; link: ReviewLink } | { ok: false; recovery: Recovery };

/** Reads the link. A part that names nothing valid is refused before any request is made. */
export function parseReviewLink(search: string): ParsedLink {
  const params = new URLSearchParams(search);
  const project = params.get("project") ?? undefined;
  const version = params.get("version") ?? undefined;
  const run = params.get("run") ?? undefined;
  const review = params.get("review") ?? undefined;
  const malformed = (what: string, value: string): ParsedLink => ({
    ok: false,
    recovery: { kind: "invalid", title: `The link's ${what} is not a valid identifier`,
      detail: `“${value.slice(0, 80)}” cannot name a ${what}, so nothing was requested.`, action: "Choose a project" },
  });
  if (project !== undefined && !ID.test(project)) return malformed("project", project);
  if (version !== undefined && !ID.test(version)) return malformed("model version", version);
  if (run !== undefined && !UUID.test(run)) return malformed("run", run);
  if (review !== undefined && !UUID.test(review)) return malformed("review", review);
  if ((version || run || review) && !project) {
    return { ok: false, recovery: { kind: "invalid", title: "The link names a version or run without its project",
      detail: "A version or run is only looked up inside the project it belongs to.", action: "Choose a project" } };
  }
  if (review && !run) {
    return { ok: false, recovery: { kind: "invalid", title: "The link names a review without its run",
      detail: "A review is only looked up inside the run it belongs to.", action: "Choose a project" } };
  }
  return { ok: true, link: { project, version, run, ...(review && { review }) } };
}

/** Keep the requested run addressable while its verified result is loading or unavailable. */
export function reviewLinkFor(link: ReviewLink, requestedRun?: string): string {
  const params = new URLSearchParams();
  if (link.project) {
    params.set("project", link.project);
    if (link.version) params.set("version", link.version);
    const run = requestedRun || link.run;
    if (run) params.set("run", run);
    if (run && link.review) params.set("review", link.review);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const notListedRecovery = (what: "project" | "version" | "run" | "review", id: string, projectId?: string): Recovery => {
  const scope = projectId ? ` in project ${projectId}` : "";
  const title = what === "project" ? `Project ${id} is not available to you`
    : what === "version" ? `Model version ${id} is not in this project's registry`
    : what === "review" ? `Review ${id} is not recorded for this run`
    : `Run ${id} is not in this project's history`;
  if (what === "review") return { kind: "choose_review", title,
    detail: "The owner did not list it for this run. It may not exist or may belong to another run. No other review was opened in its place.",
    action: "Choose a listed review" };
  const detail = what === "project"
    ? "It is not among the projects your current access lists. It may not exist, or your access may not cover it. Nothing from it is shown."
    : `The owner did not list it${scope} for you. It may not exist, may belong to another project, or your access may not cover it. Nothing from it is shown.`;
  return { kind: "not_found", title, detail, action: what === "project" ? "Choose a project" : what === "version" ? "Choose a returned model version" : "Choose a run" };
};

/** The answer to a review request was lost or unusable, so the page cannot say whether a review was recorded. */
export const unconfirmedReviewRequest = (error: string): Recovery => ({
  kind: "unconfirmed_request", title: "The review request was not confirmed",
  detail: `The owner did not confirm it (${error}). A review may or may not have been recorded. Your text is kept. Send the same request again; it cannot record a second review.`,
  action: "Return to the request",
});
