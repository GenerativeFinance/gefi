"use client";
import { useSyncExternalStore } from "react";
import { invitationIn } from "@/lib/m8/join";

const subscribe = (change: () => void) => { window.addEventListener("hashchange", change); return () => window.removeEventListener("hashchange", change); };

/** Reads the invitation from the address, which the server never sees, and sends it on in a form. */
export function JoinForm({ enabled }: { enabled: boolean }) {
  // Undefined until the browser has read the address.
  const invitation = useSyncExternalStore(subscribe, () => invitationIn(window.location.hash), () => undefined);
  if (invitation === undefined) return <p role="status">Reading your invitation…</p>;
  if (invitation === null) return <p data-state="join.no-invitation">Open the whole invitation link that you received. This address has no invitation in it.</p>;
  if (!enabled) return <p data-state="join.unavailable">Google sign-in is unavailable on this deployment, so you cannot join here yet. Your invitation has not been used.</p>;
  return <form action="/api/auth/google/start" method="post" data-state="join.ready">
    <input type="hidden" name="invitation" value={invitation} />
    <p>Use the Google account with the email address that was invited. GeFi checks the address and creates your account. It never sees your password.</p>
    <button className="btn p" type="submit" style={{ minHeight: 44 }}>Join with Google</button>
  </form>;
}
