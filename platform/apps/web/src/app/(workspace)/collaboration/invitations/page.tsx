import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Invitations — GeFi" };

// Design source: G08-S11 (platform/docs/design/g01-g10/g08-reports.md). Granting access is held: the draft and review work in this tab; submitting is a decision panel.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Atlas Runway Plan", "Invitations"]} role="Analyst">
    <G08Screen screenKey="invites" screen={g08Screen("invites")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
