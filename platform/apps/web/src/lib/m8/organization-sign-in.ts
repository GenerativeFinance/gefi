/**
 * Where a member returns after signing in (#95, #1276). The workspace links to SIGN_IN_PATH, which forwards to /sign-in with
 * the return address. This module only checks that address. It sends nothing and signs nobody in.
 */

export const SIGN_IN_PATH = "/workspace/access/sign-in";
export const DEFAULT_RETURN_PATH = "/workspace/access";

/** GeFi pages a person may come back to after sign-in. Anything else returns to the access page. */
const RETURN_PREFIXES = ["/workspace", "/home", "/models", "/reviews", "/reports", "/data", "/evidence", "/scenarios", "/venture-round-pack",
  "/funding/applications", "/governance/controls", "/admin/access", "/admin/activity"];

/**
 * The return address is a same-origin GeFi path, never a full URL: one value, starting with a single "/", with no
 * backslash, scheme or control character. Anything else falls back to /workspace/access.
 */
export function safeReturnPath(raw: string | string[] | null | undefined): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return DEFAULT_RETURN_PATH;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return DEFAULT_RETURN_PATH;
  // Control characters, spaces and fragments are refused rather than cleaned up.
  if (/[\u0000- \u007f#]/.test(raw)) return DEFAULT_RETURN_PATH;
  let url: URL;
  try {
    url = new URL(raw, "https://return.invalid");
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (url.origin !== "https://return.invalid") return DEFAULT_RETURN_PATH;
  const path = url.pathname;
  if (path.startsWith(SIGN_IN_PATH)) return DEFAULT_RETURN_PATH;
  if (!RETURN_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return DEFAULT_RETURN_PATH;
  return `${path}${url.search}`;
}

/**
 * `value` when it is already a safe return address, character for character; otherwise undefined. Nothing is repaired.
 * DEFAULT_RETURN_PATH needs no address, and My workspace has its own list (`allowedReturn` in google-session.ts).
 */
export function memberReturn(value: unknown): string | undefined {
  if (typeof value !== "string" || value === DEFAULT_RETURN_PATH || /^\/workspace\/personal(?![\w-])/.test(value)) return undefined;
  return safeReturnPath(value) === value ? value : undefined;
}

/** Link to the organization sign-in page that brings the person back to `returnPath` afterwards. */
export function signInHref(returnPath: string): string {
  return `${SIGN_IN_PATH}?${new URLSearchParams({ return: safeReturnPath(returnPath) })}`;
}
