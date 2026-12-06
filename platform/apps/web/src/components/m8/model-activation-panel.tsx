"use client";
import { metricLine, summarizeActivation, type ActivationView } from "@/lib/m8/model-activation";
import { StatePanel } from "./state-panel";

/**
 * Project activations of one registry version, as the owner re-evaluated them on this read (#416, #113). Availability
 * is shown only for an active activation; revoked and blocked activations say why, and the evidence the approver saw
 * stays readable so the user can check exactly which model version and experiment result it cited.
 */
export function ModelActivationPanel({ activations }: { activations: ActivationView[] }) {
  if (!activations.length)
    return (
      <StatePanel title="No model capability is activated for this version" tone="warning">
        This project has no activation for this version. Passing evidence alone does not make a model available.
      </StatePanel>
    );
  return (
    <section className="col" aria-label="Model capability activations">
      <h3 className="b">Project activation and its evidence</h3>
      <p className="sm mu">This is the owner API&apos;s current authorization for the exact version and capability. An activation does not execute a new case. Exact cash availability below is a separate execution contract; the runway model&apos;s hiring and funding run interface is not integrated here.</p>
      {activations.map((view) => {
        const summary = summarizeActivation(view);
        const record = view.record;
        return (
          <article key={view.activationId} className="col" aria-label={`Activation ${view.activationId}`}>
            <p className="xs mu">Activation <code>{view.activationId}</code> · checked on this version read</p>
            {summary.tone === "success"
              ? <p className="sm" role="status"><b>{summary.title}</b> · {summary.detail}</p>
              : <StatePanel title={summary.title} tone="warning">{summary.detail}</StatePanel>}
            {view.revocation && (
              <p className="sm mu">Revoked {view.revocation.createdAt}{view.revocation.reason ? ` · ${view.revocation.reason}` : ""}</p>
            )}
            {record ? (
              <dl className="sm">
                <dt>Model version</dt>
                <dd>{record.definitionId} · {record.modelVersion.version} ({record.modelVersion.id}) · engine {record.modelVersion.engine.id}</dd>
                <dt>Evidence</dt>
                <dd>{record.experimentId} {record.experimentVersion} · {record.outcome.status} · result {record.resultId} · attempt {record.attemptId}</dd>
                <dt>Metrics</dt>
                <dd><ul>{record.outcome.metrics.map((m) => <li key={m.id}>{metricLine(m)}</li>)}</ul></dd>
                <dt>Artifacts</dt>
                <dd><ul>{record.outputs.map((o) => <li key={o.receiptId}>{o.role} · receipt {o.receiptId} · sha256 <code>{o.sha256}</code> · {o.bytes} bytes</li>)}</ul></dd>
                <dt>Permitted use</dt>
                <dd><ul>{record.permittedUse.map((use) => <li key={use}>{use}</li>)}</ul></dd>
                <dt>Limitations</dt>
                <dd><ul>{record.limitations.map((limit) => <li key={limit}>{limit}</li>)}</ul></dd>
                <dt>Proof</dt>
                <dd>{record.proof.capability}{record.proof.status ? ` · ${record.proof.status}` : ""}</dd>
                <dt>Approved</dt>
                <dd>{view.createdAt}{view.approvalReason ? ` · ${view.approvalReason}` : ""}</dd>
              </dl>
            ) : (
              <p className="sm mu">Evidence details need evidence read access in this project. No evidence values have been inferred.</p>
            )}
            <details className="sm"><summary>Exact activation and source identities</summary><dl>
              <dt>Activation record SHA-256</dt><dd><code>{view.recordDigest}</code></dd>
              {record && <>
                <dt>Engine SHA-256</dt><dd><code>{record.modelVersion.engine.sha256}</code> · {record.modelVersion.engine.bytes} bytes</dd>
                <dt>Source revision</dt><dd><code>{record.source.sourceRevision}</code></dd>
                <dt>Source digest</dt><dd><code>{record.source.sourceDigest}</code></dd>
                <dt>Environment digest</dt><dd><code>{record.source.environmentDigest}</code></dd>
                <dt>Manifest</dt><dd><code>{record.manifestId}</code></dd>
                <dt>Evidence digest</dt><dd><code>{record.evidenceDigest}</code></dd>
                <dt>Criteria digest</dt><dd><code>{record.criteriaDigest}</code></dd>
              </>}
            </dl></details>
          </article>
        );
      })}
    </section>
  );
}
