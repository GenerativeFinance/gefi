import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Tasks from discussions — GeFi" };

// Design source: G08-S12 (platform/docs/design/g01-g10/g08-reports.md). Proposed at /collaboration/assignments; moved here because G05-S14 (Shared assignments) already serves that route. No assignment service exists: review works in this tab, submitting is held.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Atlas Runway Plan", "Tasks"]} role="Analyst">
    <G08Screen screenKey="assign" screen={g08Screen("assign")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
