import Link from "next/link";
import { DatasetRunSelector } from "@/components/m8/dataset-run-selector";

export const metadata = { title: "Authorized dataset selection — GeFi" };

export default function DatasetRunPage() {
  return <section className="max-w-3xl space-y-6">
    <h1 className="text-3xl font-semibold">Run with a dataset snapshot</h1>
    <p className="text-slate-300">Choose an authorized valuation, then an exact provider-enrolled snapshot. Corrections apply only to new runs.</p>
    <DatasetRunSelector />
    <Link className="text-cyan-300 underline" href="/workspace/models">Open authorized model history</Link>
  </section>;
}
