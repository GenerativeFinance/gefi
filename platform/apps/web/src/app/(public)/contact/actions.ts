"use server";

/**
 * Contact / access request delivery.
 *
 * Delivery only counts when the configured endpoint answers 2xx. If
 * CONTACT_WEBHOOK_URL is not set, the form reports "unavailable" instead of
 * pretending to send. Inputs are re-validated here; nothing is stored by GeFi web.
 */
export type ContactInput = { topic: string; name: string; email: string; organisation: string; message: string };
export type ContactResult =
  | { status: "delivered"; reference: string | null }
  | { status: "invalid"; errors: Partial<Record<"name" | "email" | "topic", string>> }
  | { status: "failed" }
  | { status: "unavailable" };

const TOPICS = new Set(["access", "demo", "model", "privacy"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendContactRequest(input: ContactInput): Promise<ContactResult> {
  const errors: Partial<Record<"name" | "email" | "topic", string>> = {};
  if (!input.name.trim() || input.name.length > 200) errors.name = "Enter your name.";
  if (!EMAIL.test(input.email.trim()) || input.email.length > 320) errors.email = "Enter an email like name@company.com.";
  if (!TOPICS.has(input.topic)) errors.topic = "Choose what you need.";
  if (Object.keys(errors).length) return { status: "invalid", errors };

  const endpoint = process.env.CONTACT_WEBHOOK_URL;
  if (!endpoint) return { status: "unavailable" };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: input.topic,
        name: input.name.trim(),
        email: input.email.trim(),
        organisation: input.organisation.trim().slice(0, 200),
        message: input.message.trim().slice(0, 5000),
        source: "gefi-web/contact",
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return { status: "failed" };
    const body = await res.json().catch(() => null) as { reference?: unknown } | null;
    const reference = typeof body?.reference === "string" ? body.reference.slice(0, 64) : null;
    return { status: "delivered", reference };
  } catch {
    return { status: "failed" };
  }
}
