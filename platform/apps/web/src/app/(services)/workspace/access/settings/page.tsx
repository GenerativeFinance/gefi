import { Suspense } from "react";
import { ProjectSettings } from "@/components/m8/project-settings";

export const metadata = { title: "Project name and archive — GeFi" };

export default function ProjectSettingsPage() {
  return (
    <section className="flex max-w-3xl min-w-0 flex-col gap-6">
      <div className="ph"><div>
        <h1>Project name and archive</h1>
        <p>Give a project a name people recognize, or archive a project that is finished.</p>
      </div></div>
      <p className="text-slate-300">
        Owners and administrators of an organization can do both, for a project they have access to. Everyone else can at
        most read the names.
      </p>
      <Suspense fallback={<p>Checking workspace access…</p>}>
        <ProjectSettings />
      </Suspense>
    </section>
  );
}
