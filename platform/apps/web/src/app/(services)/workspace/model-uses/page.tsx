import { Suspense } from "react";
import { ProjectModelUses } from "@/components/m8/project-model-uses";

export const metadata = { title: "Models in use — GeFi" };

export default function WorkspaceModelUsesPage() {
  return <section className="flex max-w-5xl min-w-0 flex-col gap-6">
    <h1 className="text-3xl font-semibold">Models in use</h1>
    <p className="max-w-3xl text-slate-300">See which model versions a project relies on, for what, and whether the evidence still supports them. A use is one model version for an approved purpose. This is a project record, not proof that a law or rule is met.</p>
    <Suspense fallback={<p>Checking workspace access…</p>}><ProjectModelUses /></Suspense>
  </section>;
}
