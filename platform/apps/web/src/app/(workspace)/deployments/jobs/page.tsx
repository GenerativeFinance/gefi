import Link from "next/link";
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
  searchParams: Promise<{ example?: string | string[] }>;
}) {
  const { example } = await searchParams;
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
            href={{ pathname: route, query: { example: key } }}
            aria-current={
              (example ?? "retry-running") === key ? "page" : undefined
            }
          >
            {label}
          </Link>
        ))}
      </nav>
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
      <Link className="btn" href="/deployments">
        Back to deployments
      </Link>
    </Shell>
  );
}
