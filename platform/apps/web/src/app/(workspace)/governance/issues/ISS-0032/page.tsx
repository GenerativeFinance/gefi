import { Shell } from "@/components/m8/shell";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_AXES, G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

export const metadata = { title: "Resolve and close ISS-0032 — GeFi" };

// Design source: G06 board · G06-S08 (platform/docs/design/g01-g10/g06-regulator.md). Demo fixture; ?state= picks a design state.
export default async function G06ResolutionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = selectState(G06_SCREENS.resolution, (await searchParams).state).key;
  return (
    <Shell active="cases" crumbs={["Northwind Analytics", "Governance", "Resolve ISS-0032"]} role="Internal reviewer (demo)" axes={G06_AXES}>
      <G06Screen key={state} screenKey="resolution" initialState={state} />
    </Shell>
  );
}
