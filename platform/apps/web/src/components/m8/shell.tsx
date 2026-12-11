"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NAV, breadcrumbHref, searchDestinations } from "@/lib/m8/navigation";
import { Icon } from "./icon";
import { FinancialNavLink } from "./financial-nav-link";

/**
 * Shared GeFi workspace shell (DESIGN-01).
 * - Organization / project context, global search, notifications.
 * - Demo perspective is descriptive, never authentication or authorization.
 * - Four independent status axes (data provenance, computation, verification, environment).
 */

export type Axis = { icon: string; label: string; value: string };

export const DEFAULT_AXES: Axis[] = [
  { icon: "db", label: "Data", value: "Demo fixture" },
  { icon: "cpu", label: "Compute", value: "Simulated" },
  { icon: "shield", label: "Verification", value: "Not integrated" },
  { icon: "flag", label: "Environment", value: "Paper" },
];

// Back and Forward restore the earlier scroll position, so fragment landing (in Shell) skips history navigations.
let lastHistoryNavigation = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { lastHistoryNavigation = Date.now(); });

export type MobileAction = { label: string; primary: boolean; href: string | null };

export function Shell({
  active,
  crumbs,
  role = "Model builder",
  project,
  axes = DEFAULT_AXES,
  serviceScope = false,
  mobileActions,
  children,
}: {
  active: string;
  crumbs: string[];
  role?: string;
  project?: "Atlas Runway Plan" | "SME Credit Pilot" | "Synthetic Ledger Study" | "All demo projects";
  axes?: Axis[];
  /** Service pages resolve identity, persistence and assurance from their owner API. */
  serviceScope?: boolean;
  mobileActions?: MobileAction[];
  children: ReactNode;
}) {
  const contextProject=project??(crumbs.includes("Atlas Runway Plan")?"Atlas Runway Plan":crumbs.includes("SME Credit Pilot")?"SME Credit Pilot":"All demo projects");
  const projectId=contextProject==="Atlas Runway Plan"?"PRJ-014":contextProject==="SME Credit Pilot"?"PRJ-011":contextProject==="Synthetic Ledger Study"?"PRJ-016":"";
  const [navigationOpen, setNavigationOpen] = useState(false);
  // A link from another page to a #fragment here: Next.js scrolls before a page behind loading.tsx has rendered its
  // target, so the page opened at the top with focus on <body>. Once this page's shell mounts, bring a target that is
  // not already in view to the top and give it focus. A target already shown (a direct load) is left alone.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id || Date.now() - lastHistoryNavigation < 2000) return;
    let frame = 0, tries = 0;
    const land = () => {
      const target = document.getElementById(id);
      if (!target) { if (++tries < 120) frame = requestAnimationFrame(land); return; }
      const box = target.getBoundingClientRect();
      if (box.top >= 0 && box.top < window.innerHeight) return;
      target.scrollIntoView({ block: "start" });
      if (!target.matches("a[href], button, input, select, textarea, summary, [tabindex]")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(land);
    return () => cancelAnimationFrame(frame);
  }, []);
  const [query, setQuery] = useState("");
  const menuButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const results = searchDestinations(query);
  const renderNavigationItems = (items: (typeof NAV)[number]["items"]) => items.map((it) => (
    <FinancialNavLink
      key={it.key}
      className={`nv${it.key === active ? " on" : ""}`}
      href={it.href}
      aria-current={it.key === active ? "page" : undefined}
    >
      <Icon name={it.icon} />
      {it.label}
    </FinancialNavLink>
  ));
  return (
    <div className="app">
      <a className="skip-link" href="#workspace-main">Skip to workspace content</a>
      <header className="top">
        <Link className="logo" href="/home" aria-label="Demo workspace home">
          <i><Icon name="net" size={16} /></i>GeFi
        </Link>
        <Link className="ctx" href={projectId?`/models?project=${projectId}`:"/models"} aria-label={`Browse demo project context: Northwind Analytics, ${contextProject}`}>
          <Icon name="folder" size={13} />
          <span>Northwind Analytics (demo) / {contextProject}</span>
        </Link>
        <div className="workspace-search" onKeyDown={event => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            setQuery("");
            search.current?.focus();
          }
        }} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setQuery("");
        }}>
          <div className="srch">
            <Icon name="search" size={13} />
            <input ref={search} id={`${id}-search`} type="search" placeholder="Find a workspace page" aria-label="Find a workspace page" aria-describedby={`${id}-search-help`} value={query} onChange={event => setQuery(event.target.value)} />
            {query && <button type="button" className="ib" aria-label="Clear page search" onClick={() => { setQuery(""); search.current?.focus(); }}><Icon name="x" size={12} /></button>}
          </div>
          {query && <section className="search-results" aria-label="Page search results">
            <p id={`${id}-search-help`} className="xs mu">Local page search · demo workspace</p>
            <p className="sm" role="status">{results.length ? `${results.length} pages found` : "No matching pages. Try models, data or reviews."}</p>
            <ul>{results.map(item => <li key={item.key}><FinancialNavLink href={item.href} onClick={() => setQuery("")}>{item.label}</FinancialNavLink></li>)}</ul>
          </section>}
          {!query && <span id={`${id}-search-help`} className="sr-only">Search navigation pages, not private model or run records.</span>}
        </div>
        <span className="sp" />
        <span
          className="rolesel hide-sm"
          title="Demo page perspective; it does not sign you in or grant access"
        >
          <Icon name="eye" size={12} />
          Demo perspective: <b style={{ color: "#F1F3FC", fontWeight: 500 }}>{role}</b>
        </span>
        <Link className="ib" href="/home#h-attn" aria-label="Open demo attention items"><Icon name="bell" size={15} /></Link>
        <span className="av" role="img" aria-label="Demo persona: Ana Ribeiro">AR</span>
      </header>
      <div className="scope-wide">
      <div className="axes" role="group" aria-label="Session scope">
        {axes.map((a) => (
          <span className="ax" key={a.label}>
            <Icon name={a.icon} size={12} />
            <b>{a.label}</b>
            {a.value}
          </span>
        ))}
        <span className="mu2 xs hide-sm" style={{ marginLeft: 4 }}>
            {serviceScope ? "Service actions · current API authorization required" : "Session-only demo · changes are not saved"}
        </span>
      </div>
      <p className="prototype-boundary xs mu">{serviceScope ? "Authorized service page · project, model, run and review identities below come from the owner API. The demo perspective and navigation context above grant no access." : <>Demo workspace · page navigation and search work locally. <span id="prototype-unavailable-note">Dimmed module controls are prototype-only and not connected.</span></>} <Link href="/integration-review">Integration status</Link> · <Link href="/">Leave the demo for the public site</Link></p>
      </div>
      <div className="scope-mobile">
        <details>
          <summary>{axes.find(axis => axis.label === "Data")?.value ?? "Scope"} · {axes.find(axis => axis.label === "Environment")?.value ?? "Environment unspecified"} · scope details</summary>
          <div className="axes" role="group" aria-label="Session scope">
            {axes.map((a) => (
              <span className="ax" key={a.label}>
                <Icon name={a.icon} size={12} />
                <b>{a.label}</b>
                {a.value}
              </span>
            ))}
            <span className="mu2 xs hide-sm" style={{ marginLeft: 4 }}>
              {serviceScope ? "Service actions · current API authorization required" : "Session-only demo · changes are not saved"}
            </span>
          </div>
          <p className="prototype-boundary xs mu">{serviceScope ? "Authorized service page · project, model, run and review identities below come from the owner API. The demo perspective and navigation context above grant no access." : <>Demo workspace · page navigation and search work locally. Dimmed module controls are prototype-only and not connected.</>} <Link href="/integration-review">Integration status</Link></p>
        </details>
        <p className="prototype-boundary xs mu"><Link href="/">Leave the demo for the public site</Link></p>
      </div>
      <div className="lay">
        <button ref={menuButton} className="btn navigation-toggle" type="button" aria-expanded={navigationOpen} aria-controls={`${id}-navigation`} onClick={() => setNavigationOpen(!navigationOpen)}>Workspace navigation <Icon name="chev" size={12} /></button>
        <nav id={`${id}-navigation`} className={`side${navigationOpen ? " expanded" : ""}`} aria-label="Workspace navigation" onKeyDown={event => {
          if (event.key === "Escape" && navigationOpen && menuButton.current?.offsetParent) {
            event.preventDefault();
            setNavigationOpen(false);
            menuButton.current.focus();
          }
        }}>
          {NAV.map((g) => g.secondary ? (
            <details key={g.group} className="advanced-navigation" open={g.items.some(it => it.key === active)}>
              <summary>{g.group}</summary>
              {renderNavigationItems(g.items)}
            </details>
          ) : (
            <div key={g.group} style={{ display: "contents" }}>
              <h4>{g.group}</h4>
              {renderNavigationItems(g.items)}
            </div>
          ))}
        </nav>
        <main className="main" id="workspace-main" tabIndex={-1}>
          <nav className="crumbs" aria-label="Breadcrumb"><ol>
            {crumbs.map((label, index) => <li key={`${index}-${label}`}>
              {index < crumbs.length - 1 && breadcrumbHref(label) ? <Link href={breadcrumbHref(label)}>{label}</Link> : <span aria-current={index === crumbs.length - 1 ? "page" : undefined}>{label}</span>}
            </li>)}
          </ol></nav>
          {children}
        </main>
      </div>
      {mobileActions && (
        <div className="mbar">
          {mobileActions.map((a) =>
            a.href ? (
              <a key={a.label} className={`btn${a.primary ? " p" : ""}`} href={a.href}>{a.label}</a>
            ) : (
              <button key={a.label} type="button" disabled title="Not connected in this prototype" className={`btn${a.primary ? " p" : ""}`}>{a.label} · unavailable</button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
