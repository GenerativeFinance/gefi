import Link from "next/link";
import { Id } from "@gefi/schemas/domain/common";
import { DatasetRunSelector } from "@/components/m8/dataset-run-selector";
import { DATED_CASE_PARAM, DatedInputCasesView } from "@/components/m8/dated-input-cases-view";

export const metadata = { title: "Run with a dataset snapshot — GeFi" };

export default async function DatasetRunPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams, chosen = query[DATED_CASE_PARAM], linked = Id.safeParse(query.project).data ?? null;
  return <section className="max-w-3xl space-y-6">
    <h1 className="text-3xl font-semibold">Run with a dataset snapshot</h1>
    <p className="text-slate-300">Choose a valuation you have access to, then the exact stored dataset snapshot it should use. Corrections apply only to new runs.</p>
    <p><a className="inline-block py-3 text-cyan-300 underline" href="#dated-input-cases">Recorded test cases of the dated-input rule (invented rows, further down this page)</a></p>
    <DatasetRunSelector linked={linked} />
    <Link className="inline-block py-3 text-cyan-300 underline" href="/workspace/models">Open authorized model history</Link>
    <DatedInputCasesView caseId={typeof chosen === "string" ? chosen : undefined} />
  </section>;
}
