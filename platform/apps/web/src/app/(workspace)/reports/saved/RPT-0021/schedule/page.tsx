import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Schedule this report — GeFi" };

// Design source: G08-S07 (platform/docs/design/g01-g10/g08-reports.md). Run times are calculated in the browser; activation is held (no scheduler or messaging service).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "RPT-0021", "Schedule"]} role="Analyst">
    <G08Screen screenKey="schedule" screen={g08Screen("schedule")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
