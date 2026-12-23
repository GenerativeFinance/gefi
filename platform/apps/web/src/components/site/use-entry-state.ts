"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ACCESS_CHECK_URL, SESSION_SEEN_KEY, entryState, type EntryState } from "@/lib/site/public-entry";
import { useBrowserOffline } from "./use-browser-offline";

type Check = { status: number | null; hadSession: boolean };

// One access check per navigation: the header and the home page mounting together share the
// request in flight, and the result is never reused afterwards, so a later client-side visit
// asks again instead of repeating an earlier answer. Only the HTTP status is read; the
// response body (identity, projects) is discarded unread.
let pending: Promise<Check> | null = null;

function readMarker() {
  try { return window.localStorage.getItem(SESSION_SEEN_KEY) === "1"; } catch { return false; }
}

function writeMarker(seen: boolean) {
  try {
    if (seen) window.localStorage.setItem(SESSION_SEEN_KEY, "1");
    else window.localStorage.removeItem(SESSION_SEEN_KEY);
  } catch { /* storage unavailable: the expired state is simply not inferred */ }
}

function checkAccess(): Promise<Check> {
  if (pending) return pending;
  const request = (async () => {
    const hadSession = readMarker();
    try {
      const response = await fetch(ACCESS_CHECK_URL, { cache: "no-store", credentials: "same-origin" });
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 200) writeMarker(true);
      // A 401 after an earlier 200 is shown once as "signed out"; the marker is cleared with it.
      if (response.status === 401 && hadSession) writeMarker(false);
      return { status: response.status, hadSession };
    } catch {
      return { status: null, hadSession }; // a network failure supports no claim
    }
  })();
  pending = request;
  // Settled answers are not cached: the next mount or navigation checks again.
  void request.finally(() => { if (pending === request) pending = null; });
  return request;
}

export function useEntryState(): EntryState {
  const offline = useBrowserOffline();
  const pathname = usePathname();
  const [check, setCheck] = useState<Check | null>(null);
  useEffect(() => {
    // Runs on load, on each navigation, and again each time the browser comes back online.
    if (offline) return;
    let live = true;
    checkAccess().then((result) => { if (live) setCheck(result); });
    return () => { live = false; };
  }, [offline, pathname]);
  return entryState({ online: !offline, accessStatus: check?.status ?? null, hadSession: check?.hadSession ?? false });
}
