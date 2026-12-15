import { z } from "zod";

// Internal admission/evidence domain; gefi.contracts.v1 remains the service wire.
export const DOMAIN_VERSION = "gefi.domain.v1" as const;
export const Id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
export const Digest = z.string().regex(/^[a-f0-9]{64}$/);
export const Revision = z.string().regex(/^[a-f0-9]{40}$/);
export const Timestamp = z.iso.datetime();
export const Status = z.enum(["not_run", "blocked", "failed", "passed", "inconclusive"]);
export const Scope = z.object({ tenantId: Id, projectId: Id }).strict();
/** Where a manifest v2 input came from (#1263): a licensed dataset snapshot, a value the platform generated, a figure the
 * caller supplied, or a synthetic fixture. Exactly one per input. */
export const InputOrigin = z.enum(["source_snapshot", "generated", "caller_supplied", "synthetic"]);
export type InputOrigin = z.infer<typeof InputOrigin>;
export type Scope = z.infer<typeof Scope>;
export type Admission = { subjectId: string; tenantId: string; projectIds: readonly string[]; permissions: readonly string[] };

/** Admission must be constructed by Session 01's verified auth boundary. */
/** Reference repositories key records by tenant, as the durable tables key them by organization: an identifier used
 * in one tenant never collides with, reveals or reserves the same identifier in another. */
export const tenantKey = (tenantId: string, ...parts: string[]): string => [tenantId, ...parts].join("\u0000");

export function authorize(admission: Admission, scope: Scope, permission: string): void {
  Scope.parse(scope);
  if (!admission.subjectId || admission.tenantId !== scope.tenantId || !admission.projectIds.includes(scope.projectId)
    || !admission.permissions.includes(permission)) throw new Error("not_found");
}

/** Domain canonical JSON v1: sorted UTF-16 keys, JSON primitive encodings, no
 * nonfinite/unsafe numbers, undefined, prototypes or implicit coercion.
 * Machine decimals/wide integers must be explicit strings. Not a wire format
 * for FZKNUM statements; use the existing service-contract vectors for those.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)) || Object.is(value, -0)) throw new Error("noncanonical_number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length || Array.from({ length: value.length }, (_, i) => i).some((i) => !Object.hasOwn(value, i))) throw new Error("sparse_array");
    return "[" + value.map(canonical).join(",") + "]";
  }
  if (typeof value === "object" && value && Object.getPrototypeOf(value) === Object.prototype) {
    if (Object.getOwnPropertySymbols(value).length || Object.values(Object.getOwnPropertyDescriptors(value)).some((d) => d.get || d.set)) throw new Error("noncanonical_property");
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  }
  throw new Error("noncanonical_value");
}
export async function digest(domain: string, value: unknown): Promise<string> {
  return bytesDigest(new TextEncoder().encode(`gefi/domain/v1/${domain}\0` + canonical(value)));
}
export async function bytesDigest(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(bytes)))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function immutable<T>(value: T): Readonly<T> {
  const copy = structuredClone(value);
  const freeze = (v: unknown): void => { if (v && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); } };
  freeze(copy); return copy;
}
