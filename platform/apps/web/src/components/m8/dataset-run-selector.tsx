"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Scope } from "@gefi/schemas/domain/common";
import {
  datasetHistoryLink, datasetRunVersions, exportDatasetRunProvenance, prepareDatasetRun, readDatasetRunAccess, readDatasetRunModels,
  readRunDatasets, readRunSnapshots, readRunSnapshotUse, runSelectionBlock, submitDatasetRun,
  type RunContext, type RunSubmission, type SnapshotUse,
} from "@/lib/m8/dataset-run-selection";
import type { Outcome } from "@/lib/m8/project-model-registry";
import { readProjectModelVersion, readProjectRegistry } from "@/lib/m8/project-model-registry";

const field = "rounded border border-slate-500 bg-slate-900 px-3 py-2 text-slate-100";
const button = field + " hover:border-cyan-300 disabled:opacity-50";
const section = "space-y-3 rounded border border-slate-700 p-4";
const link = "break-all text-cyan-300 underline";

const messages: Record<string, string> = {
  signed_out: "A current browser session is required.",
  denied: "Current workspace access was denied.",
  not_found: "The requested item is unavailable in this project.",
  unavailable: "The owner service is unavailable. Recheck access or retry an unchanged submission.",
  malformed: "The owner response could not be verified. Recheck the saved run history before submitting again.",
  rights_expired_revoked_or_incompatible: "Current rights are expired, revoked, or incompatible with derived-artifact use.",
  dataset_use_denied: "Current dataset rights refused the run. Check the selected snapshot again.",
  dataset_binding_changed: "Current policy or snapshot binding changed. Check the updated selection before submitting again.",
  participant_local: "Records stay in the participant environment. This valuation route accepts tenant snapshots only.",
  single_record_required: "This valuation route requires a snapshot with exactly one committed input record.",
  quality_not_accepted: "The owner has not accepted the source quality checks.",
  policy_missing: "A current use policy is unavailable.",
  dataset_after_valuation_date: "Choose a snapshot available on or before the input’s UTC valuation date.",
  dataset_input_mismatch: "The submitted input does not match this snapshot’s commitment.",
  invalid_committed_input: "Enter the provider-authorized input as a JSON object with a valid valuationDate.",
  invalid_valuation_request: "The owner refused the dataset-bound request. Check the input and confirm snapshot-bound execution is deployed.",
  valuation_model_revision_changed: "The workspace model changed. Reopen the current workspace revision before running.",
  input_too_large: "The committed input exceeds the valuation request size limit.",
  control_api_unavailable: "The owner response was interrupted. Retry the unchanged request to reuse its key.",
  provenance_unavailable: "This run has no downloadable provenance.",
};

function message(code: string) {
  return messages[code] ?? `The owner service refused this request (${code}).`;
}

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

function ReadState({ state, refresh }: { state: Outcome<unknown> | null; refresh: () => void }) {
  if (!state) return <p role="status">Reading the owner service…</p>;
  if (state.kind === "ok") return null;
  return <div className="space-y-2">
    <p role="status">{message(state.kind)}</p>
    <button className={button} type="button" onClick={refresh}>Retry this read</button>
  </div>;
}

export function DatasetRunSelector() {
  const access = useRead(readDatasetRunAccess);
  const [project, selectProject] = useState("");
  const data = access.state?.kind === "ok" ? access.state.data : undefined;
  const scope = useMemo(() => data?.projectIds.includes(project)
    ? { tenantId: data.organizationId, projectId: project }
    : null, [data, project]);
  return <div className="space-y-4">
    <ReadState {...access} />
    {data && <section className={section} aria-label="Project access">
      {data.projectIds.length ? <Select label="Project" value={scope ? project : ""} choose={selectProject}>
        {data.projectIds.map(id => <option key={id}>{id}</option>)}
      </Select> : <p>No projects are currently available to this session.</p>}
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
    {execution.state?.kind === "ok" && !active && <p role="status">
      New valuation execution is unavailable. {result && result.status === "blocked" ? message(result.reason) : "No matching active runtime was reported."}
    </p>}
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
  const snapshots = useRead(useCallback(signal => readRunSnapshots(scope, datasetId, cursor, signal), [scope, datasetId, cursor]));
  const page = snapshots.state?.kind === "ok" ? snapshots.state.data : null;
  const snapshot = page?.snapshots.find(item => item.id === selected);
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
    </>}
    {snapshot && <SnapshotDetails key={snapshot.id} snapshotId={snapshot.id} datasetId={datasetId}
      context={context} active={active} onSaved={onSaved} recheckAccess={recheckAccess} />}
  </div>;
}

function SnapshotDetails({ snapshotId, datasetId, context, active, onSaved, recheckAccess }: RunActions
  & { snapshotId: string; datasetId: string; active: boolean }) {
  const { scope } = context;
  const rights = useRead(useCallback(signal => readRunSnapshotUse(scope, datasetId, snapshotId, signal), [scope, datasetId, snapshotId]));
  if (rights.state?.kind !== "ok") return <ReadState {...rights} />;
  const selected = rights.state.data;
  const { snapshot, dataset, policy, decision } = selected;
  const blocked = runSelectionBlock(selected);
  return <div className="space-y-3" aria-label="Selected snapshot rights">
    <dl className="space-y-1 break-all">
      <div><dt>Selected snapshot</dt><dd><code>{snapshot.id}</code></dd></div>
      <div><dt>Source interval and cutoff</dt><dd>{snapshot.interval.start} to {snapshot.interval.end} (exclusive) · available as of {snapshot.asOf}</dd></div>
      <div><dt>Snapshot and schema digests</dt><dd><code>{snapshot.snapshotDigest}</code><br /><code>{snapshot.schemaDigest}</code></dd></div>
      {snapshot.parentSnapshotId && <div><dt>Corrected snapshot</dt><dd>{snapshot.parentSnapshotId} · {snapshot.correctionReason}</dd></div>}
      <div><dt>Current policy</dt><dd>{policy ? <>Version {policy.version} · expires {policy.expiresAt} · retain until {policy.retentionUntil}</> : "Unavailable"}</dd></div>
      <div><dt>Quality checks</dt><dd>{snapshot.quality.map(check => `${check.checkId}: ${check.status}`).join(", ")}</dd></div>
    </dl>
    <details>
      <summary>Source fields and units</summary>
      <ul>{dataset.fields.map(item => <li key={item.name}>{item.name} · {item.type} · {item.unit}</li>)}</ul>
    </details>
    <p role="status">{blocked ? message(blocked) : "The owner currently permits derived-artifact use. Admission rechecks the rights and exact input."}</p>
    {decision.status === "blocked" && decision.existingArtifactAction && <p>Owner policy for existing artifacts: {decision.existingArtifactAction.replaceAll("_", " ")}.</p>}
    <button type="button" className={button} onClick={rights.refresh}>Recheck selected snapshot</button>
    {active && !blocked && <SubmitValuation selected={selected} context={context} onSaved={onSaved}
      recheckAccess={recheckAccess} recheckRights={rights.refresh} />}
  </div>;
}

function SubmitValuation({ selected, context, onSaved, recheckAccess, recheckRights }: RunActions
  & { selected: SnapshotUse; recheckRights: () => void }) {
  const [input, setInput] = useState("");
  const [state, setState] = useState<{ kind: "ready" | "pending" | "saved" } | { kind: "error"; code: string }>({ kind: "ready" });
  const pending = useRef<AbortController>(null);
  const last = useRef<{ body: string; key: string }>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const stopped = state.kind === "error" && ["dataset_use_denied", "dataset_binding_changed", "not_found", "denied"].includes(state.code);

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
    <p>Submit only the authorized tenant input matching this snapshot. The owner service receives the input for compute and retains its digest and snapshot identity.</p>
    <button className={button} disabled={state.kind === "pending" || state.kind === "saved" || stopped}>
      {state.kind === "pending" ? "Submitting valuation…" : "Run this snapshot"}
    </button>
    {state.kind === "saved" && <p role="status">Run recorded. Open its history for the exact result and current download rights.</p>}
    {state.kind === "error" && <p role="alert">{message(state.code)}</p>}
    {stopped && <button className={button} type="button" onClick={recheckRights}>Refresh rights before another attempt</button>}
  </form>;
}
