import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icon";

/**
 * Shared GeFi workspace shell (DESIGN-01).
 * - Organization / project context, global search, notifications.
 * - Demo view selector: changes layout emphasis only. It is NOT authentication or authorization.
 * - Four independent status axes (data provenance, computation, verification, environment).
 */

type NavItem = { key: string; icon: string; label: string; href: string; count?: number };

const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Workspace", items: [
    { key: "home", icon: "home", label: "Home", href: "/home" },
    { key: "projects", icon: "folder", label: "Projects", href: "/collaboration", count: 3 },
  ] },
  { group: "Data", items: [
    { key: "data", icon: "db", label: "Datasets", href: "/data", count: 4 },
    { key: "conn", icon: "plug", label: "Connections", href: "/data#reg", count: 2 },
  ] },
  { group: "Models", items: [
    { key: "registry", icon: "cube", label: "Registry", href: "/models", count: 6 },
    { key: "builder", icon: "build", label: "Model Builder", href: "/models/builder" },
    { key: "scenario", icon: "wave", label: "Scenario Studio", href: "/scenarios" },
  ] },
  { group: "Experiments", items: [
    { key: "eval", icon: "flask", label: "Evaluation", href: "/evaluation" },
    { key: "fed", icon: "net", label: "Federations", href: "/federations", count: 1 },
  ] },
  { group: "Operations", items: [
    { key: "deploy", icon: "rocket", label: "Deployments", href: "/deployments", count: 1 },
    { key: "monitor", icon: "pulse", label: "Monitoring", href: "/deployments#h-slo", count: 1 },
  ] },
  { group: "Discover", items: [
    { key: "market", icon: "store", label: "Marketplace", href: "/marketplace" },
  ] },
  { group: "Governance", items: [
    { key: "review", icon: "eye", label: "Reviews", href: "/reviews", count: 2 },
    { key: "cases", icon: "gavel", label: "Cases", href: "/governance", count: 1 },
    { key: "evidence", icon: "shield", label: "Evidence & privacy", href: "/evidence" },
  ] },
  { group: "More", items: [
    { key: "portfolio", icon: "pie", label: "Portfolio (paper)", href: "/portfolio" },
    { key: "reports", icon: "doc", label: "Reports", href: "/reports" },
    { key: "collab", icon: "users", label: "Collaboration", href: "/collaboration" },
    { key: "funding", icon: "coin", label: "Funding & bounties", href: "/funding" },
    { key: "learn", icon: "book", label: "Learning & docs", href: "/learn" },
    { key: "admin", icon: "gear", label: "Administration", href: "/admin" },
  ] },
];

export type Axis = { icon: string; label: string; value: string };

export const DEFAULT_AXES: Axis[] = [
  { icon: "db", label: "Data", value: "Demo fixture" },
  { icon: "cpu", label: "Compute", value: "Simulated" },
  { icon: "shield", label: "Verification", value: "Not integrated" },
  { icon: "flag", label: "Environment", value: "Paper" },
];

export type MobileAction = { label: string; primary: boolean; href: string | null };

export function Shell({
  active,
  crumbs,
  role = "Model builder",
  axes = DEFAULT_AXES,
  mobileActions,
  children,
}: {
  active: string;
  crumbs: string[];
  role?: string;
  axes?: Axis[];
  mobileActions?: MobileAction[];
  children: ReactNode;
}) {
  return (
    <div className="app">
      <header className="top">
        <Link className="logo" href="/home" aria-label="GeFi home">
          <i><Icon name="net" size={16} /></i>GeFi
        </Link>
        <button
          className="ctx"
          type="button"
          aria-label="Organization and project: Northwind Analytics, Atlas Runway Plan"
        >
          <Icon name="folder" size={13} />
          <span>
            Northwind Analytics <span className="mu2">(demo)</span> / Atlas Runway Plan
          </span>
          <Icon name="chev" size={12} />
        </button>
        <label className="srch">
          <Icon name="search" size={13} />
          <input type="search" placeholder="Search models, runs, datasets, cases (⌘K)" aria-label="Global search" />
        </label>
        <span className="sp" />
        <span
          className="rolesel hide-sm"
          title="Demo view selector — changes layout only; it does not sign you in or grant access"
        >
          <Icon name="eye" size={12} />
          Demo view: <b style={{ color: "#F1F3FC", fontWeight: 500 }}>{role}</b>
          <Icon name="chev" size={12} />
        </span>
        <button className="ib" type="button" aria-label="Notifications, 3 unread">
          <Icon name="bell" size={15} />
          <span
            style={{ position: "absolute", top: 6, right: 7, width: 7, height: 7, borderRadius: "50%", background: "#F87171" }}
          />
        </button>
        <span className="av" aria-label="Ana Ribeiro">AR</span>
      </header>
      <div className="axes" aria-label="Session scope">
        {axes.map((a) => (
          <span className="ax" key={a.label}>
            <Icon name={a.icon} size={12} />
            <b>{a.label}</b>
            {a.value}
          </span>
        ))}
        <span className="mu2 xs hide-sm" style={{ marginLeft: 4 }}>
          Session-only demo · changes are not saved
        </span>
      </div>
      <div className="lay">
        <nav className="side" aria-label="Workspace navigation">
          {NAV.map((g) => (
            <div key={g.group} style={{ display: "contents" }}>
              <h4>{g.group}</h4>
              {g.items.map((it) => (
                <Link
                  key={it.key}
                  className={`nv${it.key === active ? " on" : ""}`}
                  href={it.href}
                  aria-current={it.key === active ? "page" : undefined}
                >
                  <Icon name={it.icon} />
                  {it.label}
                  {it.count ? <em>{it.count}</em> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <main className="main">
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) =>
              i < crumbs.length - 1 ? (
                <span key={c} style={{ display: "contents" }}>
                  <a href="#">{c}</a>
                  <i>/</i>
                </span>
              ) : (
                <span key={c} aria-current="page">{c}</span>
              ),
            )}
          </nav>
          {children}
        </main>
      </div>
      {mobileActions && (
        <div className="mbar">
          {mobileActions.map((a) =>
            a.href ? (
              <a key={a.label} className={`btn${a.primary ? " p" : ""}`} href={a.href}>{a.label}</a>
            ) : (
              <button key={a.label} type="button" className={`btn${a.primary ? " p" : ""}`}>{a.label}</button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
