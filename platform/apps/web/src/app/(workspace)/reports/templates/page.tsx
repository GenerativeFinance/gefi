import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Report templates — GeFi" };

// Design source: G08-S05 (platform/docs/design/g01-g10/g08-reports.md). Workspace templates need a template service that does not exist; built-in templates come from report-builder.ts.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "Templates"]} role="Analyst">
    <G08Screen screenKey="templates" screen={g08Screen("templates")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
