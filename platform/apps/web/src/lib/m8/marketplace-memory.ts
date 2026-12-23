"use client";

import { useSyncExternalStore } from "react";
import type { Preferences, RequestForm } from "./marketplace-board";

/**
 * Browser-tab memory for G07: suggestion preferences and kept entitlement requests. A module
 * variable only, so it survives in-app navigation and is cleared by a full refresh. Nothing is
 * written to localStorage or sessionStorage and nothing is sent anywhere.
 */
export type KeptRequest = Readonly<{ signature: string; modelId: string; version: string; form: RequestForm; keptAt: string }>;

type Memory = Readonly<{ preferences: Preferences | null; cleared: boolean; requests: readonly KeptRequest[] }>;

let memory: Memory = { preferences: null, cleared: false, requests: [] };
const listeners = new Set<() => void>();
const SERVER: Memory = { preferences: null, cleared: false, requests: [] };

function set(next: Memory) {
  memory = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useMarketplaceMemory(): Memory {
  return useSyncExternalStore(subscribe, () => memory, () => SERVER);
}

export function keepPreferences(preferences: Preferences) {
  set({ ...memory, preferences, cleared: false });
}

export function clearPreferences() {
  set({ ...memory, preferences: null, cleared: true });
}

/** Keeps one request per model version and project; a second keep returns the first. */
export function keepRequest(request: Omit<KeptRequest, "keptAt">): { kept: KeptRequest; duplicate: boolean } {
  const existing = memory.requests.find((r) => r.signature === request.signature);
  if (existing) return { kept: existing, duplicate: true };
  const kept = { ...request, keptAt: new Date().toISOString() };
  set({ ...memory, requests: [...memory.requests, kept] });
  return { kept, duplicate: false };
}
