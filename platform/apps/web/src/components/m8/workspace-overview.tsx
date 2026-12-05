"use client";
import Link from "next/link";
import { MODELS } from "@/lib/m8/model-workspace";
import { DATASETS } from "@/lib/m8/data-workspace";
import { useWorkspace } from "./workspace-provider";
export function WorkspaceOverview() {
  const { runs, datasets, moduleDrafts } = useWorkspace();
  // #95: lead with the user's next task, not with fixture counts. Only runs made in this browser tab can be resumed.
  const resume = runs.filter((run) => run.origin === "local_session").at(-1);
  return (
    <section className="col" aria-label="Typed workspace overview">
      <div className="g2" data-testid="overview-start">
        <section className="card col" aria-labelledby="h-continue">
          {resume ? (
            <>
              <h2 id="h-continue">Resume analysis</h2>
              <dl className="kvs">
                <dt>Run</dt>
                <dd>
                  <code>{resume.id}</code> · {resume.scenario}
                </dd>
                <dt>Model version</dt>
                <dd>
                  {resume.modelId} v{resume.modelVersion}
                </dd>
                <dt>Assumptions</dt>
                <dd>{resume.assumptionVersion}</dd>
              </dl>
              <p className="sm mu">
                Kept in this browser tab only. It is lost on reload and is not
                a saved project result.
              </p>
              <Link className="btn p" href={`/models/builder?run=${resume.id}`}>
                Resume this run
              </Link>
            </>
          ) : (
            <>
              <h2 id="h-continue">Start with the local sample</h2>
              <p>
                No analysis has been run in this browser tab yet. The sample
                runs the Atlas cash-flow model on fixture assumptions in your
                browser; nothing is sent or saved.
              </p>
              <Link
                className="btn p"
                href="/models/builder?source=demo&model=MDL-0007"
              >
                Open the local sample
              </Link>
            </>
          )}
        </section>
        <section className="card col" aria-labelledby="h-permitted">
          <h2 id="h-permitted">Open a permitted project</h2>
          <p>
            Real projects come from your organization&apos;s grants. Checking
            them needs a signed-in session; the demo view selector above does
            not grant access.
          </p>
          <Link className="btn" href="/workspace/access">
            Check project access
          </Link>
        </section>
      </div>
      <details className="card col" data-testid="overview-counts">
        <summary>Sample record counts</summary>
        <div className="g4">
        {[
          ["Demo model descriptors", MODELS.length],
          [
            "Dataset versions / metadata drafts",
            DATASETS.length + datasets.length,
          ],
          ["Fixture / local run snapshots", runs.length],
          ["Unsubmitted module drafts", moduleDrafts.length],
        ].map(([label, count]) => (
          <div className="kpi" key={label}>
            <div className="kl">{label}</div>
            <div className="kv">{count}</div>
          </div>
        ))}
        </div>
        <p className="sm mu">
          Derived from the shared typed records and this browser session. Counts
          are not real users, active entitlements, recorded approvals or backend
          jobs.
        </p>
      </details>
      <div className="row">
        <Link className="btn" href="/models">
          Open model registry
        </Link>
        <Link className="btn" href="/learn?guide=runway">
          Follow the financial guide
        </Link>
        <Link className="btn" href="/integration-review">
          Inspect integration status
        </Link>
      </div>
      <section className="card col">
        <h2 className="b">Available run snapshots</h2>
        <ul>
          {runs.map((run) => (
            <li key={run.id}>
              <Link href={`/models/builder?run=${run.id}`}>
                {run.id} · {run.scenario}
              </Link>{" "}
              · {run.modelId} v{run.modelVersion} · {run.assumptionVersion} ·{" "}
              {run.origin.replaceAll("_", " ")}
            </li>
          ))}
        </ul>
        <p className="sm mu">
          Model formula editing, real review queues, membership checks and
          persisted project creation remain unavailable. Local snapshots reset
          on reload.
        </p>
      </section>
    </section>
  );
}
