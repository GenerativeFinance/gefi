import Link from "next/link";
import { DatasetRunSelector } from "@/components/m8/dataset-run-selector";
import { DATED_CASE_PARAM, DatedInputCasesView } from "@/components/m8/dated-input-cases-view";

export const metadata = { title: "Authorized dataset selection — GeFi" };

export default async function DatasetRunPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const chosen = (await searchParams)[DATED_CASE_PARAM];
  return <section className="max-w-3xl space-y-6">
    <h1 className="text-3xl font-semibold">Run with a dataset snapshot</h1>
    <p className="text-slate-300">Choose an authorized valuation, then an exact provider-enrolled snapshot. Corrections apply only to new runs.</p>
    <p><a className="inline-block py-3 text-cyan-300 underline" href="#dated-input-cases">Recorded test cases of the dated-input rule (invented rows, further down this page)</a></p>
    <DatasetRunSelector />
    <Link className="inline-block py-3 text-cyan-300 underline" href="/workspace/models">Open authorized model history</Link>
    <DatedInputCasesView caseId={typeof chosen === "string" ? chosen : undefined} />
  </section>;
}
