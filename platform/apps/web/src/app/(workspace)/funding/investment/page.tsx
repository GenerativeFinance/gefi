import { G09HeldPage } from "@/components/m8/g09-held-page";
import { stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Investing in a model or bot — GeFi" };

// Design source: G01–G10 specs · G09 S10 (platform/docs/design/g01-g10/g09-decisions.md). Held: decision panel only.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = stateParam(await searchParams);
  return <G09HeldPage screen="invest" path="/funding/investment" state={state} active="funding" crumbs={["Northwind Analytics", "Funding & bounties", "Investing in a model or bot"]} />;
}
