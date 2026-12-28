"use client";
// The /portfolio address values the replay form sends along. The steps above change the address in the browser without
// a server render (portfolio-steps.tsx), so these are read from the address as it is at the moment the form is sent,
// not as the server or the router last saw it.
import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

export function MarketReplayCarried({ names }: { names: readonly string[] }) {
  const params = useSearchParams();
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = holder.current?.closest("form");
    if (!form) return;
    const sync = () => {
      const now = new URLSearchParams(window.location.search);
      for (const input of holder.current?.querySelectorAll<HTMLInputElement>("input[type=hidden]") ?? []) {
        const value = now.get(input.name);
        input.disabled = value === null;
        input.value = value ?? "";
      }
    };
    // Runs on the form itself, before the router's own submit handling reads the form values.
    form.addEventListener("submit", sync, true);
    return () => form.removeEventListener("submit", sync, true);
  }, []);
  return <span ref={holder} hidden>{names.map((name) => {
    const value = params.get(name);
    return <input key={name} type="hidden" name={name} defaultValue={value ?? ""} disabled={value === null} />;
  })}</span>;
}
