/**
 * Contact form draft states (G01-S03) before anything is sent. The entries live in the
 * page only: nothing is stored or sent until Send request, and a reload loses them.
 */

import { CONTACT_EMAIL, contactErrors, type ContactInput } from "./contact-request.ts";

export type ContactDraftState = "empty" | "invalid" | "draft" | "offline";

export function contactDraftState(input: ContactInput, online: boolean): ContactDraftState {
  if (!online) return "offline";
  if (!input.name.trim() || !CONTACT_EMAIL.test(input.email.trim())) return "empty";
  return Object.keys(contactErrors(input)).length ? "invalid" : "draft";
}

export const CONTACT_DRAFT_COPY: Record<ContactDraftState, { heading: string; message: string }> = {
  draft: {
    heading: "Ready to send — not sent.",
    message: "All required fields are filled. The entries are held in this page only and are lost on reload.",
  },
  empty: {
    heading: "Nothing has been sent.",
    message: "The form is empty or incomplete. Nothing leaves your browser until you choose Send request.",
  },
  invalid: {
    heading: "Nothing has been sent.",
    message: "A field needs a change before you can send. Choose Send request to see which one.",
  },
  offline: {
    heading: "You are offline.",
    message: "The form cannot send without a connection. Your entries stay in the page.",
  },
};
