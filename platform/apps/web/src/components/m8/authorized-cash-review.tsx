"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  artifactResponse,
  cashCall,
  contextsResponse,
  exportMismatch,
  formatMinor,
  projectsResponse,
  recoveryFor,
  registryResponse,
  reviewResponse,
  reviewsResponse,
  runResponse,
  runsResponse,
  sha256Hex,
  versionResponse,
  type CashPeriod,
  type CashReview,
  type Recovery,
} from "@/lib/m8/authorized-cash";
import { API_BASE } from "@/lib/utils";
import { ModelActivationPanel } from "./model-activation-panel";
import { StatePanel } from "./state-panel";

type Context = z.infer<typeof contextsResponse>["contexts"][number];
type Version = z.infer<typeof registryResponse>["versions"][number];
type OpenRun = {
  runId: string;
  context: Context;
  manifestId: string;
  receiptSha: string;
  periods: CashPeriod[];
  artifactVerified: boolean;
};

const statusText: Record<CashReview["effectiveStatus"], string> = {
  pending: "Pending · awaiting assigned reviewers",
  approved: "Approved · every assigned reviewer approved this exact result",
  rejected: "Rejected · a counted reviewer rejected this result",
  stale: "Stale · the result no longer matches the review",
};
const key = () => crypto.randomUUID();

export function AuthorizedCashReview() {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [versionId, setVersionId] = useState("");
  const [exactCash, setExactCash] = useState<z.infer<typeof versionResponse>["exactCash"] | null>(null);
  const [activations, setActivations] = useState<z.infer<typeof versionResponse>["activations"] | null>(null);
  const [contexts, setContexts] = useState<Context[]>([]);
  const [runs, setRuns] = useState<z.infer<typeof runsResponse>["runs"]>([]);
  const [run, setRun] = useState<OpenRun | null>(null);
  const [review, setReview] = useState<CashReview | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const recoveryRegion = useRef<HTMLElement>(null);

  useEffect(() => { if (recovery) recoveryRegion.current?.focus(); }, [recovery]);

  const fail = useCallback((status: number, error: string, clear = false) => {
    const next = recoveryFor(status, error, projectId || undefined);
    // A refused read means the user is no longer authorized to see the values shown earlier.
    if (clear || next.kind === "access_revoked" || next.kind === "sign_in") { setRun(null); setReview(null); setActivations(null); }
    setRecovery(next);
  }, [projectId]);

  const loadProjects = useCallback(async () => {
    setRecovery(null);
    const result = await cashCall("/v1/financial/cash-projects", projectsResponse);
    if (!result.ok) return fail(result.status, result.error, true);
    setProjects(result.data.projectIds);
  }, [fail]);
  useEffect(() => { void loadProjects(); }, [loadProjects]);

  async function chooseProject(id: string) {
    setProjectId(id); setVersionId(""); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null); setRuns([]);
    if (!id) return;
    const [registry, found, listed] = await Promise.all([
      cashCall(`/v1/projects/${encodeURIComponent(id)}/model-registry`, registryResponse),
      cashCall(`/v1/financial/cash-projects/${encodeURIComponent(id)}/contexts`, contextsResponse),
      cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(id)}`, runsResponse),
    ]);
    if (!registry.ok) return fail(registry.status, registry.error);
    if (!found.ok) return fail(found.status, found.error);
    if (!listed.ok) return fail(listed.status, listed.error);
    setVersions(registry.data.versions);
    setContexts(found.data.contexts);
    setRuns(listed.data.runs);
  }

  async function chooseVersion(id: string) {
    setVersionId(id); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null);
    if (!id) return;
    const detail = await cashCall(`/v1/projects/${encodeURIComponent(projectId)}/model-registry/${encodeURIComponent(id)}`, versionResponse);
    if (!detail.ok) return fail(detail.status, detail.error);
    setExactCash(detail.data.exactCash);
    setActivations(detail.data.activations);
  }

  const versionContexts = contexts.filter((context) => context.registryVersionId === versionId);
  const versionRuns = runs.filter((candidate) =>
    versionContexts.some((context) => context.modelId === candidate.modelId && context.scenarioId === candidate.scenarioId));

  async function readReview(runId: string, reviewId: string) {
    const current = await cashCall(`/v1/financial/cash-runs/${runId}/reviews/${reviewId}`, reviewResponse);
    if (!current.ok) return fail(current.status, current.error);
    setReview(current.data);
  }

  async function openRun(runId: string) {
    setRecovery(null); setReview(null); setMessage("");
    const record = await cashCall(`/v1/financial/cash-runs/${runId}`, runResponse);
    if (!record.ok) return fail(record.status, record.error);
    const receipt = record.data.receipt;
    const listed = runs.find((candidate) => candidate.runId === runId)!;
    const context = versionContexts.find((item) => item.modelId === listed.modelId && item.scenarioId === listed.scenarioId)!;
    if (!receipt || record.data.wire.status !== "passed")
      return setRecovery({ kind: "not_found", title: "No exact result was recorded for this run",
        detail: `The run's status is ${record.data.wire.status}; there are no result bytes to review.`, action: "Choose another run" });
    let bytes: ArrayBuffer;
    try {
      const response = await fetch(`${API_BASE}/v1/financial/cash-runs/${runId}/artifact`, { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return fail(response.status, body?.error ?? "unknown");
      }
      bytes = await response.arrayBuffer();
    } catch {
      return fail(0, "control_api_unavailable");
    }
    const computed = await sha256Hex(bytes);
    const parsed = artifactResponse.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (computed !== receipt.artifact.sha256 || !parsed.success)
      return setRecovery({ kind: "integrity", title: "Result bytes do not match the receipt",
        detail: "The displayed result was withheld because its SHA-256 differs from the run receipt.", action: "Reload the run" });
    setRun({ runId, context, manifestId: record.data.manifest.manifestId, receiptSha: receipt.artifact.sha256,
      periods: parsed.data.result.periods, artifactVerified: true });
    const reviews = await cashCall(`/v1/financial/cash-runs/${runId}/reviews`, reviewsResponse);
    if (!reviews.ok) return fail(reviews.status, reviews.error);
    const latest = [...reviews.data.reviews].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (latest) await readReview(runId, latest.reviewId);
  }

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run) return;
    const form = new FormData(event.currentTarget);
    const reviewerIds = String(form.get("reviewers") ?? "").split(/[\s,]+/).filter(Boolean);
    const reason = String(form.get("reason") ?? "").trim();
    setBusy(true); setRecovery(null);
    const created = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews`, reviewResponse, {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": key() },
      body: JSON.stringify({ reviewerIds, reason }),
    });
    setBusy(false);
    if (!created.ok) return fail(created.status, created.error);
    setReview(created.data);
    setMessage(`Review ${created.data.reviewId} requested for run ${run.runId}.`);
  }

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run || !review) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setRecovery(null);
    const decided = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews/${review.reviewId}/decisions`, reviewResponse, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: form.get("decision"), reason: String(form.get("decisionReason") ?? "").trim() }),
    });
    setBusy(false);
    if (!decided.ok) return fail(decided.status, decided.error);
    setReview(decided.data);
    setMessage(`Decision recorded. Current status: ${decided.data.effectiveStatus}.`);
  }

  async function download() {
    if (!run || !review) return;
    setBusy(true); setRecovery(null); setMessage("");
    try {
      const response = await fetch(`${API_BASE}/v1/financial/cash-runs/${run.runId}/reviews/${review.reviewId}/export`, { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return fail(response.status, body?.error ?? "unknown");
      }
      const bytes = await response.arrayBuffer();
      const computed = await sha256Hex(bytes);
      // The approved digest comes from a fresh review read, not from a value cached in the page.
      const current = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews/${review.reviewId}`, reviewResponse);
      if (!current.ok) return fail(current.status, current.error);
      setReview(current.data);
      const mismatch = exportMismatch(computed, {
        header: response.headers.get("x-content-sha256"), review: current.data.export?.sha256, receipt: run.receiptSha,
      });
      if (mismatch)
        return setRecovery({ kind: "integrity", title: "Downloaded bytes failed verification · not saved",
          detail: `The SHA-256 of the received bytes does not match the ${mismatch}.`, action: "Retry the download" });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `cash-run-${run.runId}-review-${review.reviewId}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`Downloaded the approved bytes of run ${run.runId}. SHA-256 ${computed} matches the response header, the approved review and the run receipt.`);
    } catch {
      fail(0, "control_api_unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function recover() {
    if (!recovery) return;
    if (recovery.kind === "pending_approval" && run && review) {
      setRecovery(null);
      return readReview(run.runId, review.reviewId);
    }
    if (recovery.kind === "access_revoked" || recovery.kind === "sign_in" || recovery.kind === "not_found" || recovery.kind === "unavailable") {
      // Re-read current authority from the start; the project is reopened only if it is still granted.
      const result = await cashCall("/v1/financial/cash-projects", projectsResponse);
      if (!result.ok) return fail(result.status, result.error, true);
      setProjects(result.data.projectIds);
      if (projectId && result.data.projectIds.includes(projectId)) {
        await chooseProject(projectId);
        if (versionId) await chooseVersion(versionId);
        return;
      }
      setProjectId(""); setVersionId(""); setExactCash(null); setActivations(null); setRecovery(null);
      return setMessage(projectId ? `Project ${projectId} is no longer among your authorized projects.` : "");
    }
    if (recovery.kind === "stale_review") { setReview(null); setRecovery(null); return; }
    if (recovery.kind === "integrity" && run) return openRun(run.runId);
    setRecovery(null);
  }

  const closing = run?.periods.at(-1);
  const counted = review?.decisions.filter((decision) => decision.counted && decision.decision === "approve").length ?? 0;

  return (
    <section className="col" aria-label="Authorized cash result review">
      {recovery && (
        <section ref={recoveryRegion} tabIndex={-1} role="alert" className={`st ${recovery.kind === "pending_approval" ? "warn" : "err"}`}
          aria-label="Recovery">
          <h2 className="sm b">{recovery.title}</h2>
          <p className="sm mu">{recovery.detail}</p>
          {recovery.kind === "pending_approval" && review && (
            <p className="sm">{counted} of {review.reviewerIds.length} assigned reviewers have a counted approval.</p>
          )}
          <button type="button" className="btn s" onClick={() => void recover()}>{recovery.action}</button>
        </section>
      )}
      <section className="card col">
        <h2 className="b">1 · Authorized project and returned model version</h2>
        {projects === null && !recovery && <p className="sm mu" role="status">Reading your authorized cash projects…</p>}
        {projects?.length === 0 && (
          <StatePanel title="No authorized cash project">
            Your identity holds no current project grant for exact cash results. Ask a project owner for access.
          </StatePanel>
        )}
        {!!projects?.length && (
          <label className="col sm">
            Authorized project
            <select className="btn" value={projectId} onChange={(event) => void chooseProject(event.target.value)}>
              <option value="">Choose a project</option>
              {projects.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
        )}
        {projectId && (
          <label className="col sm">
            Returned model version
            <select className="btn" value={versionId} onChange={(event) => void chooseVersion(event.target.value)}>
              <option value="">Choose a version</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>{version.definitionId} · v{version.version} · {version.id}</option>
              ))}
            </select>
          </label>
        )}
        {activations && <ModelActivationPanel activations={activations} />}
        {exactCash?.status === "blocked" && (
          <StatePanel title="Exact cash is unavailable for this version" tone="warning">
            The owner reported {exactCash.reason}. No run can be opened for this version.
          </StatePanel>
        )}
        {exactCash?.status === "available" && (
          <p className="sm" role="status">Exact cash available · {exactCash.profile} · {versionRuns.length} recorded runs for this version.</p>
        )}
        {exactCash?.status === "available" && (
          <ul className="col" aria-label="Recorded runs">
            {versionRuns.map((candidate) => {
              const context = versionContexts.find((item) => item.modelId === candidate.modelId && item.scenarioId === candidate.scenarioId)!;
              return (
                <li key={candidate.runId}>
                  <button type="button" className="btn wrap" aria-pressed={run?.runId === candidate.runId} onClick={() => void openRun(candidate.runId)}>
                    Open run {candidate.runId} · {context.modelName} · {context.scenarioName} · {candidate.status}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {run && closing && (
        <section className="card col" aria-label="Opened cash result" style={{ minWidth: 0 }}>
          <h2 className="b">2 · Result of run <code>{run.runId}</code></h2>
          <p className="sm">
            {run.context.modelName} v{run.context.modelVersion} · {run.context.scenarioName} · {run.context.currency} ·
            manifest <code>{run.manifestId}</code>
          </p>
          <p className="sm">Result bytes verified against the receipt · SHA-256 <code data-testid="receipt-sha">{run.receiptSha}</code></p>
          <div className="kpi">
            <div className="kl">Closing cash · period ending {closing.endExclusive} (exclusive)</div>
            <div className="kv" data-testid="authorized-closing">{formatMinor(closing.closingMinor, run.context.minorDigits, run.context.currency)}</div>
          </div>
          <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label="Cash result periods">
            <table className="tbl">
              <caption className="sm">Monthly periods in {run.context.currency}, exact minor units</caption>
              <thead><tr><th scope="col">Period</th><th scope="col">Opening</th><th scope="col">Inflows</th><th scope="col">Outflows</th><th scope="col">Closing</th></tr></thead>
              <tbody>
                {run.periods.map((period) => (
                  <tr key={period.startDate}>
                    <th scope="row">{period.startDate}</th>
                    {[period.openingMinor, period.inflowsMinor, period.outflowsMinor, period.closingMinor].map((value, index) => (
                      <td key={index}>{formatMinor(value, run.context.minorDigits, run.context.currency)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {run && (
        <section className="card col" aria-label="Review of this result">
          <h2 className="b">3 · Review and approved export</h2>
          {!review ? (
            <form className="col" onSubmit={(event) => void requestReview(event)}>
              <p className="sm">No review exists for this run. Request one from independent project reviewers.</p>
              <label className="col sm">
                Reviewer member IDs (comma or space separated)
                <input className="btn" name="reviewers" required />
              </label>
              <label className="col sm">
                Reason for review
                <input className="btn" name="reason" required maxLength={2048} />
              </label>
              <button type="submit" className="btn p wrap" disabled={busy}>Request review of run {run.runId}</button>
            </form>
          ) : (
            <>
              <p className="sm" data-testid="review-status">
                <b>{statusText[review.effectiveStatus]}</b> · review <code>{review.reviewId}</code>
              </p>
              <p className="xs mu">Status as of the last owner response; it is re-read before every download.</p>
              <ul className="sm" aria-label="Assigned reviewers">
                {review.reviewerIds.map((id) => {
                  const decision = review.decisions.find((item) => item.reviewerId === id);
                  return (
                    <li key={id}>
                      <code>{id}</code> · {decision ? `${decision.decision}${decision.counted ? "" : " (not counted: authority no longer current)"} · ${decision.reason}` : "no decision yet"}
                    </li>
                  );
                })}
              </ul>
              {review.effectiveStatus === "pending" && (
                <form className="col" onSubmit={(event) => void decide(event)}>
                  <fieldset className="col sm">
                    <legend>Record your decision (assigned reviewers only)</legend>
                    <label className="row"><input type="radio" name="decision" value="approve" required /> Approve this exact result</label>
                    <label className="row"><input type="radio" name="decision" value="reject" /> Reject</label>
                    <label className="col">Decision reason<input className="btn" name="decisionReason" required maxLength={2048} /></label>
                  </fieldset>
                  <button type="submit" className="btn" disabled={busy}>Record decision</button>
                </form>
              )}
              {review.effectiveStatus === "stale" || review.effectiveStatus === "rejected" ? (
                <button type="button" className="btn" onClick={() => setReview(null)}>Request a new review</button>
              ) : (
                <button type="button" className="btn p" disabled={busy} onClick={() => void download()}>
                  Download approved bytes
                </button>
              )}
            </>
          )}
        </section>
      )}
      {message && <p role="status" className="sm">{message}</p>}
    </section>
  );
}
