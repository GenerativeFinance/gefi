type NavItem = { key: string; icon: string; label: string; href: string; };

export const NAV: { group: string; secondary?: boolean; items: NavItem[] }[] = [
  { group: "Workspace", items: [
    { key: "home", icon: "home", label: "Home", href: "/home" },
    { key: "projects", icon: "folder", label: "Projects", href: "/workspace/access" },
  ] },
  { group: "Data", items: [
    { key: "data", icon: "db", label: "Datasets", href: "/data" },
    { key: "conn", icon: "plug", label: "Connections", href: "/data/connections" },
  ] },
  { group: "Models", items: [
    { key: "registry", icon: "cube", label: "Registry", href: "/models" },
    { key: "builder", icon: "build", label: "Model Builder", href: "/models/builder" },
    { key: "scenario", icon: "wave", label: "Scenario Studio", href: "/scenarios" },
  ] },
  { group: "Experiments", items: [
    { key: "eval", icon: "flask", label: "Evaluation", href: "/evaluation" },
  ] },
  { group: "Discover", items: [
    { key: "market", icon: "store", label: "Marketplace", href: "/marketplace" },
  ] },
  { group: "Governance", items: [
    { key: "review", icon: "eye", label: "Reviews", href: "/reviews" },
    { key: "cases", icon: "gavel", label: "Cases", href: "/governance" },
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
  { group: "Advanced operations", secondary: true, items: [
    { key: "fed", icon: "net", label: "Federations", href: "/federations" },
    { key: "deploy", icon: "rocket", label: "Deployments", href: "/deployments" },
    { key: "monitor", icon: "pulse", label: "Monitoring", href: "/deployments#h-slo" },
  ] },
];

export const DESTINATIONS = NAV.flatMap(group => group.items);

/** Local route search only: no private objects, API requests or durable state. */
export function searchDestinations(query: string) {
  const words = query.trim().toLocaleLowerCase("en-US").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return DESTINATIONS.filter(item => words.every(word => `${item.label} ${item.href}`.toLocaleLowerCase("en-US").includes(word)));
}

const PARENTS: Record<string, string> = {
  "Northwind Analytics": "/home", "Atlas Runway Plan": "/collaboration",
  "Models": "/models", "Projects": "/workspace/access", "Programme map": "/programme",
  "MDL-0007": "/models/builder",
};
export function breadcrumbHref(label: string) { return PARENTS[label]; }
