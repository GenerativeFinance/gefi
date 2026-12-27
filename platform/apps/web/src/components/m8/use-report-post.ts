"use client";

import { useCallback, useRef } from "react";
import type { z } from "zod";
import { cashCall } from "@/lib/m8/authorized-cash";

/** Send one change. The same entries reuse the same key until the owner answers, so a lost answer cannot record it twice. */
export function usePost() {
  const sent = useRef(new Map<string, string>());
  return useCallback(async <T,>(path: string, parse: z.ZodType<T>, body: unknown = {}) => {
    const request = `${path} ${JSON.stringify(body)}`, key = sent.current.get(request) ?? crypto.randomUUID();
    sent.current.set(request, key);
    const result = await cashCall(path, parse, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body) });
    if (result.ok || (result.status >= 400 && result.status < 500)) sent.current.delete(request);
    return result;
  }, []);
}
