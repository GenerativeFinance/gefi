import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Pick up where you left off — GeFi" };

// Design source: G08-S14 (platform/docs/design/g01-g10/g08-reports.md). Return page: statuses are demo fixtures; there is no service read-back or sign-in check here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Atlas Runway Plan", "Pick up where you left off"]} role="Analyst">
    <G08Screen screenKey="reentry" screen={g08Screen("reentry")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
