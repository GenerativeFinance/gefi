import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Shell } from "@/components/m8/shell";
import { RenewableResultView } from "@/components/m8/renewable-result-view";

export const metadata = { title: "Renewable project results — GeFi" };

export default async function RenewableResults({ params }: { params: Promise<{ slug: string }> }) {
  if ((await params).slug !== "renewable-project-modeler") notFound();
  return <Shell active="registry" project="All demo projects" crumbs={["Models", "Renewable Project Modeler", "Recorded results"]}
    axes={[{ icon: "db", label: "Data", value: "Public synthetic fixtures" }, { icon: "cpu", label: "Compute", value: "Recorded outputs" }, { icon: "flag", label: "Environment", value: "Research" }]}>
    <div className="ph"><div><h1>Renewable project results</h1><p>Review modeled energy, signed electricity cash and financing limits against their exact recorded case.</p></div></div>
    <Suspense fallback={<p role="status">Loading renewable evidence selection…</p>}><RenewableResultView /></Suspense>
  </Shell>;
}
