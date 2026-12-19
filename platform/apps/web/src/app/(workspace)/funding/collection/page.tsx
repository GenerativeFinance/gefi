import { G09HeldPage } from "@/components/m8/g09-held-page";
import { stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Collecting contributions — GeFi" };

// Design source: G01–G10 specs · G09 S08 (platform/docs/design/g01-g10/g09-decisions.md). Held: decision panel only.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = stateParam(await searchParams);
  return <G09HeldPage screen="settle" path="/funding/collection" state={state} active="funding" crumbs={["Northwind Analytics", "Funding & bounties", "Collecting contributions"]} />;
}
