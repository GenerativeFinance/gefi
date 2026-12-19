import { Shell } from "@/components/m8/shell";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_AXES, G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

export const metadata = { title: "Dataset audit AUD-0062 · Bank statement — GeFi" };

// Design source: G06 board · G06-S05 (platform/docs/design/g01-g10/g06-regulator.md). Demo fixture; ?state= picks a design state.
export default async function G06DataauditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = selectState(G06_SCREENS.dataaudit, (await searchParams).state).key;
  return (
    <Shell active="cases" crumbs={["Northwind Analytics", "Governance", "Dataset audit AUD-0062"]} role="Internal reviewer (demo)" axes={G06_AXES}>
      <G06Screen key={state} screenKey="dataaudit" initialState={state} />
    </Shell>
  );
}
