import { AddressNotice } from "@/components/m8/address-notice";
import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Atlas runway — downside comparison — GeFi" };

// Design source: G08-S04 (platform/docs/design/g01-g10/g08-reports.md). A stored version needs the proposed report
// service; RPT-0021 v1 and v2 are demo fixtures. ?version=1 opens the superseded version.
export default async function SavedReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state, version } = await searchParams;
  const requested = typeof state === "string" ? state : version === "1" ? "superseded" : undefined;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "Saved reports", "RPT-0021"]} role="Analyst">
    <AddressNotice values={[{ what: "version of RPT-0021", asked: version, known: ["1", "2"], shown: "version 2" }]} />
    <G08Screen screenKey="detail" screen={g08Screen("detail")} initialState={requested} />
  </Shell>;
}
