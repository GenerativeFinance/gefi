"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Scope } from "@gefi/schemas/domain/common";
import {
  DATA_OUTPUT_WORDS, DATA_OUTPUTS, DATA_USE_WORDS, DATA_USES,
  datasetHistoryLink, datasetRunVersions, exportDatasetRunProvenance, inputValuationDate, prepareDatasetRun, readDatasetRunAccess, readDatasetRunModels,
  readRunDatasets, readRunSnapshots, readRunSnapshotUse, readSnapshotUseDecision, runSelectionBlock, snapshotAvailability, snapshotTiming, submitDatasetRun,
  type DataOutputName, type DataUseName, type RunContext, type RunSubmission, type SnapshotUse, type SnapshotUseDecision,
} from "@/lib/m8/dataset-run-selection";
import { datasetRunMessage as message, snapshotTimingWords, answerWords, askFailureWords } from "@/lib/m8/dataset-run-selection-messages";
import type { Outcome } from "@/lib/m8/project-model-registry";
import { readProjectModelVersion, readProjectRegistry } from "@/lib/m8/project-model-registry";
import { useProjectLabels } from "./use-project-names";
import { NO_ANSWER, SIGNED_OUT, SIGN_IN_OPTIONS, serviceAnswer } from "@/lib/m8/service-state-copy";

const field = "min-h-11 rounded border border-slate-500 bg-slate-900 px-3 py-2 text-slate-100";
const button = field + " hover:border-cyan-300 disabled:opacity-50";
const section = "space-y-3 rounded border border-slate-700 p-4";
const link = "break-all text-cyan-300 underline";

function useRead<T>(load: (signal: AbortSignal) => Promise<Outcome<T>>) {
  const [state, set] = useState<Outcome<T> | null>(null);
  const pending = useRef<AbortController>(null);
  const refresh = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    set(null);
    void load(controller.signal).then((value) => {
      if (!controller.signal.aborted) set(value);
    }).catch(() => {
      if (!controller.signal.aborted) set({ kind: "unavailable", status: null });
    });
  }, [load]);
  useEffect(() => {
    refresh();
    return () => pending.current?.abort();
  }, [refresh]);
  return { state, refresh };
}

function Select({ label, value, choose, children }: {
  label: string; value: string; choose: (value: string) => void; children: ReactNode;
}) {
  return <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
    {label}
    <select className={field + " w-full min-w-0"} value={value} onChange={(event) => choose(event.target.value)}>
      <option value="">Choose {label.toLowerCase()}</option>
      {children}
    </select>
  </label>;
}

/** "Try again" goes away while the answer is awaited, so it leaves the focus on this place: the next Tab goes on from here. */
function ReadState({ state, refresh }: { state: Outcome<unknown> | null; refresh: () => void }) {
  const place = useRef<HTMLDivElement>(null);
  return <div ref={place} tabIndex={-1} className={state?.kind === "ok" ? "sr-only" : undefined}>
    <ReadMessage state={state} refresh={() => { place.current?.focus(); refresh(); }} />
  </div>;
}

/** A failed read, with a way on. Asking again cannot sign anyone in, so a signed-out reader gets the ways to sign in instead. */
function ReadMessage({ state, refresh }: { state: Outcome<unknown> | null; refresh: () => void }) {
  if (!state) return <p role="status">Reading from the service…</p>;
  if (state.kind === "ok") return null;
  const signedOut = state.kind === "signed_out";
  const [title, text] = signedOut ? [SIGNED_OUT.title, SIGNED_OUT.text]
    : state.kind === "unavailable" ? [NO_ANSWER.title, NO_ANSWER.readText] : ["", message(state.kind)];
  return <div className={section}>
    <div role="status">
      {title && <p className="font-semibold">{title}</p>}
      <p>{text}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {signedOut ? <Link className={button + " inline-flex items-center"} href={SIGN_IN_OPTIONS.href}>{SIGN_IN_OPTIONS.label}</Link>
        : <button className={button} type="button" onClick={refresh}>Try again</button>}
      <Link className={button + " inline-flex items-center"} href="/data">Back to Data</Link>
    </div>
    <details className="text-sm">
      <summary className="min-h-11 w-fit cursor-pointer py-3">Details</summary>
      <p>{serviceAnswer(state.status)}</p>
    </details>
  </div>;
}

/** `linked` is the project that the address names. The address keeps each later choice, so a reload or a link opens it again. */
export function DatasetRunSelector({ linked = null }: { linked?: string | null }) {
  const access = useRead(readDatasetRunAccess);
  const [project, setProject] = useState(linked ?? "");
  const selectProject = useCallback((id: string) => {
    setProject(id);
    const address = new URL(window.location.href);
    if (id) address.searchParams.set("project", id); else address.searchParams.delete("project");
    window.history.replaceState(null, "", address);
  }, []);
  const data = access.state?.kind === "ok" ? access.state.data : undefined;
  const scope = useMemo(() => data?.projectIds.includes(project)
    ? { tenantId: data.organizationId, projectId: project }
    : null, [data, project]);
  const labels = useProjectLabels(data?.projectIds);
  return <div className="space-y-4">
    <ReadState {...access} />
    {data && <section className={section} aria-label="Project access">
      {data.projectIds.length ? <Select label="Project" value={scope ? project : ""} choose={selectProject}>
        {data.projectIds.map(id => <option key={id} value={id}>{labels.label(id)}</option>)}
      </Select> : <p>No projects are currently available to this session.</p>}
      {project && !scope && <p role="status" className="break-words">You cannot open project {project} now. Choose another one.</p>}
      <button className={button} type="button" onClick={() => { selectProject(""); access.refresh(); }}>Recheck workspace access</button>
    </section>}
    {scope && data && <ProjectSelection key={JSON.stringify([scope, data.userId])} scope={scope}
      recheckAccess={() => { selectProject(""); access.refresh(); }} />}
  </div>;
}

function ProjectSelection({ scope, recheckAccess }: { scope: Scope; recheckAccess: () => void }) {
  const registry = useRead(useCallback(signal => readProjectRegistry(scope.projectId, signal), [scope]));
  const models = useRead(useCallback(signal => readDatasetRunModels(scope, signal), [scope]));
  const [version, setVersion] = useState("");
  const [model, setModel] = useState("");
  const [saved, setSaved] = useState<{ run: RunSubmission; href: string }[]>([]);
  const versions = registry.state?.kind === "ok" ? registry.state.data.versions.filter(value => datasetRunVersions.has(value.id)) : [];
  const workspaceModels = models.state?.kind === "ok" ? models.state.data : [];
  const selectedVersion = versions.find(row => row.id === version);
  const selectedModel = workspaceModels.find(row => row.id === model);
  const context = selectedVersion && selectedModel ? {
    scope, versionId: version, definitionId: selectedVersion.definitionId, modelId: model, modelVersion: selectedModel.version,
  } : null;
  return <div className="space-y-4">
    <section className={section} aria-label="New valuation context">
      <ReadState {...registry} />
      {registry.state?.kind === "ok" && (versions.length
        ? <Select label="Registry version" value={version} choose={setVersion}>
          {versions.map(row => <option key={row.id} value={row.id}>{row.id}</option>)}
        </Select> : <p>No supported valuation registry versions are available in this project.</p>)}
      <ReadState {...models} />
      {models.state?.kind === "ok" && (workspaceModels.length
        ? <Select label="Workspace model" value={model} choose={setModel}>
          {workspaceModels.map(row => <option key={row.id} value={row.id}>{row.name} · revision {row.version}</option>)}
        </Select> : <p>No workspace models are available in this project.</p>)}
    </section>
    {context && <DatasetChoice key={`${version}/${model}/${context.modelVersion}`}
      context={context}
      onSaved={(result) => {
        const row = { run: result, href: datasetHistoryLink(context, result.runId) };
        setSaved(before => [row, ...before.filter(item => item.run.runId !== result.runId)].slice(0, 10));
      }} recheckAccess={recheckAccess} />}
    {saved.length > 0 && <section aria-label="Runs recorded in this workspace visit" className={section}>
      <h2 className="font-semibold">Runs recorded in this visit</h2>
      <ul className="space-y-2">
        {saved.map(({ run, href }) => <li key={run.runId}>
          <Link className={link} href={href}>Open run {run.runId}</Link>
          <p>Snapshot used <code className="break-all">{run.result.dataVersions[0]}</code> · {run.result.wire.status}</p>
          {run.receipt && <ProvenanceDownload run={run} />}
        </li>)}
      </ul>
    </section>}
  </div>;
}

function ProvenanceDownload({ run }: { run: RunSubmission }) {
  const pending = useRef<AbortController>(null);
  const [state, setState] = useState<{ status: "idle" | "checking" | "downloaded" } | { status: "failed"; code: string }>({ status: "idle" });
  useEffect(() => () => pending.current?.abort(), []);

  async function download() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState({ status: "checking" });
    try {
      const result = await exportDatasetRunProvenance(run, controller.signal);
      if (controller.signal.aborted) return;
      if ("error" in result) {
        setState({ status: "failed", code: result.error });
        return;
      }
      const url = URL.createObjectURL(new Blob([result.json], { type: "application/json" }));
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = result.filename;
        anchor.click();
        setState({ status: "downloaded" });
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      if (!controller.signal.aborted) setState({ status: "failed", code: "unavailable" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return <div>
    <button className={button} type="button" disabled={state.status === "checking"} onClick={download}>
      Download dataset provenance
    </button>
    <p role="status" aria-live="polite">{state.status === "checking" ? "Checking current export access…"
      : state.status === "downloaded" ? "Dataset provenance downloaded."
      : state.status === "failed" ? message(state.code) : null}</p>
  </div>;
}

type RunActions = { context: RunContext; onSaved: (run: RunSubmission) => void; recheckAccess: () => void };

function DatasetChoice({ context, onSaved, recheckAccess }: RunActions) {
  const { scope, versionId, definitionId } = context;
  const execution = useRead(useCallback(signal => readProjectModelVersion(scope.projectId, versionId, signal), [scope, versionId]));
  const [cursor, setCursor] = useState<string | null>(null);
  const datasets = useRead(useCallback(signal => readRunDatasets(scope, cursor, signal), [scope, cursor]));
  const [datasetId, selectDataset] = useState("");
  const result = execution.state?.kind === "ok" && execution.state.data.version.definitionId === definitionId
    && execution.state.data.execution;
  const active = Boolean(result && result.status === "available");
  const page = datasets.state?.kind === "ok" ? datasets.state.data : null;
  const selected = page?.datasets.find(item => item.id === datasetId);
  return <section aria-label="Dataset selection for new work" className={section}>
    <h2 className="font-semibold">Snapshot for new work</h2>
    <ReadState {...execution} />
    {execution.state?.kind === "ok" && !active && <div className="space-y-2">
      <p role="status">
        New valuation execution is unavailable. {result && result.status === "blocked" ? message(result.reason) : "No matching active runtime was reported."}
      </p>
      <p>You can still read snapshots and their recorded policy here. No run can be submitted from this page until the owner service reports execution as available.</p>
      <Link className={link + " inline-block py-3"} href={datasetHistoryLink(context)}>Open this version’s activations and execution decision in model history</Link>
    </div>}
    <ReadState {...datasets} />
    {page && <>
      {page.datasets.length ? <Select label="Dataset" value={selected ? datasetId : ""} choose={selectDataset}>
        {page.datasets.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}
      </Select> : <p>No dataset metadata is available on this page.</p>}
      <PageActions cursor={cursor} next={page.next} select={value => { selectDataset(""); setCursor(value); }} />
    </>}
    {selected && <SnapshotChoice key={selected.id} datasetId={selected.id} context={context} active={active}
      onSaved={onSaved} recheckAccess={recheckAccess} />}
  </section>;
}

function PageActions({ cursor, next, select }: { cursor: string | null; next: string | null; select: (after: string | null) => void }) {
  return <div className="flex flex-wrap gap-2">
    {cursor && <button type="button" className={button} onClick={() => select(null)}>Back to first page</button>}
    {next && <button type="button" className={button} onClick={() => select(next)}>Next page</button>}
  </div>;
}

function SnapshotChoice({ datasetId, context, active, onSaved, recheckAccess }: RunActions & { datasetId: string; active: boolean }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, selectSnapshot] = useState("");
  const { scope } = context;
  const [precheck, setPrecheck] = useState("");
  // The device clock is read once, when this page of snapshots is read. It is a hint only; the owner service uses its own clock.
  const snapshots = useRead(useCallback(async (signal: AbortSignal) => {
    const response = await readRunSnapshots(scope, datasetId, cursor, signal);
    return response.kind === "ok" ? { kind: "ok" as const, data: { ...response.data, readAt: new Date() } } : response;
  }, [scope, datasetId, cursor]));
  const page = snapshots.state?.kind === "ok" ? snapshots.state.data : null;
  const snapshot = page?.snapshots.find(item => item.id === selected);
  const precheckDate = /^\d{4}-\d{2}-\d{2}$/.test(precheck) ? precheck : null;
  return <div className="space-y-3">
    <ReadState {...snapshots} />
    {page && <>
      <p>Provider <code>{page.dataset.providerId}</code> · {page.dataset.storageBoundary === "tenant" ? "Tenant-managed records" : "Participant-local records"}</p>
      {page.snapshots.length ? <Select label="Snapshot" value={snapshot?.id ?? ""} choose={selectSnapshot}>
        {page.snapshots.map(item => <option key={item.id} value={item.id}>
          {item.id} · {item.asOf}{item.parentSnapshotId ? ` · corrects ${item.parentSnapshotId}` : ""}
        </option>)}
      </Select> : <p>No snapshots are available on this page.</p>}
      <PageActions cursor={cursor} next={page.next} select={value => { selectSnapshot(""); setCursor(value); }} />
      {page.snapshots.length > 0 && <section className="space-y-2" aria-label="Snapshots on this page and the valuation date">
        <h3 className="font-semibold">Which snapshots were available by a date</h3>
        <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
          Valuation date to pre-check (UTC)
          <input type="date" className={field + " w-full min-w-0"} value={precheck} onChange={event => setPrecheck(event.target.value)}
            aria-describedby="dataset-precheck-note" />
        </label>
        <p id="dataset-precheck-note">This date only fills the list below. It is not submitted and changes nothing: a run uses the valuationDate inside the typed input, and the owner service decides when the run is submitted.</p>
        <ul className="space-y-2">
          {snapshotAvailability(page.snapshots, precheckDate, page.readAt).map(row => <li key={row.id} className="break-words">
            <code className="break-all">{row.id}</code> · as of {row.asOf}. {snapshotTimingWords(row.timing, precheckDate)}
            {row.corrects && <> Corrects <code className="break-all">{row.corrects}</code>.</>}
            {row.correctedBy.map(later => <span key={later.id}> Corrected later by <code className="break-all">{later.id}</code> (as of {later.asOf}). This original stays selectable: a correction does not replace it.</span>)}
          </li>)}
        </ul>
        <p>Only the {page.snapshots.length === 1 ? "one snapshot" : `${page.snapshots.length} snapshots`} loaded on this page {page.snapshots.length === 1 ? "is" : "are"} compared (up to 50 a page). A correction held on another page is not shown here.</p>
      </section>}
    </>}
    {snapshot && <SnapshotDetails key={snapshot.id} snapshotId={snapshot.id} datasetId={datasetId} precheckDate={precheckDate}
      context={context} active={active} onSaved={onSaved} recheckAccess={recheckAccess} />}
  </div>;
}

function SnapshotDetails({ snapshotId, datasetId, precheckDate, context, active, onSaved, recheckAccess }: RunActions
  & { snapshotId: string; datasetId: string; precheckDate: string | null; active: boolean }) {
  const { scope } = context;
  const rights = useRead(useCallback(signal => readRunSnapshotUse(scope, datasetId, snapshotId, signal), [scope, datasetId, snapshotId]));
  if (rights.state?.kind !== "ok") return <ReadState {...rights} />;
  const selected = rights.state.data;
  const { snapshot, dataset, policy, decision } = selected;
  const blocked = runSelectionBlock(selected);
  return <div className="space-y-3" aria-label="Selected snapshot rights">
    <dl className="space-y-1 break-all">
      <div><dt>Selected snapshot</dt><dd><code>{snapshot.id}</code></dd></div>
      <div><dt>Period covered</dt><dd>{snapshot.interval.start} to {snapshot.interval.end} (exclusive)</dd></div>
      <div><dt>As of</dt><dd>{snapshot.asOf} <span className="break-normal">· the snapshot’s own cutoff: every record in it was available at or before this time</span></dd></div>
      <div><dt>Retrieved from the source</dt><dd className="break-normal">{!snapshot.source ? "Not reported: the owner service that answered is older than the one that records sources."
        : snapshot.source.status === "recorded" ? <>{snapshot.source.retrievedAt} · the retrieval recorded when this snapshot was admitted</>
        : "Source not recorded: this snapshot was admitted before sources were recorded."}</dd></div>
      <div><dt>Source and terms version</dt><dd>{!snapshot.source ? <span className="break-normal">The service did not report a source.</span>
        : snapshot.source.status === "recorded" ? <>
          Source id <code>{snapshot.source.sourceId}</code> · terms version <code>{snapshot.source.termsVersion}</code><br />
          SHA-256 of the retrieved bytes <code>{snapshot.source.sha256}</code><br />
          <span className="break-normal">These are the register identifiers as recorded. They do not say that the terms were reviewed or that any use is licensed.</span>
        </> : <span className="break-normal">Source not recorded, so no source id or terms version exists for this snapshot.</span>}</dd></div>
      <div><dt>Snapshot and schema digests</dt><dd><code>{snapshot.snapshotDigest}</code><br /><code>{snapshot.schemaDigest}</code></dd></div>
      {snapshot.parentSnapshotId && <div><dt>Corrected snapshot</dt><dd>{snapshot.parentSnapshotId} · {snapshot.correctionReason}</dd></div>}
      <div><dt>Current policy</dt><dd className="break-normal">{policy ? <>Version {policy.version} · expires {policy.expiresAt} · retain until {policy.retentionUntil}</> : "No current policy."}</dd></div>
      {policy && <>
        <div><dt>Policy valid from</dt><dd>{policy.validFrom}</dd></div>
        <div><dt>Policy revoked</dt><dd>{policy.revoked ? "Yes" : "No"}</dd></div>
        <div><dt>Uses the policy lists</dt><dd className="break-normal">{policy.permittedUses.length
          ? <ul>{policy.permittedUses.map(use => <li key={use}>{DATA_USE_WORDS[use]} (<code>{use}</code>)</li>)}</ul> : "None"}</dd></div>
        <div><dt>Outputs the policy lists</dt><dd className="break-normal">{policy.permittedOutputs.length
          ? <ul>{policy.permittedOutputs.map(output => <li key={output}>{DATA_OUTPUT_WORDS[output]} (<code>{output}</code>)</li>)}</ul> : "None"}</dd></div>
      </>}
      <div><dt>Quality checks</dt><dd>{snapshot.quality.map(check => `${check.checkId}: ${check.status}`).join(", ")}</dd></div>
    </dl>
    <details>
      <summary>Source fields and units</summary>
      <ul>{dataset.fields.map(item => <li key={item.name}>{item.name} · {item.type} · {item.unit}</li>)}</ul>
    </details>
    <p role="status">{blocked ? message(blocked) : "The owner currently permits derived-artifact use. Admission rechecks the rights and exact input."}</p>
    {decision.status === "blocked" && decision.existingArtifactAction && <p>Owner policy for existing artifacts: {decision.existingArtifactAction.replaceAll("_", " ")}.</p>}
    <button type="button" className={button} onClick={rights.refresh}>Recheck selected snapshot</button>
    {active && !blocked && <SubmitValuation selected={selected} context={context} onSaved={onSaved} precheckDate={precheckDate}
      recheckAccess={recheckAccess} recheckRights={rights.refresh} />}
    <AskAboutUse scope={scope} datasetId={datasetId} snapshotId={snapshotId} shownPolicyDigest={policy?.policyDigest ?? null} />
  </div>;
}

type Asked = { kind: "idle" | "pending" } | { kind: "error"; code: string } | { kind: "answer"; data: SnapshotUseDecision };

/** A read-only question to the owner service. Its answer is shown and nothing else: it never opens or feeds the run form. */
function AskAboutUse({ scope, datasetId, snapshotId, shownPolicyDigest }: { scope: Scope; datasetId: string; snapshotId: string; shownPolicyDigest: string | null }) {
  const [use, setUse] = useState<DataUseName>("evaluation");
  const [output, setOutput] = useState<DataOutputName>("aggregate_metrics");
  const [state, setState] = useState<Asked>({ kind: "idle" });
  const pending = useRef<AbortController>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function change<T>(set: (value: T) => void, value: T) {
    pending.current?.abort();
    pending.current = null;
    set(value);
    setState({ kind: "idle" });
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState({ kind: "pending" });
    try {
      const response = await readSnapshotUseDecision(scope, datasetId, snapshotId, use, output, controller.signal);
      if (controller.signal.aborted) return;
      setState(response.kind === "ok" ? { kind: "answer", data: response.data } : { kind: "error", code: response.kind });
    } catch {
      if (!controller.signal.aborted) setState({ kind: "error", code: "unavailable" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const answer = state.kind === "answer" ? state.data : null;
  return <form onSubmit={ask} className="space-y-3 border-t border-slate-700 pt-3" aria-label="Ask about another use and output">
    <h3 className="font-semibold">Ask about another use and output</h3>
    <p>The owner service decides on five uses and five outputs. It does not consider who the reader is, where they are, or a purpose.</p>
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">Use
      <select className={field + " w-full min-w-0"} value={use} onChange={event => change(setUse, event.target.value as DataUseName)}>
        {DATA_USES.map(item => <option key={item} value={item}>{DATA_USE_WORDS[item]} ({item})</option>)}
      </select>
    </label>
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">Output
      <select className={field + " w-full min-w-0"} value={output} onChange={event => change(setOutput, event.target.value as DataOutputName)}>
        {DATA_OUTPUTS.map(item => <option key={item} value={item}>{DATA_OUTPUT_WORDS[item]} ({item})</option>)}
      </select>
    </label>
    <button className={button} disabled={state.kind === "pending"}>{state.kind === "pending" ? "Asking the owner service…" : "Ask the owner service"}</button>
    <div role="status" aria-live="polite" className="space-y-2">
      {state.kind === "error" && <p>{askFailureWords(state.code)}</p>}
      {answer && <>
        <p><strong>{answerWords(answer.decision)}</strong></p>
        <p>Asked: {DATA_USE_WORDS[answer.asked.use]} (<code>{answer.asked.use}</code>), output {DATA_OUTPUT_WORDS[answer.asked.output]} (<code>{answer.asked.output}</code>), for snapshot <code className="break-all">{answer.snapshot.id}</code>.</p>
        <p>{answer.policy ? `The service answered under policy version ${answer.policy.version}.` : "No current policy."}</p>
        {(answer.policy?.policyDigest ?? null) !== shownPolicyDigest
          && <p>The policy behind this answer is not the one whose facts are shown above: it changed between the two reads. Use “Recheck selected snapshot” to read the current facts.</p>}
        {answer.decision.status === "blocked" && answer.decision.existingArtifactAction
          && <p>Owner policy for existing artifacts: {answer.decision.existingArtifactAction.replaceAll("_", " ")}.</p>}
      </>}
    </div>
    {answer && <p>This is the owner service’s decision on the recorded policy only. This page sends, exports and shares nothing, and the answer starts no run.
      Sharing a total with someone who has no access would need the data owner’s approval of each share. No function for that exists here, and that rule has not had legal review.</p>}
  </form>;
}

function SubmitValuation({ selected, context, precheckDate, onSaved, recheckAccess, recheckRights }: RunActions
  & { selected: SnapshotUse; precheckDate: string | null; recheckRights: () => void }) {
  const [input, setInput] = useState("");
  const [state, setState] = useState<{ kind: "ready" | "pending" | "saved" } | { kind: "error"; code: string }>({ kind: "ready" });
  const pending = useRef<AbortController>(null);
  const last = useRef<{ body: string; key: string }>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const stopped = state.kind === "error" && ["dataset_use_denied", "dataset_binding_changed", "not_found", "denied"].includes(state.code);
  const typedDate = inputValuationDate(input);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || stopped || state.kind === "saved") return;
    const prepared = prepareDatasetRun(context, selected, input);
    if ("error" in prepared) {
      setState({ kind: "error", code: prepared.error });
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    if (!last.current || last.current.body !== prepared.body) {
      last.current = { body: prepared.body, key: crypto.randomUUID() };
    }
    const { key } = last.current;
    setState({ kind: "pending" });
    try {
      const result = await submitDatasetRun(context, selected, input, key, controller.signal);
      if (controller.signal.aborted) return;
      if ("error" in result) {
        if (result.error === "signed_out") { recheckAccess(); return; }
        setState({ kind: "error", code: result.error });
        return;
      }
      setInput("");
      setState({ kind: "saved" });
      onSaved(result.data);
    } catch {
      if (!controller.signal.aborted) setState({ kind: "error", code: "unavailable" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return <form onSubmit={submit} className="space-y-3" aria-label="Run the selected snapshot">
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">Committed valuation input (JSON)
      <textarea rows={7} className={field + " w-full min-w-0 font-mono"} value={input} required
        disabled={state.kind === "pending" || state.kind === "saved" || stopped}
        onChange={event => setInput(event.target.value)} autoComplete="off" spellCheck={false} />
    </label>
    {typedDate && <p>
      Valuation date in the typed input: {typedDate} (UTC). {snapshotTimingWords(snapshotTiming(selected.snapshot.asOf, typedDate), typedDate)}
      {precheckDate && precheckDate !== typedDate && <> The pre-check field above says {precheckDate}; the date in the typed input is the one that counts.</>}
    </p>}
    <p>Submit only the authorized tenant input matching this snapshot. The owner service receives the input for compute and retains its digest and snapshot identity.</p>
    <button className={button} disabled={state.kind === "pending" || state.kind === "saved" || stopped}>
      {state.kind === "pending" ? "Submitting valuation…" : "Run this snapshot"}
    </button>
    {state.kind === "saved" && <p role="status">Run recorded. Open its history for the exact result and current download rights.</p>}
    {state.kind === "error" && <p role="alert">{message(state.code)}</p>}
    {stopped && <button className={button} type="button" onClick={recheckRights}>Refresh rights before another attempt</button>}
  </form>;
}
