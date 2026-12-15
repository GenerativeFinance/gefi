/**
 * Contact form draft states (G01-S03) before anything is sent. The entries live in the
 * page only: nothing is stored or sent until Send request, and a reload loses them.
 */

/** Same rule as the contact form and its server action. */
export const CONTACT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContactDraftState = "empty" | "draft" | "offline";

export function contactDraftState({ name, email, online }: { name: string; email: string; online: boolean }): ContactDraftState {
  if (!online) return "offline";
  return name.trim() && CONTACT_EMAIL.test(email.trim()) ? "draft" : "empty";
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
  offline: {
    heading: "You are offline.",
    message: "The form cannot send without a connection. Your entries stay in the page.",
  },
};
