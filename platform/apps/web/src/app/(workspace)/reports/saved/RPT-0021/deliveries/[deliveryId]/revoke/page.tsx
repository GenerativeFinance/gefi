import Link from "next/link";
import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Revoke a delivery — GeFi" };

// Design source: G08-S09 (platform/docs/design/g01-g10/g08-reports.md). DLV-0104 opens the revocation review,
// DLV-0102 the already-revoked state. Other deliveries have no revocation designed and get an honest panel, not a
// 404 page, because /reports has a loading boundary (route-loading.test.mjs).
export default async function RevokeDeliveryPage({ params, searchParams }: {
  params: Promise<{ deliveryId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ deliveryId }, { state }] = await Promise.all([params, searchParams]);
  const crumbs = ["Northwind Analytics", "Reports", "RPT-0021", "Deliveries", "Revoke"];
  if (deliveryId !== "DLV-0104" && deliveryId !== "DLV-0102") return <Shell project="Atlas Runway Plan" active="reports" crumbs={crumbs} role="Analyst">
    <div className="ph"><div><h1>Revoke a delivery</h1><p>No revocation is designed for this delivery in the demo fixtures. Nothing was requested and nothing changed.</p></div></div>
    <p><Link className="btn p" href="/reports/saved/RPT-0021/deliveries">Back to delivery history</Link></p>
  </Shell>;
  const requested = deliveryId === "DLV-0102" ? "already" : typeof state === "string" ? state : undefined;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={crumbs} role="Analyst">
    <G08Screen screenKey="revoke" screen={g08Screen("revoke")} initialState={requested} />
  </Shell>;
}
