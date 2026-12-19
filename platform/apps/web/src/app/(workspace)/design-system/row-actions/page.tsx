import { G10Page, g10State } from "@/components/m8/g10-reference";
import { SearchTable } from "@/components/m8/g10-search-table";

// G10 board (#96): Row actions. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Row actions — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function RowActionsPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { screen, state } = g10State("rows", requested);
  const rows = state.key === "empty" || state.key === "failed" ? null : screen.rows!;
  return <G10Page screenKey="rows" requested={requested} slots={{ rows: <SearchTable key={state.key} label={screen.tableLabel!} search={screen.search!} unit={screen.unit!}
    cols={screen.cols!} rows={rows} allRows={screen.rows!} initialQuery={state.key === "nomatch" ? "failed" : ""}
    workingRow={state.key === "working" ? "Custom 3% growth" : undefined} noMatchTitle="No runs match your search" /> }} />;
}
