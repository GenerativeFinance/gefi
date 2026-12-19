import { G10Page, g10State } from "@/components/m8/g10-reference";
import { SearchTable } from "@/components/m8/g10-search-table";
import styles from "@/components/m8/g10-reference.module.css";

// G10 board (#96): Workspace navigation. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Workspace navigation — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function NavigationPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { screen, state } = g10State("navigation", requested);
  const loading = state.key === "loading";
  return <G10Page screenKey="navigation" requested={requested} active="" slots={{
    rows: loading ? null : <SearchTable key={state.key} label={screen.tableLabel!} search={`${screen.search!} in this list`} unit={screen.unit!} cols={screen.cols!}
      rows={screen.rows!} allRows={screen.rows!} initialQuery={state.key === "nomatch" ? "payroll" : ""} noMatchTitle="No matching pages" />,
    after: loading ? <section className="card col" aria-label="Specimen of the loading panel" data-g10-loading-specimen>
      <span className="xs mu">Specimen of the shared loading panel (workspace-loading.tsx), shown inside the shell while a page renders</span>
      <p className="b">Loading this page…</p>
      <p className="sm mu">Nothing has been calculated or changed yet. The page appears here when it is ready.</p>
      <div aria-hidden="true" className="col" style={{ gap: "8px", width: "100%" }}>{[72, 96, 56].map((width) => <div key={width} className={styles.tile} style={{ height: "12px", padding: 0, width: `${width}%` }} />)}</div>
    </section> : <p className="sm mu">This list is the destinations table of this reference; its search is named “in this list” so it is not confused with the header search “Find a workspace page”, which is on every page. Both search page names only, never your models, runs or data.</p>,
  }} />;
}
