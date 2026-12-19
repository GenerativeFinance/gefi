import { G09HeldPage } from "@/components/m8/g09-held-page";
import { CommunityGroupsBody } from "@/components/m8/g09-held-live";
import { boardScreen, stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Discuss the evidence · labelled examples — GeFi" };

// Design source: G01–G10 specs · G09 S14 (platform/docs/design/g01-g10/g09-decisions.md). Held: decision panel only.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = stateParam(await searchParams);
  return <G09HeldPage screen="community" path="/community/groups" state={state} active="learn" crumbs={["Northwind Analytics", "Learning & docs", "Discuss the evidence · labelled examples"]} omitMainTable omitTiles>
    <CommunityGroupsBody tiles={boardScreen("community").kv ?? []} label="Discuss the evidence · labelled examples at a glance" />
  </G09HeldPage>;
}
