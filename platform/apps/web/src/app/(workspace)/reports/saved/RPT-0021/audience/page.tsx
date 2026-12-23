import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Who can open this report — GeFi" };

// Design source: G08-S06 (platform/docs/design/g01-g10/g08-reports.md). Granting access is held: the permission preview is a demo fixture and nothing can be confirmed.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "RPT-0021", "Audience"]} role="Analyst">
    <G08Screen screenKey="audience" screen={g08Screen("audience")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
