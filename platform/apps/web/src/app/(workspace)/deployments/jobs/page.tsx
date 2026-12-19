import Link from "next/link";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { deploymentReturnHref, jobContextHref, jobExampleHref, originDeploymentState, type ContextQuery } from "@/lib/m8/operation-context";
import { JobHistory } from "@/components/m8/job-history";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import {
  jobHistoryExample,
  jobHistoryExamples,
} from "@/lib/m8/job-history-preview";

export const metadata = { title: "Job history preview — GeFi" };
const route = "/deployments/jobs";

export default async function JobHistoryPage({
  searchParams,
}: {
  searchParams: Promise<ContextQuery>;
}) {
  const params = await searchParams;
  const { example } = params;
  const origin = originDeploymentState(params);
  const selectedExample = typeof example === "string" ? example : "retry-running";
  const job = await jobHistoryExample(example);
  return (
    <Shell
      active="deploy"
      crumbs={["Deployments", "Job history preview"]}
      axes={[
        { icon: "db", label: "Data", value: "Synthetic job snapshots" },
        { icon: "cpu", label: "Compute", value: "Offline preview" },
        { icon: "shield", label: "Verification", value: "Fixture only" },
        { icon: "flag", label: "Environment", value: "Research" },
      ]}
    >
      <div className="ph">
        <div>
          <h1>Job history preview</h1>
          <p>
            Synthetic snapshots illustrate the durable job contract. Live job
            history, cancellation and recovery require an authorized service
            connection.
          </p>
        </div>
      </div>
      <nav className="card row" aria-label="Job history examples">
        {Object.entries(jobHistoryExamples).map(([key, label]) => (
          <Link
            className="btn"
            key={key}
            href={jobExampleHref(key, origin ?? undefined)}
            aria-current={
              (example ?? "retry-running") === key ? "page" : undefined
            }
          >
            {label}
          </Link>
        ))}
      </nav>
      {!origin && (params.originDeployment !== undefined || params.originState !== undefined) && <StatePanel title="Deployment navigation origin unavailable" tone="warning">The origin is unknown or conflicting. The selected job below is independent; no deployment relationship was inferred.</StatePanel>}
      {origin && <p>Opened from DEP-009. This navigation origin does not establish that this synthetic job belongs to that deployment.</p>}
      {job ? (
        <JobHistory job={job} />
      ) : (
        <StatePanel
          title="Example unavailable"
          tone="warning"
          action={{ href: route, label: "Open the default example" }}
        >
          Choose an example to see its recorded job state.
        </StatePanel>
      )}
      {job && <nav className="card row" aria-label="Selected job context destinations"><Link className="btn" href={jobContextHref("reviews", selectedExample, origin ?? undefined)}>Review this job’s result prerequisites</Link><Link className="btn" href={jobContextHref("evidence", selectedExample, origin ?? undefined)}>Inspect this job’s evidence context</Link></nav>}
      <Link className="btn" href={origin ? deploymentReturnHref(origin) : "/deployments"}>
        Back to deployments
      </Link>
      <DeveloperViewLinks screens={["submit", "queue"]} />
    </Shell>
  );
}
