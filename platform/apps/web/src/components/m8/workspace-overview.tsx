"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MODELS } from "@/lib/m8/model-workspace";
import { PROJECT } from "@/lib/m8/fixtures";
import { DATASETS } from "@/lib/m8/data-workspace";
import { LOCAL_RUN_MARKER, OFFLINE_HOME, homeStart, reloadedText, resumeResult } from "@/lib/m8/home-start";
import { useBrowserOffline } from "@/components/site/use-browser-offline";
import { useWorkspace } from "./workspace-provider";
import { HomeAccessCard } from "./home-access-card";
export function WorkspaceOverview() {
  const { runs, datasets, moduleDrafts } = useWorkspace();
  // #95: lead with the user's next task, not with fixture counts. Only runs made in this browser tab can be resumed.
  const resume = runs.filter((run) => run.origin === "local_session").at(-1);
  const offline = useBrowserOffline();
  // G01-S09 after reload: only the run ID was kept for this tab. Read once after hydration, then forgotten.
  const [cleared, setCleared] = useState<string | null>(null);
  const hasLocalRun = Boolean(resume);
  useEffect(() => {
    if (hasLocalRun) return;
    let marked: string | null = null;
    try {
      marked = sessionStorage.getItem(LOCAL_RUN_MARKER);
      sessionStorage.removeItem(LOCAL_RUN_MARKER);
    } catch {
      return;
    }
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const start = homeStart({ hasLocalRun, reloaded: navigation?.type === "reload", markedRunId: marked });
    if (start.kind === "reloaded") setCleared(start.runId);
  }, [hasLocalRun]);
  const result = resume ? resumeResult(resume) : null;
  // One polite status, always present so the change is announced; the primary action stays "Resume this run".
  const offlineNote = <p className={offline ? "sm call wa" : "sr-only"} role="status">{offline ? OFFLINE_HOME : ""}</p>;
  return (
    <section className="col" aria-label="Typed workspace overview">
      <div className="g2" data-testid="overview-start">
        <section className="card col" aria-labelledby="h-continue">
          {resume ? (
            <>
              <h2 id="h-continue">Resume analysis</h2>
              <dl className="kvs">
                <dt>Project</dt><dd>{PROJECT.id} · {PROJECT.name} · local sample</dd>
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
                <dt>Result</dt>
                <dd data-testid="resume-result">
                  Runway {result!.runway} · first month below zero: {result!.firstNegative} · closing cash {result!.end}: {result!.closing}
                </dd>
              </dl>
              {offlineNote}
              <p className="sm mu">
                Kept in this browser tab only. It is lost on reload and is not
                a saved project result.
              </p>
              <Link className="btn p wrap" href={`/models/builder?model=MDL-0007&source=demo&run=${encodeURIComponent(resume.id)}`}>
                Resume this run
              </Link>
            </>
          ) : cleared ? (
            <>
              <h2 id="h-continue">Your local run was cleared by the reload</h2>
              <p>{reloadedText(cleared)}</p>
              {offlineNote}
              <Link className="btn p" href="/models/builder?source=demo&model=MDL-0007">
                Open the local sample
              </Link>
            </>
          ) : (
            <>
              <h2 id="h-continue">Start with the local sample</h2>
              <p>
                No analysis has been run in this browser tab yet. The sample
                runs the Atlas cash-flow model on demo assumptions in your
                browser; nothing is sent or saved.
              </p>
              {offlineNote}
              <Link
                className="btn p"
                href="/models/builder?source=demo&model=MDL-0007"
              >
                Open the local sample
              </Link>
            </>
          )}
        </section>
        <HomeAccessCard offline={offline} />
      </div>
      <section className="card col" id="h-attn" aria-labelledby="attention-title"><h2 id="attention-title" className="b">Attention and current access</h2><p className="sm">Live failed runs, assigned reviews, expiring permissions and incidents have not been loaded here. These are unavailable service views, not zero counts or fabricated alerts.</p><p className="sm">After choosing a permitted project, the access reader offers the supported cash-run review entry. That route rechecks access independently. A demo perspective does not authenticate you.</p><Link href="/workspace/access">Inspect current identity and project grants</Link></section>
      <details className="card col"><summary>First-use route map and recovery guidance</summary><ol className="col sm"><li><Link href="/workspace/access">Projects → current service identity and grants</Link>. If signed out, use your organization’s sign-in route and recheck; no working sign-in is fabricated here.</li><li><Link href="/models/builder?model=MDL-0007&source=demo">Local sample → MDL-0007 v1.3</Link>. Edit assumptions and calculate a browser-local result.</li><li>Home → Resume analysis → exact run; or choose its builder/reviewer link below. Reload clears local runs and offers the sample recovery entry.</li></ol><dl className="kvs sm"><dt>No organization / missing profile</dt><dd>Planned account recovery: ask the organization administrator to establish membership or complete the required profile. The current grant API does not return these distinct causes, so no diagnosis is inferred.</dd><dt>Wrong project / no grant</dt><dd>Recheck current grants; select only a returned project ID. No preferred name is invented from an ID.</dd><dt>Invitation expired</dt><dd>Planned membership recovery: ask the project owner for a new invitation, then recheck access. A local draft cannot renew a grant.</dd><dt>Service unavailable</dt><dd>Keep local work separate, then use Check access again. A failed check never falls back to a fixture permission.</dd></dl><p className="xs mu">These account-recovery descriptions are guidance, not new account services or observed owner-API states. Specialist operations remain in the workspace navigation.</p></details>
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
              <Link className="run-id" href={`/models/builder?model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`}>
                {run.id} · {run.scenario}
              </Link>{" "}
              · {run.modelId} v{run.modelVersion} · {run.assumptionVersion} ·{" "}
              {run.origin.replaceAll("_", " ")} · <Link href={`/reviews?model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`}>Review this exact run</Link>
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
