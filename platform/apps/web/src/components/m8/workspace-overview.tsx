"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MODELS } from "@/lib/m8/model-workspace";
import { PROJECT } from "@/lib/m8/fixtures";
import { DATASETS } from "@/lib/m8/data-workspace";
import { LOCAL_RUN_MARKER, OFFLINE_HOME, homeStart, reloadedText, resumeResultText } from "@/lib/m8/home-start";
import { runName } from "@/lib/m8/run-name";
import { PERSONAL_HREF } from "@/lib/site/public-entry";
import { useBrowserOffline } from "@/components/site/use-browser-offline";
import { useWorkspace } from "./workspace-provider";
import { HomeAccessCard } from "./home-access-card";
import { RunId } from "./run-label";

const PLACES = [
  { href: "/models", name: "Models", text: "See the models and which one you can run" },
  { href: "/data", name: "Data", text: "Browse the synthetic datasets" },
  { href: "/evaluation", name: "Tests", text: "See what was checked for a result" },
  { href: "/reports", name: "Reports", text: "Build a report from a run" },
  { href: PERSONAL_HREF, name: "My workspace · Only you", text: "Save your runs and build reports from them, where this site offers it. Needs sign-in" },
];

/** The workspace style tells a link by colour alone; a link inside a sentence is also underlined. */
const inSentence = { textDecoration: "underline" } as const;

export function WorkspaceOverview() {
  const { runs, datasets, moduleDrafts } = useWorkspace();
  // #95: lead with the user's next task, not with fixture counts. Only runs made in this browser tab can be resumed.
  const local = runs.filter((run) => run.origin === "local_session").reverse();
  const resume = local.at(0);
  // Runs made in this tab come first, newest first; the sample runs follow. A run goes by its changed inputs, as on the
  // other pages. Runs with the same name also get their number.
  const names = local.map((run) => runName(run));
  const listed = [
    ...local.map((run, index) => ({ run, name: names.filter((name) => name === names[index]).length > 1 ? `${names[index]} · run ${local.length - index}` : names[index] })),
    ...runs.filter((run) => run.origin !== "local_session").map((run) => ({ run, name: run.scenario })),
  ];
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
  // One polite status, always present so the change is announced; the primary action stays "Resume this run".
  const offlineNote = <p className={offline ? "sm call wa" : "sr-only"} role="status">{offline ? OFFLINE_HOME : ""}</p>;
  return (
    <section className="col" style={{ gap: 20 }} aria-label="Typed workspace overview">
      <div className="g2" data-testid="overview-start">
        <section className="card col" aria-labelledby="h-continue">
          {resume ? (
            <>
              <h2 id="h-continue" className="b">Resume analysis</h2>
              <dl className="kvs">
                <dt>Result</dt>
                <dd data-testid="resume-result">{resumeResultText(resume)}</dd>
                <dt>Project</dt><dd>{PROJECT.id} · {PROJECT.name} · local sample</dd>
                <dt>Run</dt>
                <dd>
                  <b>{listed[0].name}</b> <RunId run={resume} />
                </dd>
                <dt>Model version</dt>
                <dd>
                  {resume.modelId} v{resume.modelVersion}
                </dd>
                <dt>Assumptions</dt>
                <dd>{resume.assumptionVersion}</dd>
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
              <h2 id="h-continue" className="b">Your local run was cleared by the reload</h2>
              <p>{reloadedText(cleared)}</p>
              {offlineNote}
              <Link className="btn p" href="/models/builder?source=demo&model=MDL-0007">
                Open the local sample
              </Link>
            </>
          ) : (
            <>
              <h2 id="h-continue" className="b">Start with the local sample</h2>
              <p>
                See how long cash lasts in the fictional Atlas plan. Change an
                assumption and calculate again. It runs in your browser;
                nothing is sent or saved.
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
      <nav className="col" aria-labelledby="h-places">
        <h2 id="h-places" className="b">Go to</h2>
        <ul className="g5" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {PLACES.map((place) => (
            <li key={place.href}>
              <Link className="btn market-card" style={{ height: "100%", justifyContent: "flex-start" }} href={place.href}>
                <b>{place.name}</b>
                <span className="sm mu">{place.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <section className="card col" aria-labelledby="h-runs">
        <h2 id="h-runs" className="b">Runs you can open</h2>
        <ul className="col" style={{ listStyle: "none", margin: 0, padding: 0, gap: 16 }}>
          {listed.map(({ run, name }) => {
            const query = `model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`;
            return (
              <li key={run.id} className="row" style={{ alignItems: "flex-start", justifyContent: "space-between", gap: "8px 24px" }}>
                <div style={{ flex: "1 1 420px", minWidth: 0 }}>
                  <p>
                    <b>{name}</b>{" "}
                    <span className="chip" style={{ fontSize: 12 }}>{run.origin === "local_session" ? "In this tab · unsaved" : run.origin.replaceAll("_", " ")}</span>
                  </p>
                  <p>{resumeResultText(run)}</p>
                  <details>
                    <summary style={{ padding: "12px 0" }}>Details<span className="sr-only"> of {name}</span></summary>
                    <dl className="kvs">
                      <dt>Run</dt><dd className="run-id">{run.id}</dd>
                      <dt>Model version</dt><dd>{run.modelId} v{run.modelVersion}</dd>
                      <dt>Assumptions</dt><dd>{run.assumptionVersion}</dd>
                    </dl>
                  </details>
                </div>
                <div className="row">
                  <Link className="btn" style={{ minHeight: 44 }} href={`/models/builder?${query}`}>
                    Open<span className="sr-only"> {name}</span>
                  </Link>
                  <Link className="btn" style={{ minHeight: 44 }} href={`/reports?${query}`}>
                    Build a report<span className="sr-only"> from {name}</span>
                  </Link>
                  <Link className="btn" style={{ minHeight: 44 }} href={`/reviews?${query}`}>
                    Review<span className="sr-only"> {name}</span>
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mu">
          Not available yet: editing a model’s formulas, real review queues, membership checks and creating a saved
          project. A run made in this tab is lost when you reload.
        </p>
      </section>
      <details className="card col" data-testid="overview-counts">
        <summary>Sample record counts</summary>
        <div className="g4">
        {[
          ["Demo models", MODELS.length],
          ["Dataset versions and drafts", DATASETS.length + datasets.length],
          ["Sample runs and runs in this tab", runs.length],
          ["Drafts not submitted", moduleDrafts.length],
        ].map(([label, count]) => (
          <div className="kpi" key={label}>
            <div className="kl">{label}</div>
            <div className="kv">{count}</div>
          </div>
        ))}
        </div>
        <p className="sm mu">
          Counted from the demo records and this browser tab. These are not real
          users, active permissions, recorded approvals or running jobs.
        </p>
      </details>
      <details className="card col">
        <summary>Where to go next</summary>
        <div className="col" style={{ gap: 12 }}>
        <ol className="col list-decimal pl-5">
          <li><Link style={inSentence} href="/models/builder?model=MDL-0007&source=demo">Run the sample model</Link>. Change an assumption and calculate. The result stays in this browser tab.</li>
          <li><Link style={inSentence} href="/learn?guide=runway">Follow the financial guide</Link>. It explains how to read a runway result.</li>
          <li>Come back to your run. Home shows it under “Resume analysis” until you reload or close the tab.</li>
          <li><Link style={inSentence} href="/workspace/access">Open your organization’s projects</Link>. Sign in first, then choose one of the projects listed for you. Your organization’s own sign-in page is not connected yet.</li>
        </ol>
        <h3 className="b">If something is missing</h3>
        <ul className="col list-disc pl-5">
          <li><b>No organization, or an incomplete profile.</b> Ask your organization’s administrator to add you or to complete your profile. GeFi cannot tell you yet which of the two is the cause.</li>
          <li><b>A project is not listed.</b> Check your access again and choose only from the projects listed for you.</li>
          <li><b>Your invitation has expired.</b> Ask the project owner for a new one, then check your access again. A draft in this tab does not give you access.</li>
          <li><b>The service does not answer.</b> Your work in this tab is kept. Choose “Check access again”. Demo access is never shown in place of yours.</li>
        </ul>
        <p className="mu">This is guidance only. GeFi cannot recover an account or renew an invitation for you yet.</p>
        </div>
      </details>
      <section className="card col" id="h-attn" aria-labelledby="attention-title">
        <h2 id="attention-title" className="b">What needs your attention</h2>
        <p>
          Failed runs, reviews assigned to you, permissions about to expire and incidents are not loaded on this page.
          That does not mean there are none.
        </p>
        <p>
          Once you open one of your organization’s projects, you can review its cash runs. Each page checks your access
          again; a demo perspective does not sign you in.
        </p>
        <div className="row">
          <Link className="btn wrap" style={{ minHeight: 44 }} href="/workspace/access">See which projects you can open</Link>
          <Link className="btn wrap" style={{ minHeight: 44 }} href="/integration-review">See what is connected and what is not</Link>
        </div>
      </section>
    </section>
  );
}
