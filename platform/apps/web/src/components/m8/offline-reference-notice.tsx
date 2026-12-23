"use client";

import { useBrowserOffline } from "@/components/site/use-browser-offline";

/** G01-S16 offline: the reference is static and stays readable; only the linked pages need a connection. */
export function OfflineReferenceNotice() {
  const offline = useBrowserOffline();
  // The status region is always present, so the change to offline is announced politely.
  return <div role="status" aria-live="polite" data-offline-reference={offline ? "offline" : "online"}>
    {offline && <div className="st warn"><p className="sm b">You are offline</p><p className="sm">This reference page is static and stays readable. The linked pages need a connection for their checks.</p></div>}
  </div>;
}
