import { G09HeldPage } from "@/components/m8/g09-held-page";
import { stateParam } from "@/lib/m8/g09-decisions";
import { LearningCommunity } from "@/components/m8/learning-community";

export const metadata = { title: "Discuss the evidence · labelled examples — GeFi" };

// Design source: G01–G10 specs · G09 S14 (platform/docs/design/g01-g10/g09-decisions.md). Held: decision panel only.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = stateParam(await searchParams);
  return <G09HeldPage screen="community" path="/community/groups" state={state} active="learn" crumbs={["Northwind Analytics", "Learning & docs", "Discuss the evidence · labelled examples"]} omitMainTable>
    <LearningCommunity title="Sample discussion prompts" groupsLink={false} />
  </G09HeldPage>;
}
