import { randomBytes, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import rateLimit from "express-rate-limit";

declare module "express-session" {
  interface SessionData {
    csrfToken?: string;
  }
}

// Share each budget across routes so switching endpoints cannot reset it.
// These per-process stores are for the archived, single-instance prototype.
// Apply a ceiling before session storage and token comparisons, even on
// requests that fail CSRF checks before reaching an endpoint limiter.
export const sessionLimit = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: false, legacyHeaders: false });
export const apiLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
export const authLimit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
export const reportLimit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
export const pageLimit = rateLimit({ windowMs: 60_000, limit: 240, standardHeaders: true, legacyHeaders: false });

export const issueCsrfToken: RequestHandler = (req, res) => {
  req.session.csrfToken ??= randomBytes(32).toString("hex");
  res.set("Cache-Control", "no-store").json({ csrfToken: req.session.csrfToken });
};

function verifyCsrfToken(expected: string | undefined, supplied: string | undefined): boolean {
  // Validate both inputs before comparing. A malformed saved value must not
  // cause timingSafeEqual to throw on different buffer lengths.
  const valid = (value: unknown): value is string =>
    typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  return valid(expected) && valid(supplied) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
}

export const checkCsrf: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const site = req.get("Sec-Fetch-Site");
  if (site === "same-origin") return next();
  // Browser requests without Fetch Metadata must match the configured origin.
  // Never derive a trusted origin from Host or X-Forwarded-Host.
  const origin = req.get("Origin");
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
  if (!site && domain && origin === `https://${domain}`) return next();
  if (!origin && !site) {
    // Machine-to-machine requests without ambient credentials cannot use a
    // victim's session. Cookie clients can fetch a synchronizer token first.
    if (!req.get("Cookie")) return next();
    if (verifyCsrfToken(req.session.csrfToken, req.get("X-CSRF-Token"))) return next();
  }
  res.status(403).json({ message: "Cross-site request rejected" });
};

export function validReportId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

export function validRepository(owner: unknown, repo: unknown): boolean {
  return typeof owner === "string" && /^[A-Za-z0-9-]{1,39}$/.test(owner) &&
    typeof repo === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(repo) && repo !== "." && repo !== "..";
}
