import { Suspense } from "react";
import Link from "next/link";
import { ProjectModelRegistry } from "@/components/m8/project-model-registry";

export const metadata = { title: "Authorized models — GeFi" };

export default function WorkspaceModelsPage() {
  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-3xl font-semibold">Authorized models</h1>
      <p className="text-slate-300">
        The model versions stored in a project you are currently granted, read from the owner API. The link keeps the
        project, version and any selected saved valuation, so reloading reopens them after your access is checked again.
      </p>
      <Suspense fallback={<p>Checking workspace access…</p>}>
        <ProjectModelRegistry />
      </Suspense>
      <Link className="text-cyan-300 underline" href="/workspace/access">Review workspace access</Link>
    </section>
  );
}
