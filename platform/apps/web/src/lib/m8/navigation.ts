import { PILOT_ENTRY_KEYS, entryVisible, type WebMode } from "../pilot-notice.ts";

/** aliases: fixed everyday words for a page (G01-S10), matched like the label and address. */
export type NavItem = { key: string; icon: string; label: string; href: string; aliases?: readonly string[] };

/** secondary: the group is folded until one of its pages is open. */
export type NavGroup = { group: string; secondary?: boolean; items: NavItem[] };
export const NAV: NavGroup[] = [
  { group: "Workspace", items: [
    { key: "home", icon: "home", label: "Home", href: "/home", aliases: ["start", "overview", "dashboard", "resume"] },
    { key: "projects", icon: "folder", label: "Projects", href: "/workspace/access", aliases: ["access", "sign", "in", "organization", "organisation", "membership", "grants", "login"] },
  ] },
  // Pages that read and change records through the owner API. Each one checks access itself, so a link promises nothing.
  { group: "Project records", secondary: true, items: [
    { key: "authorized-models", icon: "cube", label: "Authorized models", href: "/workspace/models", aliases: ["project", "models", "versions", "permitted"] },
    { key: "model-uses", icon: "eye", label: "Models in use", href: "/workspace/model-uses", aliases: ["approval", "suspend", "monitoring", "fallback", "objection", "risk", "register", "validation", "expired"] },
    { key: "dataset-uploads", icon: "db", label: "Files for a dataset", href: "/data/uploads", aliases: ["upload", "import", "csv", "ledger", "reconcile"] },
    { key: "dataset-runs", icon: "flask", label: "Run with a dataset", href: "/workspace/datasets", aliases: ["snapshot", "correction", "rerun"] },
    { key: "project-backtests", icon: "flask", label: "Project backtests", href: "/workspace/backtests", aliases: ["backtest", "strategy", "study", "compare", "benchmark"] },
    { key: "run-record", icon: "doc", label: "Run record", href: "/workspace/runs", aliases: ["run", "record", "evidence", "reproduce", "replay"] },
    { key: "round-pack", icon: "wave", label: "Venture round pack", href: "/venture-round-pack", aliases: ["venture", "valuation", "pre-money", "runway", "round"] },
    { key: "authorized-cash", icon: "eye", label: "Authorized cash review", href: "/reviews/cash", aliases: ["cash", "runs", "review", "permitted"] },
    { key: "evidence-review", icon: "shield", label: "Evidence review", href: "/reviews/bundle", aliases: ["evidence", "bundle", "approve", "pack"] },
    { key: "project-jobs", icon: "pulse", label: "Project jobs", href: "/workspace/jobs", aliases: ["jobs", "queue", "progress", "cancel"] },
    { key: "institutional-reports", icon: "doc", label: "Board and risk reports", href: "/reports/institutional", aliases: ["board", "committee", "month-end", "schedule", "copies"] },
    { key: "funding-applications", icon: "coin", label: "Funding applications", href: "/funding/applications", aliases: ["grant", "gap", "award", "milestone", "funder"] },
    { key: "controls", icon: "shield", label: "Control register", href: "/governance/controls", aliases: ["obligation", "control", "exception", "compliance", "test"] },
  ] },
  { group: "Your organisation", secondary: true, items: [
    { key: "organisation-people", icon: "users", label: "Organisation people", href: "/workspace/access/people", aliases: ["organization", "members", "roles", "invite", "invitation", "remove"] },
    { key: "access-changes", icon: "gavel", label: "Access changes and reviews", href: "/admin/access", aliases: ["temporary", "elevation", "permission", "revoke", "review"] },
    { key: "activity", icon: "doc", label: "Activity", href: "/admin/activity", aliases: ["audit", "log", "history", "activity"] },
    { key: "audit-exports", icon: "shield", label: "Audit exports", href: "/admin/activity/exports", aliases: ["auditor", "download", "protected", "history"] },
    { key: "ai-tokens", icon: "pulse", label: "AI token usage", href: "/admin/ai-tokens", aliases: ["credits", "allowance", "consumption", "quota"] },
  ] },
  { group: "Data", items: [
    { key: "data", icon: "db", label: "Datasets", href: "/data", aliases: ["data", "inputs", "snapshots", "files"] },
    { key: "conn", icon: "plug", label: "Connections", href: "/data/connections", aliases: ["connectors", "connector", "plug", "source", "link", "integration"] },
  ] },
  { group: "Models", items: [
    { key: "registry", icon: "cube", label: "Registry", href: "/models", aliases: ["models", "catalogue", "catalog", "list"] },
    { key: "builder", icon: "build", label: "Model Builder", href: "/models/builder", aliases: ["assumptions", "calculate", "runway", "cash-flow"] },
    { key: "scenario", icon: "wave", label: "Scenario Studio", href: "/scenarios", aliases: ["scenarios", "compare", "downside", "baseline", "what-if"] },
  ] },
  { group: "Experiments", items: [
    { key: "eval", icon: "flask", label: "Evaluation", href: "/evaluation", aliases: ["backtest", "test", "benchmark", "results"] },
  ] },
  { group: "Discover", items: [
    { key: "market", icon: "store", label: "Marketplace", href: "/marketplace", aliases: ["catalogue", "discover", "browse"] },
  ] },
  { group: "Governance", items: [
    { key: "review", icon: "eye", label: "Reviews", href: "/reviews", aliases: ["review", "approve", "sign-off"] },
    { key: "cases", icon: "gavel", label: "Cases", href: "/governance", aliases: ["governance", "issues", "compliance", "regulator"] },
    { key: "evidence", icon: "shield", label: "Evidence & privacy", href: "/evidence", aliases: ["evidence", "privacy", "proof", "audit", "trail", "checked"] },
  ] },
  { group: "More", items: [
    { key: "portfolio", icon: "pie", label: "Portfolio (paper)", href: "/portfolio", aliases: ["holdings", "paper", "investor", "rebalance"] },
    { key: "reports", icon: "doc", label: "Reports", href: "/reports", aliases: ["report", "export", "print"] },
    { key: "collab", icon: "users", label: "Collaboration", href: "/collaboration", aliases: ["team", "people", "invite", "share", "comments"] },
    { key: "funding", icon: "coin", label: "Funding & bounties", href: "/funding", aliases: ["funding", "bounty", "sponsor"] },
    { key: "learn", icon: "book", label: "Learning & docs", href: "/learn", aliases: ["help", "guide", "docs", "tutorial", "learn"] },
    { key: "admin", icon: "gear", label: "Administration", href: "/admin", aliases: ["admin", "settings", "users"] },
  ] },
  { group: "Advanced operations", secondary: true, items: [
    { key: "fed", icon: "net", label: "Federations", href: "/federations", aliases: ["federations", "advanced", "historical", "study"] },
    { key: "deploy", icon: "rocket", label: "Deployments", href: "/deployments", aliases: ["deploy", "release", "environment"] },
    { key: "monitor", icon: "pulse", label: "Monitoring", href: "/deployments#h-slo", aliases: ["monitor", "alerts", "logs", "health"] },
  ] },
];

export const DESTINATIONS = NAV.flatMap(group => group.items);

/** Existing nested pages that are not sidebar destinations: reachable from page search only (G01-S10). */
export const SEARCH_ONLY: (NavItem & { section: string; after: string })[] = [
  { key: "provider-proposals", icon: "db", label: "Provider proposals", href: "/data/provider-proposals", section: "Data", after: "conn",
    aliases: ["provider", "supplier", "vendor", "data", "owner", "custodian", "proposal", "sharing"] },
  { key: "rights", icon: "db", label: "Dataset rights", href: "/data/rights", section: "Data", after: "provider-proposals",
    aliases: ["rights", "permission", "licence", "license", "permitted", "use", "consent", "provider", "data", "owner"] },
  { key: "connector-recovery", icon: "plug", label: "Connector recovery", href: "/data/connector-recovery", section: "Data", after: "rights",
    aliases: ["connection", "reconnect", "credential", "expired", "provider", "supplier", "vendor"] },
  { key: "jobs", icon: "rocket", label: "Job history", href: "/deployments/jobs", section: "Advanced operations", after: "deploy",
    aliases: ["jobs", "training", "queue", "runs", "history"] },
];

export type SearchPage = NavItem & { section: string; shownIn: "sidebar" | "search" };

/** Every page search can find, in sidebar order, with each search-only page placed after its sidebar neighbour. */
export const SEARCH_PAGES: readonly SearchPage[] = (() => {
  const pages: SearchPage[] = NAV.flatMap(group => group.items.map(item => ({ ...item, section: group.group, shownIn: "sidebar" as const })));
  for (const { after, ...item } of SEARCH_ONLY) {
    const index = pages.findIndex(page => page.key === after);
    if (index < 0) throw new Error(`search page ${item.key} has no neighbour ${after}`);
    pages.splice(index + 1, 0, { ...item, shownIn: "search" });
  }
  return pages;
})();

/**
 * The sidebar and the searchable pages of a mode (#1293). Staging shows the pilot entries only, in one group and in the
 * order of the pilot journey, whether or not the demo lists them in its sidebar. Other modes keep everything.
 */
export function navigationFor(mode: WebMode): { groups: NavGroup[]; pages: readonly SearchPage[] } {
  if (mode !== "staging") return { groups: NAV, pages: SEARCH_PAGES };
  const pages = SEARCH_PAGES.filter(page => entryVisible(mode, page.key))
    .sort((a, b) => PILOT_ENTRY_KEYS.indexOf(a.key) - PILOT_ENTRY_KEYS.indexOf(b.key))
    .map(page => ({ ...page, section: "Pilot", shownIn: "sidebar" as const }));
  return { groups: [{ group: "Pilot", items: pages }], pages };
}

/** Signing in is part of Projects. Every other address that is not a pilot entry is a prototype in staging. */
export function pilotKeyFor(pathname: string): string | null {
  const path = pathname === "/workspace/access/sign-in" ? "/workspace/access" : pathname;
  return navigationFor("staging").pages.find(page => page.href === path)?.key ?? null;
}

export type SearchHit = SearchPage & { matchedBy: string | null };

const fold = (text: string) => text.toLocaleLowerCase("en-US");

/**
 * Local route search only: no private objects, API requests or durable state. Every typed word must appear, ignoring
 * case, in the page label, its address or its everyday words. The page whose address is the query comes first,
 * then pages matched by name or address; a page that
 * needed an everyday word says which one (matchedBy). Page order is kept inside each group.
 */
export function searchDestinations(query: string, pages: readonly SearchPage[] = SEARCH_PAGES): SearchHit[] {
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const exact: SearchHit[] = [], named: SearchHit[] = [], bySynonym: SearchHit[] = [];
  const address = `/${words.join("-")}`;
  for (const page of pages) {
    const name = fold(`${page.label} ${page.href}`);
    const synonyms = fold((page.aliases ?? []).join(" "));
    if (!words.every(word => name.includes(word) || synonyms.includes(word))) continue;
    const matchedBy = words.find(word => !name.includes(word)) ?? null;
    (matchedBy ? bySynonym : page.href === address ? exact : named).push({ ...page, matchedBy });
  }
  return [...exact, ...named, ...bySynonym];
}

/** "1 page found", "3 pages found". */
export function pagesFound(count: number) {
  return `${count} ${count === 1 ? "page" : "pages"} found`;
}

const PARENTS: Record<string, string> = {
  "Northwind Analytics": "/home", "Atlas Runway Plan": "/collaboration",
  "Models": "/models", "Projects": "/workspace/access", "Programme map": "/programme",
  "MDL-0007": "/models/builder",
};
export function breadcrumbHref(label: string) { return PARENTS[label]; }
