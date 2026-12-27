import { Suspense } from "react";
import { ProjectModelRegistry } from "@/components/m8/project-model-registry";

export const metadata = { title: "Authorized models — GeFi" };

export default function WorkspaceModelsPage() {
  return (
    <section className="flex max-w-3xl min-w-0 flex-col gap-6">
      <h1 className="text-3xl font-semibold">Authorized models</h1>
      <p className="text-slate-300">
        The model versions stored in a project you can open now. The link keeps the project, the version and any saved
        valuation you selected, so reloading reopens them after your access is checked again.
      </p>
      <Suspense fallback={<p>Checking workspace access…</p>}>
        <ProjectModelRegistry />
      </Suspense>
    </section>
  );
}
