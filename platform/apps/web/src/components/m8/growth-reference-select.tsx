"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The scenario list. It follows the address, except while it holds a choice made after the last submit (#2152). */
export function GrowthReferenceSelect({ selected, children }: { selected: string; children: ReactNode }) {
  const list = useRef<HTMLSelectElement>(null), chosen = useRef(false);
  useEffect(() => {
    const form = list.current?.form, submitted = () => { chosen.current = false; };
    form?.addEventListener("submit", submitted);
    return () => form?.removeEventListener("submit", submitted);
  }, []);
  useEffect(() => { if (list.current && !chosen.current) list.current.value = selected; }, [selected]);
  return <select ref={list} id="growth-reference-case" name="case" className="btn" defaultValue={selected} onChange={() => { chosen.current = true; }}>{children}</select>;
}
