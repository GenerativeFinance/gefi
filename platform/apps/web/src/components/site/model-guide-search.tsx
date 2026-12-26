"use client";

import Link from "next/link";
import { useState } from "react";
import { searchGuides, type GuideHit } from "@/lib/site/guide-search";

/** Searches the guides in this browser. The question is not sent, stored or put in the address (#1533). */
export function ModelGuideSearch({ passages }: { passages: GuideHit[] }) {
  const [query, setQuery] = useState("");
  const hits = searchGuides(query, passages), asked = query.trim() !== "";
  return (
    <section aria-labelledby="guide-search" className="card" style={{ padding: 24 }}>
      <h2 id="guide-search" className="h3">Ask what you want to do</h2>
      <label htmlFor="guide-query" className="sm" style={{ display: "block", marginTop: 12 }}>For example: when does cash run out</label>
      <input id="guide-query" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)}
        style={{ width: "min(560px, 78vw)", minHeight: 44, marginTop: 6, padding: "8px 12px", border: "1px solid currentColor", borderRadius: 8, background: "transparent", color: "inherit" }} />
      <p role="status" className="sm mu" style={{ marginTop: 10 }}>
        {!asked ? "Your question stays in this browser. Do not type company figures." : hits.length === 0 ? "No guide answers that. Try an input or result name, or open a guide below."
          : `${hits.length} ${hits.length === 1 ? "answer" : "answers"}`}
      </p>
      {hits.length > 0 && <ol style={{ paddingLeft: 20, display: "grid", gap: 14, marginTop: 8 }}>
        {hits.map((hit) => <li key={`${hit.href}|${hit.title}`}>
          <Link href={hit.href}>{hit.title}</Link><br />
          <span className="sm">{hit.text}</span><br /><span className="xs mu">{hit.where}</span></li>)}
      </ol>}
    </section>
  );
}
