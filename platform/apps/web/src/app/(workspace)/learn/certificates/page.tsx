import { G09HeldPage } from "@/components/m8/g09-held-page";
import { stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Assessments and certificates — GeFi" };

// Design source: G01–G10 specs · G09 S13 (platform/docs/design/g01-g10/g09-decisions.md). Held: decision panel only.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = stateParam(await searchParams);
  return <G09HeldPage screen="certs" path="/learn/certificates" state={state} active="learn" crumbs={["Northwind Analytics", "Learning & docs", "Assessments and certificates"]} />;
}
