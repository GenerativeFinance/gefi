import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Discussion on RUN-2292 — GeFi" };

// Design source: G08-S13 (platform/docs/design/g01-g10/g08-reports.md). No discussion service exists: posting is held and every message status is a demo fixture.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Atlas Runway Plan", "Discussion on RUN-2292"]} role="Analyst">
    <G08Screen screenKey="discuss" screen={g08Screen("discuss")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
