/**
 * Organization sign-in hand-off (G01-S05, #95 with identity under #61). No identity service is connected, so this
 * module only checks the address a person typed and the place they return to. It sends nothing and signs nobody in.
 */

export const SIGN_IN_PATH = "/workspace/access/sign-in";
export const DEFAULT_RETURN_PATH = "/workspace/access";

/** One @ with text on both sides and a dot in the domain. Only the domain would be used to find the organization. */
const WORK_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isWorkEmail(value: string): boolean {
  return WORK_EMAIL.test(value.trim());
}

/** The part after the @, lower-cased; null when the address is not a work e-mail. */
export function emailDomain(value: string): string | null {
  const text = value.trim();
  if (!isWorkEmail(text)) return null;
  return text.slice(text.lastIndexOf("@") + 1).toLowerCase();
}

/** GeFi pages a person may come back to after sign-in. Anything else returns to the access page. */
const RETURN_PREFIXES = ["/workspace", "/home", "/models", "/reviews", "/reports", "/data", "/evidence", "/scenarios"];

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

/** Link to the organization sign-in page that brings the person back to `returnPath` afterwards. */
export function signInHref(returnPath: string): string {
  return `${SIGN_IN_PATH}?${new URLSearchParams({ return: safeReturnPath(returnPath) })}`;
}
