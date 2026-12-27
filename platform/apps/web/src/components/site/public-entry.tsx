"use client";

import Link from "next/link";
import { ENTRY_CARDS, ENTRY_STATE_COPY } from "@/lib/site/public-entry";
import { SiteIcon } from "./icon";
import { useEntryState } from "./use-entry-state";

/**
 * The ways in on the public home (G01-S01): one card each, saying what it needs and what it
 * keeps, with one action. A notice above the cards states what this browser's session
 * status supports; it never shows private data and never moves focus. Returned and offline
 * are announced once through the polite status.
 */
export function PublicEntry() {
  const state = useEntryState();
  const copy = state === "unchecked" ? null : ENTRY_STATE_COPY[state];
  const tone = state === "offline" || state === "expired" ? " wa" : state === "returned" ? " inf" : "";
  return (
    <section className="sec" aria-labelledby="ways-in" data-entry-state={state}>
      <div className="wrap">
        <h2 id="ways-in" className="h2">Ways in</h2>
        <p className="lead" style={{ marginTop: "8px", maxWidth: "720px" }}>
          Try a model in your browser, look around the demo workspace, keep your own work, or use GeFi with your organization. Each way in says what it needs and what it keeps.
        </p>
        <p className="sr-only" role="status" aria-live="polite" data-testid="entry-status">{copy?.announce ?? ""}</p>
        {copy && (
          <div className={`prov${tone}`} style={{ marginTop: "20px" }} data-testid="entry-notice">
            <SiteIcon name={state === "offline" ? "warn" : state === "returned" ? "check" : state === "expired" ? "lock" : "info"} />
            <span>
              <b>{copy.heading}.</b> {copy.message}{" "}
              <Link href={copy.action.href}>{copy.action.label}</Link>
            </span>
          </div>
        )}
        <ul className="entry-cards" style={{ listStyle: "none", padding: 0, marginTop: "24px" }}>
          {ENTRY_CARDS.map((card) => (
            <li key={card.id} className="card" data-entry-card={card.id} style={{ display: "flex", flexDirection: "column" }}>
              <p className="eyebrow">{card.label}</p>
              <h3 className="h3" style={{ marginTop: "8px", fontSize: "19px" }}>{card.heading}</h3>
              <dl className="sm entry-facts" style={{ marginTop: "12px" }}>
                <dt className="b">Needs</dt><dd className="mu">{card.needs}</dd>
                <dt className="b">Keeps</dt><dd className="mu">{card.keeps}</dd>
              </dl>
              <p style={{ marginTop: "auto", paddingTop: "14px" }}>
                <Link className="sm b" href={card.action.href} style={{ display: "inline-flex", alignItems: "center", gap: "6px", minHeight: "44px" }}>
                  {card.action.label} <SiteIcon name="arrow" size={14} />
                </Link>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
