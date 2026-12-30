"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import { cashCall } from "@/lib/m8/authorized-cash";
import { explainFunding, gapResponse, gapsResponse, shortlistResponse, STAGE, type Listed, type StoredGap } from "@/lib/m8/funding-records";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { FundingApplication } from "./funding-application";
import { ApplicationForm } from "./funding-application-form";
import { FundingGaps } from "./funding-gaps";
import { GrantShortlist, type Chosen } from "./grant-shortlist";
import { QuestionInbox } from "./project-questions";
import { ServiceProblem } from "./service-problem";
import { addressedRecord, nameRecord, UnlistedProject, useProjectAddress } from "./use-project-address";

export function FundingRecords() { return <Suspense fallback={<p className="sm">Loading…</p>}><Funding /></Suspense>; }
function Funding() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [me, setMe] = useState(""), [error, setError] = useState(""), [asked, setAsked] = useState(0);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); });
    void fetch("/api/workspace/access", { cache: "no-store" }).then(answer => answer.ok ? answer.json() as Promise<{ userId?: unknown }> : null).catch(() => null).then(own => { if (typeof own?.userId === "string") setMe(own.userId); });
  }, [tries]);
  const { remember, unlisted } = useProjectAddress(useMemo(() => projects && projects.map(row => row.id), [projects]), projectId, setProjectId);
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <QuestionInbox onOpen={item => { remember(item.projectId); nameRecord("application", item.subjectId); setProjectId(item.projectId); setAsked(asked + 1); setError(""); }} />
    <section className="card col"><label className="col sm">Project<select className="btn" value={projectId} disabled={!projects} onChange={event => { setProjectId(event.target.value); remember(event.target.value); setError(""); }}>
      <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : error ? "Your projects could not be read" : "No project available to you"}</option>{projects?.map(row => <option key={row.id} value={row.id}>{row.name ?? row.id}</option>)}</select></label></section>
    <div role="alert">{error && <ServiceProblem code={error} explain={explainFunding} onRetry={() => { setError(""); setProjects(null); setTries(tries + 1); }} />}</div>
    {unlisted && !error && <UnlistedProject />}
    {projectId && <ProjectFunding key={`${projectId} ${asked}`} projectId={projectId} me={me} />}
  </div>;
}

function ProjectFunding({ projectId, me }: { projectId: string; me: string }) {
  const base = `/v1/projects/${encodeURIComponent(projectId)}/funding`;
  const [lists, setLists] = useState<{ gaps: z.infer<typeof gapsResponse>["gaps"]; applications: Listed[] } | null>(null), [gap, setGap] = useState<StoredGap | null>(null), [openId, setOpenId] = useState(() => addressedRecord("application")), [opened, setOpened] = useState(0), [chosen, setChosen] = useState<Chosen | null>(null), [error, setError] = useState(""), [message, setMessage] = useState("");
  const shownGap = useRef<string | null>(null);
  useEffect(() => { shownGap.current = gap?.id ?? null; }, [gap]);
  const refresh = useCallback(async () => {
    const id = shownGap.current;
    const [gaps, applications, current] = await Promise.all([cashCall(`${base}/gaps`, gapsResponse), cashCall(`${base}/shortlist`, shortlistResponse), id ? cashCall(`${base}/gaps/${id}`, gapResponse) : null]);
    if (gaps.ok && applications.ok) {
      setLists({ gaps: gaps.data.gaps, applications: applications.data });
      // An open calculation leaves the page once its data may no longer be used or its results lost their approval.
      if (current && !current.ok && shownGap.current === id) { setGap(null); setError(current.error); }
      return;
    }
    // The reader may have lost access, so nothing already shown stays.
    setLists(null); setGap(null); setOpenId(""); setChosen(null); setError(!gaps.ok ? gaps.error : !applications.ok ? applications.error : "");
  }, [base]);
  useEffect(() => { void refresh(); }, [refresh]);
  const show = (id: string) => { setOpenId(id); nameRecord("application", id); };
  const source = gap?.gap.sources.dated;
  return <>
    <div role="alert">{error && <ServiceProblem code={error} explain={explainFunding} onRetry={lists ? undefined : () => { setError(""); void refresh(); }} />}</div>
    <p role="status" className="sm">{message}</p>
    {lists && <>
      <FundingGaps base={base} gaps={lists.gaps} gap={gap} onGap={setGap} onChanged={refresh} onError={code => { setError(code); setMessage(""); }} />
      <GrantShortlist base={base} gap={gap} onError={code => { setError(code); setMessage(""); }} onMessage={setMessage} onLost={() => void refresh()} onPrepare={call => { setChosen(call); document.getElementById("applications")?.scrollIntoView(); }} />
      <section className="card col" aria-labelledby="applications" style={{ minWidth: 0 }}><h2 className="b" id="applications">Applications</h2>
        {lists.applications.length ? <ul className="sm col" aria-label="Applications">{lists.applications.map(row => <li key={row.applicationId}><button type="button" className="btn s wrap" aria-pressed={openId === row.applicationId} onClick={() => { show(row.applicationId); setOpened(opened + 1); setError(""); setMessage(""); void refresh(); }}>{row.applicationId}</button> {STAGE[row.stage] ?? row.stage}</li>)}</ul> : <p className="sm mu">No application yet.</p>}
        {gap && source ? !me ? <p className="sm">Your role cannot start an application here.</p> : <details open={chosen !== null || undefined}><summary className="sm b">Start an application from the open calculation</summary><ApplicationForm key={`${gap.id} ${chosen?.id} ${chosen?.revision}`} start={chosen ?? undefined} base={base} projectId={projectId} me={me} cited={{ raw: gap.raw, sha256: gap.gap.calculationSha256, currency: source.currency, digits: source.minorDigits }} onError={setError}
          onSaved={async saved => { setMessage("Saved as a draft."); show(saved.applicationId); await refresh(); }} /></details> : <p className="sm">Open a calculation above to start an application from it.{chosen ? ` The call ${chosen.id} is chosen.` : ""}</p>}
      </section>
      {openId && <FundingApplication key={`${openId} ${opened}`} base={base} projectId={projectId} applicationId={openId} onChanged={refresh} onError={setError} onMessage={setMessage} />}
    </>}
  </>;
}
