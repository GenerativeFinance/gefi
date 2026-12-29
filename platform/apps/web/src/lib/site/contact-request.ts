/**
 * One contact request: the rules both the form and its server action use, and the call to the contact service (#2327).
 *
 * A value is checked as typed and is never cut to fit. A request keeps one ID, so that a repeat after a lost answer is
 * the same request. `unknown` is its own outcome: no answer is not proof that nothing arrived. Nothing here is logged.
 * The receiver's side is in docs/operations/contact-request-contract.md.
 */
export const CONTACT_TOPICS = ["access", "demo", "model", "privacy"] as const;
export const CONTACT_FIELDS = ["topic", "name", "email", "organisation", "message"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
export type ContactInput = Readonly<Record<ContactField, string>>;
export type ContactErrors = Partial<Record<ContactField, string>>;
/** The most characters each field takes, counted by `contactLength`. */
export const CONTACT_LIMITS = Object.freeze({ name: 200, email: 320, organisation: 200, message: 5000 });
export const CONTACT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CONTACT_TIMEOUT_MS = 10_000;

export type ContactResult =
  | { status: "accepted"; reference: string | null }
  | { status: "invalid"; errors: ContactErrors }
  /** The service answered that it did not take the request. */
  | { status: "rejected" }
  /** The service holds other content under this request ID. */
  | { status: "conflict" }
  /** The request may have arrived. `repeatIsSafe` only when the service keeps one copy per request ID. */
  | { status: "unknown"; repeatIsSafe: boolean }
  | { status: "unavailable" };

/** Unicode code points, with one per line break: an emoji of one code point counts once, not twice as in `length`. */
export const contactLength = (value: string) => [...value.replace(/\r\n?/g, "\n")].length;

const count = new Intl.NumberFormat("en-US");
/** Half of a character pair, which no text encoding can carry. */
const BROKEN = /\p{Surrogate}/u;
const ONE_LINE = /[\p{Cc}\u2028\u2029]/u;
/** Control characters other than a tab and a line break. */
const CONTROL = /[^\P{Cc}\t\n\r]/u;

/** Every problem of the values as typed. The input may be anything: a server action can be called without the form. */
export function contactErrors(input: unknown): ContactErrors {
  const values = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const errors: ContactErrors = {};
  const text = (field: ContactField) => typeof values[field] === "string" ? values[field] as string : "";
  if (!(CONTACT_TOPICS as readonly unknown[]).includes(values.topic)) errors.topic = "Choose what you need.";
  if (!text("name").trim()) errors.name = "Enter your name.";
  if (!CONTACT_EMAIL.test(text("email").trim())) errors.email = "Enter an email like name@company.com.";
  for (const field of ["name", "email", "organisation", "message"] as const) {
    if (values[field] !== undefined && typeof values[field] !== "string") { errors[field] ??= "Enter text."; continue; }
    const value = text(field), length = contactLength(value), limit = CONTACT_LIMITS[field];
    if (length > limit) errors[field] = `Use at most ${count.format(limit)} characters. This has ${count.format(length)}.`;
    else if (BROKEN.test(value) || (field === "message" ? CONTROL : ONE_LINE).test(value.trim())) {
      errors[field] ??= field === "message" ? "Remove the characters that cannot be shown." : "Use one line of plain text.";
    }
  }
  return errors;
}

/** The content that is sent, fixed at this moment. Only the spaces around a value are dropped. */
export function contactSnapshot(input: ContactInput): ContactInput {
  const clean = (value: string) => value.replace(/\r\n?/g, "\n").trim();
  return Object.freeze({ topic: input.topic, name: clean(input.name), email: clean(input.email),
    organisation: clean(input.organisation ?? ""), message: clean(input.message ?? "") });
}

export const CONTACT_REQUEST_ID = /^cr_[0-9a-f]{32}$/;
const newRequestId = () => `cr_${[...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;

/** Request IDs of one open page, in memory only: the same content keeps its ID, other content gets another. */
export function contactRequestIds(create: () => string = newRequestId) {
  const ids = new Map<string, string>();
  const key = (content: ContactInput) => JSON.stringify(CONTACT_FIELDS.map(field => content[field]));
  return {
    idFor(content: ContactInput) {
      const id = ids.get(key(content)) ?? create();
      ids.set(key(content), id);
      return id;
    },
    known: (content: ContactInput) => ids.has(key(content)),
    /** After a conflict: this ID belongs to something else at the receiver. */
    forget: (content: ContactInput) => { ids.delete(key(content)); },
  };
}

/** Sends one request once. It never repeats by itself. */
export async function deliverContactRequest(requestId: string, input: ContactInput,
  service: Readonly<{ endpoint: string; deduplicates: boolean; send?: typeof fetch; timeoutMs?: number }>): Promise<ContactResult> {
  const errors = contactErrors(input);
  if (Object.keys(errors).length) return { status: "invalid", errors };
  if (typeof requestId !== "string" || !CONTACT_REQUEST_ID.test(requestId)) return { status: "rejected" };
  const unknown: ContactResult = { status: "unknown", repeatIsSafe: service.deduplicates };
  let answer: Response;
  try {
    answer = await (service.send ?? fetch)(service.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": requestId },
      body: JSON.stringify({ requestId, ...contactSnapshot(input), source: "gefi-web/contact" }),
      signal: AbortSignal.timeout(service.timeoutMs ?? CONTACT_TIMEOUT_MS),
      cache: "no-store",
      // A followed redirect could end on a page that answers 200 to anything.
      redirect: "manual",
    });
  } catch {
    return unknown;
  }
  const body = await answer.json().catch(() => null) as { reference?: unknown; error?: unknown } | null;
  if (answer.ok) {
    const reference = typeof body?.reference === "string" && /^[\w.:-]{1,64}$/.test(body.reference) ? body.reference : null;
    return { status: "accepted", reference };
  }
  if ((answer.status === 409 || answer.status === 422) && body?.error === "request_id_reused") return { status: "conflict" };
  // 408 and 409 say that the service saw the request and is not finished; 3xx and 5xx say nothing certain.
  return answer.status >= 400 && answer.status < 500 && answer.status !== 408 && answer.status !== 409 ? { status: "rejected" } : unknown;
}
