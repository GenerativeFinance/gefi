/** Carry only an existing financial journey's explicit object identities to another financial view. */
const FINANCIAL_ROUTES = new Set(["/models/builder", "/scenarios", "/evaluation", "/reviews", "/governance", "/reports"]);
export function contextualFinancialHref(destination: string, currentPath: string, query: string): string {
  if (!FINANCIAL_ROUTES.has(destination) || !FINANCIAL_ROUTES.has(currentPath)) return destination;
  const current = new URLSearchParams(query);
  if (!current.get("run")) return destination;
  const next = new URLSearchParams();
  for (const key of ["model", "source", "run", "compare"]) {
    const value = current.get(key);
    if (value) next.set(key, value);
  }
  return `${destination}?${next}`;
}
