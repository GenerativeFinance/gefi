"use client";
import Link from "next/link";
import { MODELS } from "@/lib/m8/model-workspace";
import { DATASETS } from "@/lib/m8/data-workspace";
import { useWorkspace } from "./workspace-provider";
export function WorkspaceOverview() {
  const { runs, datasets, moduleDrafts } = useWorkspace();
  return (
    <section className="col" aria-label="Typed workspace overview">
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
      <div className="row">
        <Link className="btn p" href="/models">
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
