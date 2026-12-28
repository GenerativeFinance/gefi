"use server";

import { contactErrors, deliverContactRequest, type ContactInput, type ContactResult } from "@/lib/site/contact-request";

/**
 * Contact / access request delivery.
 *
 * Delivery only counts when the configured service answers 2xx. If CONTACT_WEBHOOK_URL is not set, the form reports
 * "unavailable" instead of pretending to send. Inputs are checked again here; nothing is stored or logged by GeFi web.
 * CONTACT_WEBHOOK_DEDUPLICATES=true states that the service keeps one copy per request ID. Set it only when that is tested.
 */
export async function sendContactRequest(requestId: string, input: ContactInput): Promise<ContactResult> {
  const errors = contactErrors(input);
  if (Object.keys(errors).length) return { status: "invalid", errors };

  const endpoint = process.env.CONTACT_WEBHOOK_URL;
  if (!endpoint) return { status: "unavailable" };

  return deliverContactRequest(requestId, input, { endpoint, deduplicates: process.env.CONTACT_WEBHOOK_DEDUPLICATES === "true" });
}
