// Security headers for Pages Functions and static assets alike (#1524).
/** Everything comes from this site. Next.js writes inline scripts into each page, so inline scripts stay allowed: this policy stops
 * loading from, sending to and being framed by another site. It does not stop injected inline script. */
export const contentSecurityPolicy = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "connect-src 'self'",
  "object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join("; ");

export const websiteHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  // One day, for this host only. A longer time is hard to take back, so the operator raises it.
  "Strict-Transport-Security": "max-age=86400",
  // Reported and not enforced until a reviewer accepts it. scripts/content-policy-browser-check.mjs runs every page with it enforced.
  "Content-Security-Policy-Report-Only": contentSecurityPolicy,
};
