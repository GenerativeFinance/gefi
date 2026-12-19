import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Saved reports — GeFi" };

// Design source: G08-S03 (platform/docs/design/g01-g10/g08-reports.md). Proposed report service: every row is a demo fixture.
export default async function SavedReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "Saved reports"]} role="Analyst">
    <G08Screen screenKey="saved" screen={g08Screen("saved")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
