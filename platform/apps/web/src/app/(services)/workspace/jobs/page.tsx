import { Suspense } from "react";
import { ProjectJobs } from "@/components/m8/project-jobs";

export const metadata = { title: "Project jobs — GeFi" };

export default function ProjectJobsPage() {
  return (
    <section className="flex max-w-3xl min-w-0 flex-col gap-6">
      <h1 className="text-3xl font-semibold">Project jobs</h1>
      <p className="text-slate-300">
        Calculations that run longer than one request. The address names the project and the job, so you can open the same
        job from another browser.
      </p>
      <Suspense fallback={<p>Reading jobs…</p>}>
        <ProjectJobs />
      </Suspense>
    </section>
  );
}
