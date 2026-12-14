/**
 * Placeholder shared schema definitions.
 *
 * Phase 1+ will replace these with real Zod / TypeBox schemas covering
 * the playground's API surface (subscribe, model registry, run requests).
 */

export interface SubscribeRequest {
  email: string;
  source?: string;
}

export interface SubscribeResponse {
  ok: boolean;
  message: string;
}

export function isValidEmail(email: unknown): email is string {
  if (typeof email !== "string" || email.length > 254 || /\s/.test(email)) return false;
  const at = email.indexOf("@");
  const dot = email.lastIndexOf(".");
  return at > 0 && at === email.lastIndexOf("@") && dot > at + 1 && dot < email.length - 1;
}
