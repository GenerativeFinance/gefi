import { Shell } from "@/components/m8/shell";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_AXES, G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

export const metadata = { title: "Evidence requests and replies — GeFi" };

// Design source: G06 board · G06-S06 (platform/docs/design/g01-g10/g06-regulator.md). Demo fixture; ?state= picks a design state.
export default async function G06EvidencePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = selectState(G06_SCREENS.evidence, (await searchParams).state).key;
  return (
    <Shell active="cases" crumbs={["Northwind Analytics", "Governance", "Evidence requests"]} role="Internal reviewer (demo)" axes={G06_AXES}>
      <G06Screen key={state} screenKey="evidence" initialState={state} />
    </Shell>
  );
}
