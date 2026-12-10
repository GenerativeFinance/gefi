/**
 * GF-P14 (#94) workspace route recovery. The error boundary picks one of these states from what the
 * browser can actually observe. A production server error reaches the browser only as a digest, so a
 * render failure is never described as a denied, missing or conflicting resource: those come from
 * the owner API readers and the not-found page (#999), not from this boundary.
 */
export type RecoveryKind = "offline" | "stale_bundle" | "render_failure";

export type RecoveryLink = { href: string; label: string };
export type RecoveryCopy = { heading: string; detail: string; retryLabel: string; links: RecoveryLink[] };

export const HOME_HREF = "/home";
export const ACCESS_HREF = "/workspace/access";

/** A chunk that no longer exists after a new deployment: only a full reload fetches the current build. */
function isStaleBundle(error: { name?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return error.name === "ChunkLoadError" || /Loading (CSS )?chunk [\w-]+ failed/i.test(error.message ?? "");
}

export function classifyFailure(error: { name?: string; message?: string } | null | undefined, online: boolean): RecoveryKind {
  if (!online) return "offline";
  return isStaleBundle(error) ? "stale_bundle" : "render_failure";
}

/** The digest Next.js attaches to a server error, shown only if it looks like one: never a raw message. */
export function errorReference(digest: unknown): string | null {
  return typeof digest === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(digest) ? digest : null;
}

export function recoveryCopy(kind: RecoveryKind): RecoveryCopy {
  const links = [{ href: HOME_HREF, label: "Return to workspace home" }, { href: ACCESS_HREF, label: "Check current project access" }];
  switch (kind) {
    case "offline":
      return {
        heading: "You are offline",
        detail: "This page could not load because the browser has no network connection. Reconnect, then retry: the page you were on stays open.",
        retryLabel: "Retry when online",
        links,
      };
    case "stale_bundle":
      return {
        heading: "A newer version of the workspace is available",
        detail: "Part of this page belongs to an earlier deployment. Reloading fetches the current version of this page.",
        retryLabel: "Reload this page",
        links,
      };
    case "render_failure":
      return {
        heading: "This page did not load",
        detail: "Something failed while preparing this page. Retrying asks for it again; workspace context held in this tab is kept.",
        retryLabel: "Retry loading this page",
        links,
      };
  }
}

/** The polite announcement after a retry, so a screen reader hears the outcome and not just a refocus. */
export function retryAnnouncement(kind: RecoveryKind, attempts: number): string {
  if (kind === "offline" && attempts > 0) return "Still offline. Retry is available once the connection returns.";
  if (attempts === 0) return "";
  return attempts === 1 ? "Retry did not load the page." : `Retry did not load the page (${attempts} attempts).`;
}
