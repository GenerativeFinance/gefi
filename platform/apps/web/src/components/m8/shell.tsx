"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { breadcrumbHref, navigationFor, pagesFound, pilotKeyFor, searchDestinations, type NavItem } from "@/lib/m8/navigation";
import { PrototypeLabel, useWebMode } from "@/components/web-mode";
import { useBrowserOffline } from "@/components/site/use-browser-offline";
import { Icon } from "./icon";
import { useServiceSession } from "./service-session";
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
const withoutFragment = (address: string) => address.split("#")[0];
/** Whether the browser loaded this page itself. It then also moves to the fragment itself. */
const loadedDirectly = () => withoutFragment(performance.getEntriesByType("navigation")[0]?.name ?? "") === withoutFragment(window.location.href);
// G01-S11/S14: a page chosen in the navigation (sidebar or drawer) gets focus on its main content once its shell mounts.
// A time, not a flag, so a navigation that never completed cannot move focus on a later, unrelated page.
let focusMainAfter = 0;
const DRAWER_QUERY = "(max-width:1100px)";
const FOCUSABLE = "a[href], button:not(:disabled), summary";

export type MobileAction = { label: string; primary: boolean; href: string | null };

/** Service pages (G01-S13): identity and project come from the page's own access check, never from the demo. */
export type ShellSession = {
  identity: string;
  project: string;
  projectHref: string;
  action: { label: string; href: string } | null;
  announce: string;
};

type ShellProps = {
  active: string;
  crumbs: string[];
  role?: string;
  project?: "Atlas Runway Plan" | "SME Credit Pilot" | "Synthetic Ledger Study" | "All demo projects";
  axes?: Axis[];
  /** Service pages resolve identity, persistence and assurance from their owner API. */
  serviceScope?: boolean;
  mobileActions?: MobileAction[];
  /** The service header. A service page that does not pass one gets it from the access check. */
  session?: ShellSession;
  children: ReactNode;
};

/** A service page never shows the demo organisation, project or persona: without a session of its own, the header asks who is here. */
export function Shell(props: ShellProps) {
  return props.serviceScope && !props.session ? <AskingShell {...props} /> : <ShellView {...props} />;
}
function AskingShell(props: ShellProps) {
  const { header, reader } = useServiceSession(true);
  return <>{reader}<ShellView {...props} session={header} /></>;
}

function ShellView({
  active: activeKey,
  crumbs,
  role = "Model builder",
  project,
  axes = DEFAULT_AXES,
  serviceScope = false,
  mobileActions,
  session,
  children,
}: ShellProps) {
  const contextProject=project??(crumbs.includes("Atlas Runway Plan")?"Atlas Runway Plan":crumbs.includes("SME Credit Pilot")?"SME Credit Pilot":"All demo projects");
  const projectId=contextProject==="Atlas Runway Plan"?"PRJ-014":contextProject==="SME Credit Pilot"?"PRJ-011":contextProject==="Synthetic Ledger Study"?"PRJ-016":"";
  // #1293: staging shows the pilot pages only, and none of the demo's organisation, person or perspective.
  const pathname = usePathname(), staging = useWebMode() === "staging";
  const { groups, pages } = navigationFor(staging ? "staging" : "demo");
  const active = staging ? pilotKeyFor(pathname) : activeKey;
  const destinations = groups.flatMap(group => group.items);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const drawer = navigationOpen && narrow;
  const currentPage = destinations.find(item => item.key === active);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Widening past the breakpoint turns the drawer back into the sidebar; focus stays where it is.
  useEffect(() => {
    const media = window.matchMedia(DRAWER_QUERY);
    const update = () => { setNarrow(media.matches); if (!media.matches) setNavigationOpen(false); };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => { if (drawer) closeButton.current?.focus(); }, [drawer]);
  useEffect(() => {
    const chosen = focusMainAfter;
    // Consumed by the first shell that mounts, so a later Back or Forward within the window does not move focus.
    focusMainAfter = 0;
    if (!chosen || Date.now() - chosen > 10000) return;
    // A streamed page may move its content into place after mounting, which drops focus to <body>; for a short
    // while put it back on main, until the user or the page moves focus somewhere else.
    const main = () => document.getElementById("workspace-main");
    const until = Date.now() + 3000;
    let frame = 0, done = false;
    const keep = () => {
      const focused = document.activeElement;
      if (!focused || focused === document.body) main()?.focus({ preventScroll: true });
      else if (focused !== main()) { done = true; return; }
      if (Date.now() < until) frame = requestAnimationFrame(keep);
      else done = true;
    };
    keep();
    return () => {
      cancelAnimationFrame(frame);
      // Unmounted before it finished (for example the development double mount): the next mount takes it over.
      if (!done) focusMainAfter = chosen;
    };
  }, []);
  // A link from another page to a #fragment here: Next.js scrolls before a page behind loading.tsx has rendered its
  // target, so the page opened at the top with focus on <body>. Once this page's shell mounts, bring a target that is
  // not already in view to the top and give it focus. When the page renders quickly, Next.js has scrolled already but
  // moves no focus, so the target still needs it. A direct load is left alone.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id || Date.now() - lastHistoryNavigation < 2000) return;
    let frame = 0, tries = 0;
    const land = () => {
      const target = document.getElementById(id);
      if (!target) { if (++tries < 120) frame = requestAnimationFrame(land); return; }
      const box = target.getBoundingClientRect();
      const shown = box.top >= 0 && box.top < window.innerHeight, focused = document.activeElement;
      if (shown && (loadedDirectly() || (focused && focused !== document.body))) return;
      if (!shown) target.scrollIntoView({ block: "start" });
      if (!target.matches("a[href], button, input, select, textarea, summary, [tabindex]")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(land);
    return () => cancelAnimationFrame(frame);
  }, []);
  const [query, setQuery] = useState("");
  const [listAll, setListAll] = useState(false);
  // The idle panel opens on typing or ArrowDown, not on focus, and Escape closes it without moving focus (G01-S10).
  const [searchOpen, setSearchOpen] = useState(false);
  const offline = useBrowserOffline();
  const menuButton = useRef<HTMLButtonElement>(null);
  // The toggle is inert while the drawer is open, so focus returns to it once the drawer has closed (G01-S14).
  const returnToMenu = useRef(false);
  const closeNavigation = () => {
    if (drawer) returnToMenu.current = true; else menuButton.current?.focus();
    setNavigationOpen(false);
  };
  useEffect(() => {
    if (drawer || !returnToMenu.current) return;
    returnToMenu.current = false;
    menuButton.current?.focus();
  }, [drawer]);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const results = searchDestinations(query, pages);
  const renderNavigationItems = (items: NavItem[]) => items.map((it) => (
    <FinancialNavLink
      key={it.key}
      className={`nv${it.key === active ? " on" : ""}`}
      href={it.href}
      aria-current={it.key === active ? "page" : undefined}
      onClick={(event) => {
        // A link opened in another tab or window changes nothing here.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // Another page (G01-S11 from the sidebar, G01-S14 from the drawer): its shell focuses main after mounting.
        // The same page in the drawer: close and focus main here.
        const target = new URL(event.currentTarget.href, window.location.href);
        if (target.pathname !== window.location.pathname) focusMainAfter = Date.now();
        else if (drawer) { setNavigationOpen(false); requestAnimationFrame(() => document.getElementById("workspace-main")?.focus()); }
      }}
    >
      <Icon name={it.icon} />
      {it.label}
    </FinancialNavLink>
  ));
  return (
    <div className="app">
      <a className="skip-link" href="#workspace-main" inert={drawer}>Skip to workspace content</a>
      <header className="top" inert={drawer}>
        <Link className="logo" href={staging ? "/workspace/access" : "/home"} aria-label={session || staging ? "Workspace home" : "Demo workspace home"}>
          <i><Icon name="net" size={16} /></i>GeFi
        </Link>
        {session ? (
          <Link className="ctx" href={session.projectHref} aria-label={`Project access: ${session.project}`}>
            <Icon name="folder" size={13} />
            <span className="any">{session.project}</span>
          </Link>
        ) : staging ? (
          <Link className="ctx" href="/workspace/access"><Icon name="folder" size={13} /><span>Your projects</span></Link>
        ) : (
        <Link className="ctx" href={projectId?`/models?project=${projectId}`:"/models"} aria-label={`Browse demo project context: Northwind Analytics, ${contextProject}`}>
          <Icon name="folder" size={13} />
          <span>Northwind Analytics (demo) / {contextProject}</span>
        </Link>
        )}
        <div className="workspace-search" onKeyDown={event => {
          if (event.key !== "Escape") return;
          if (query || listAll) { setQuery(""); setListAll(false); }
          else if (searchOpen) setSearchOpen(false);
          else return;
          event.preventDefault();
          search.current?.focus();
        }} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) { setQuery(""); setListAll(false); setSearchOpen(false); }
        }}>
          <div className="srch">
            <Icon name="search" size={13} />
            <input ref={search} id={`${id}-search`} type="search" placeholder="Find a workspace page" aria-label="Find a workspace page" aria-describedby={`${id}-search-help`} value={query} onKeyDown={event => { if (event.key === "ArrowDown" && !searchOpen) { event.preventDefault(); setSearchOpen(true); } }} onChange={event => { setQuery(event.target.value); setListAll(false); setSearchOpen(true); }} />
            {query && <button type="button" className="ib" aria-label="Clear page search" onClick={() => { setQuery(""); setListAll(false); search.current?.focus(); }}><Icon name="x" size={12} /></button>}
          </div>
          {/* Mouse down in the panel keeps focus in the field, so a click is not lost to the blur rule where buttons do not take focus. */}
          {(query || listAll || searchOpen) ? <section className="search-results" aria-label="Page search results" onMouseDown={event => event.preventDefault()}>
            <p id={`${id}-search-help`} className="xs mu">{staging ? "Pilot pages only" : "Local page search · demo workspace"}</p>
            {offline && <p className="xs">Page search works offline. Opening a page that is not yet loaded needs a connection.</p>}
            <p className="sm" role="status">{query ? (results.length ? pagesFound(results.length) : staging ? "No matching pilot page. Try projects, round or review." : "No matching pages. Try models, data or reviews.") : listAll ? `${pages.length} workspace pages` : "Type to find a page"}</p>
            {query ? (
              <ul>{results.map(item => <li key={item.key}><FinancialNavLink href={item.href} onClick={() => setQuery("")}>{item.label}{item.matchedBy && ` (matches: ${item.matchedBy})`}</FinancialNavLink> <span className="xs mu mono">{item.href}</span></li>)}</ul>
            ) : listAll ? (
              <>
                <p className="xs mu">Every page you can reach from the workspace, with its section and address. Pages marked &ldquo;Search&rdquo; are not in the sidebar.</p>
                {groups.map(group => (
                  <div key={group.group}>
                    <p className="xs mu2 search-section" id={`${id}-all-${group.group.replaceAll(" ", "-")}`}>{group.group}</p>
                    <ul aria-labelledby={`${id}-all-${group.group.replaceAll(" ", "-")}`}>{pages.filter(item => item.section === group.group).map(item => <li key={item.key}><FinancialNavLink href={item.href} onClick={() => { setQuery(""); setListAll(false); }}>{item.label}</FinancialNavLink> <span className="xs mu mono">{item.href}</span>{item.shownIn === "search" && <span className="xs mu"> · Search</span>}</li>)}</ul>
                  </div>
                ))}
              </>
            ) : (
              <>
                <p className="xs mu">Search finds workspace pages, not private model or run records.</p>
                <button type="button" className="btn" onClick={() => { setListAll(true); search.current?.focus(); }}>List all pages</button>
              </>
            )}
          </section> : <span id={`${id}-search-help`} className="sr-only">Search navigation pages, not private model or run records.</span>}
        </div>
        <span className="sp" />
        {/* The perspective and the attention items belong to the demo. A service page shows who is signed in instead. */}
        {!staging && !serviceScope && <span
          className="rolesel hide-sm"
          title="Demo page perspective; it does not sign you in or grant access"
        >
          <Icon name="eye" size={12} />
          Demo perspective: <b style={{ color: "#F1F3FC", fontWeight: 500 }}>{role}</b>
        </span>}
        {!staging && !serviceScope && <Link className="ib" href="/home#h-attn" aria-label="Open demo attention items"><Icon name="bell" size={15} /></Link>}
        {session ? (
          <>
            <span className="ctxid">{session.identity}</span>
            {session.action && <Link className="btn ctxact" href={session.action.href}>{session.action.label}</Link>}
            <p className="sr-only" role="status">{session.announce}</p>
          </>
        ) : !staging && (
          <span className="av" role="img" aria-label="Demo persona: Ana Ribeiro">AR</span>
        )}
      </header>
      <div className="scope-wide" inert={drawer}>
      <div className="axes" role="group" aria-label="Session scope">
        {axes.map((a) => (
          <span className="ax" key={a.label}>
            <Icon name={a.icon} size={12} />
            <b>{a.label}</b>
            {a.value}
          </span>
        ))}
        <span className="mu2 xs hide-sm" style={{ marginLeft: 4 }}>
            {serviceScope ? "Service actions · current API authorization required" : staging ? "Example data · changes are not saved" : "Session-only demo · changes are not saved"}
        </span>
      </div>
      <p className="prototype-boundary xs mu">{staging ? (serviceScope ? "Project, model, run and review records on this page come from the owner API." : "This page shows example data and saves nothing.") : serviceScope ? "Authorized service page · project, model, run and review identities below come from the owner API. Each action checks your access again." : <>Demo workspace · page navigation and search work locally. <span id="prototype-unavailable-note">Dimmed module controls are prototype-only and not connected.</span></>} {!staging && <><Link href="/integration-review">Integration status</Link> · </>}<Link href="/">{staging ? "Open the public site" : "Leave the demo for the public site"}</Link></p>
      </div>
      <div className="scope-mobile" inert={drawer}>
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
              {serviceScope ? "Service actions · current API authorization required" : staging ? "Example data · changes are not saved" : "Session-only demo · changes are not saved"}
            </span>
          </div>
          {!staging && !serviceScope && <p className="xs demo-perspective"><Icon name="eye" size={12} /> Demo perspective: <b>{role}</b> — a fixed label for this page. It changes which parts of the page are emphasised. It is not a role, it cannot be changed here, and it grants nothing.</p>}
          <p className="prototype-boundary xs mu">{staging ? (serviceScope ? "Project, model, run and review records on this page come from the owner API." : "This page shows example data and saves nothing.") : serviceScope ? "Authorized service page · project, model, run and review identities below come from the owner API. Each action checks your access again." : <>Demo workspace · page navigation and search work locally. Dimmed module controls are prototype-only and not connected.</>} {!staging && <Link href="/integration-review">Integration status</Link>}</p>
        </details>
        <p className="prototype-boundary xs mu"><Link href="/">{staging ? "Open the public site" : "Leave the demo for the public site"}</Link></p>
      </div>
      <div className="lay">
        <button ref={menuButton} className="btn navigation-toggle" type="button" inert={drawer} aria-expanded={navigationOpen} aria-controls={`${id}-navigation`} onClick={() => setNavigationOpen(!navigationOpen)}>Workspace navigation <Icon name="chev" size={12} /></button>
        {/* G01-S14: below the existing breakpoint the open navigation is a modal drawer; wider, it is the sidebar. */}
        <div ref={drawerRef} className={`nav-drawer${drawer ? " open" : ""}`} role={drawer ? "dialog" : undefined} aria-modal={drawer || undefined} aria-label={drawer ? "Workspace navigation" : undefined} onKeyDown={event => {
          if (event.key === "Escape" && navigationOpen && menuButton.current?.offsetParent) {
            event.preventDefault();
            closeNavigation();
          } else if (event.key === "Tab" && drawer) {
            const items = [...(drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
              .filter(el => el.getClientRects().length > 0 && !(el.tagName !== "SUMMARY" && el.closest("details:not([open])")));
            const first = items[0], last = items.at(-1);
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }
        }}>
          {drawer && (
            <div className="nav-drawer-head">
              <button ref={closeButton} type="button" className="btn" onClick={closeNavigation}><Icon name="x" size={12} /> Close navigation</button>
              <p className="xs mu">{staging ? pagesFound(destinations.length).replace(" found", "") : `${destinations.length} pages in ${groups.length} groups`}.{currentPage && ` ${currentPage.label} is the current page.`}</p>
            </div>
          )}
        <nav id={`${id}-navigation`} className={`side${navigationOpen ? " expanded" : ""}`} aria-label="Workspace navigation">
          {groups.map((g) => g.secondary ? (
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
        </div>
        {drawer && <div className="nav-backdrop" aria-hidden="true" onClick={closeNavigation} />}
        <main className="main" id="workspace-main" tabIndex={-1} inert={drawer}>
          <nav className="crumbs" aria-label="Breadcrumb"><ol>
            {crumbs.map((label, index) => <li key={`${index}-${label}`}>
              {index < crumbs.length - 1 && breadcrumbHref(label) && (!staging || pilotKeyFor(breadcrumbHref(label)!)) ? <Link href={breadcrumbHref(label)}>{label}</Link> : <span aria-current={index === crumbs.length - 1 ? "page" : undefined}>{label}</span>}
            </li>)}
          </ol></nav>
          <PrototypeLabel />
          {children}
        </main>
      </div>
      {mobileActions && (
        <div className="mbar" inert={drawer}>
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
