"use client";

import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { API_BASE } from "@/lib/utils";
import { cashCall, sha256Hex } from "@/lib/m8/authorized-cash";
import { formatRatio, mergerEps, transactionArtifact, transactionInputs, transactionModels, transactionRun, transactionVersion } from "@/lib/m8/transaction-workspace";

type RecordView = {
  project: string;
  model: (typeof transactionModels)[keyof typeof transactionModels];
  version: z.infer<typeof transactionVersion>;
  run?: z.infer<typeof transactionRun>;
  output?: z.infer<typeof transactionArtifact>["output"];
  inputs?: z.infer<typeof transactionInputs>;
};

const formIdentity = z.object({
  project: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  modelId: z.uuid(),
  modelVersion: z.coerce.number().int().positive().safe(),
});

export function TransactionWorkspace() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [view, setView] = useState<RecordView | null>(null);
  const previous = useRef<{ request: string; key: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const project = String(data.get("project") ?? "");
    const modelKey = data.get("modelKey") === "accretion" ? "accretion" : "merger";
    const model = transactionModels[modelKey];
    const shouldRun = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "run";
    if (!formIdentity.shape.project.safeParse(project).success) {
      setProblem("Enter a valid project ID.");
      return;
    }
    async function inspect() {
      const path = `/v1/projects/${project}/model-registry/${model.versionId}`;
      const version = await cashCall(path, transactionVersion);
      if (!version.ok) throw new Error(`Version unavailable for this project (${version.error}).`);
      if (version.data.version.id !== model.versionId || version.data.version.version !== model.tag ||
          version.data.version.definitionId !== model.definitionId) throw new Error("The returned model identity did not match.");
      const record: RecordView = { project, model, version: version.data };
      setView(record);
      if (!shouldRun || version.data.execution?.status !== "available") return;
      const identity = formIdentity.safeParse(Object.fromEntries(data));
      if (!identity.success) throw new Error("Enter the saved model UUID and positive revision.");
      let input;
      try { input = JSON.parse(String(data.get("input") ?? "")); }
      catch { throw new Error("Enter the transaction inputs as a JSON object."); }
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw new Error("Enter the transaction inputs as a JSON object.");
      const body = JSON.stringify({ modelId: identity.data.modelId, modelVersion: identity.data.modelVersion, input, proofRequired: data.has("proof") });
      const request = path + body;
      if (previous.current?.request !== request) previous.current = { request, key: crypto.randomUUID() };
      const returned = await cashCall(path + "/runs", transactionRun, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": previous.current.key },
        body,
      });
      if (!returned.ok) throw new Error(`Execution refused (${returned.error}).`);
      const run = returned.data;
      setView({ ...record, run });
      if (!run.receipt) return;
      const response = await fetch(API_BASE + `/v1/projects/${project}/receipts/${run.receipt.id}/artifact`, { cache: "no-store" });
      if (!response.ok) throw new Error("The retained output is unavailable.");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== run.receipt.artifact.bytes || response.headers.get("x-content-sha256") !== run.receipt.artifact.sha256 ||
          await sha256Hex(bytes) !== run.receipt.artifact.sha256) throw new Error("The retained bytes failed receipt verification.");
      const { output, runId, attemptId, manifestId, modelVersionId } = transactionArtifact.parse(JSON.parse(new TextDecoder().decode(bytes)));
      if (runId !== run.runId || attemptId !== run.attempt.id || manifestId !== run.attempt.manifestId ||
          modelVersionId !== model.versionId || output.modelVersion !== model.tag) throw new Error("The retained result has a different run or model identity.");
      const inputs = transactionInputs.safeParse(modelKey === "merger" ? input : input.transaction);
      setView({ ...record, run, output, inputs: inputs.success ? inputs.data : undefined });
    }
    setBusy(true);
    setView(null);
    setProblem("");
    try { await inspect(); }
    catch (error) { setProblem(error instanceof z.ZodError ? "The retained output was invalid." : error instanceof Error ? error.message : "The service was unavailable."); }
    finally { setBusy(false); }
  }

  const out = view?.output;
  const deal = out?.merger ?? out;
  const proFormaEps = out?.eps?.proForma ?? mergerEps(deal?.proFormaNetIncomeExactMinor, deal?.weightedAverageUnitsExact);
  return (
    <section className="card col" aria-label="Transaction calculations">
      <h2>Transaction calculations</h2>
      <form onSubmit={submit} onChange={() => { setView(null); setProblem(""); }}>
        <fieldset disabled={busy} className="col">
          <label>Project ID <input name="project" required /></label>
          <div>
            <label htmlFor="transaction-calculation">Calculation</label>{" "}
            <select id="transaction-calculation" name="modelKey">
              {Object.entries(transactionModels).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
            </select>
          </div>
          <label>Saved model UUID <input name="modelId" /></label>
          <label>Saved model revision <input name="modelVersion" type="number" min="1" step="1" /></label>
          <label className="col">Transaction inputs (JSON) <textarea name="input" rows={8} /></label>
          <label><input name="proof" type="checkbox" /> Require proof</label>
          <div className="row">
            <button className="btn" type="submit" value="inspect">Check project version</button>
            <button className="btn p" type="submit" value="run">Run calculation</button>
          </div>
        </fieldset>
      </form>
      {busy && <p role="status">Contacting the owner API…</p>}
      {problem && <p role="alert">{problem}</p>}
      {view && (
        <section className="col" aria-label="Retained transaction result">
          <h3>{view.model.label} · {view.model.tag}</h3>
          <p>Execution {view.version.execution?.status === "available" ? "available for this project" : "blocked"}{" "}
            {view.version.execution?.status === "blocked" && `· ${view.version.execution.reason}`}
          </p>
          <a href={`https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/gfm_protocols/${view.model.experiment}.json`}>
            {view.model.experiment} experiment protocol
          </a>
          {view.version.version.acceptedEvidenceIds.map(id => (
            <a key={id} href={`${API_BASE}/v1/projects/${view.project}/evidence/${id}`}>Project evidence {id}</a>
          ))}
          {view.run && <>
            <p role="status">Attempt {view.run.result.wire.status} · {view.run.result.wire.reason}</p>
            <p>Run <code>{view.run.runId}</code></p>
          </>}
          {out && deal && (
            <dl className="kvs">
              <dt>Currency</dt><dd>{out.currency} · {out.minorDigits} decimal places</dd>
              <dt>Accounting status</dt><dd>{deal.computationStatus?.replaceAll("_", " ") ?? "Unavailable"}</dd>
              {view.inputs && <>
                <dt>Submitted cash and stock consideration (minor units)</dt>
                <dd>{view.inputs.allocation.cashConsiderationMinor} / {view.inputs.allocation.stockFairValueMinor}</dd>
                <dt>Submitted new debt and existing cash (minor units)</dt>
                <dd>{view.inputs.newDebtMinor} / {view.inputs.existingCashUseMinor}</dd>
                <dt>Submitted financing fees (minor units)</dt><dd>{view.inputs.financingFeesMinor}</dd>
              </>}
              <dt>Cash sources and uses (minor units)</dt><dd>{deal.sourcesMinor ?? "Unavailable"} / {deal.cashUsesMinor ?? "Unavailable"}</dd>
              {deal.fundingGapMinor && <><dt>Funding gap (minor units)</dt><dd>{deal.fundingGapMinor}</dd></>}
              <dt>Period financing expense (minor units)</dt><dd>{formatRatio(deal.periodFinancingExpenseExactMinor)}</dd>
              <dt>Issued shares</dt><dd>{formatRatio(deal.newUnitsExact)}</dd>
              <dt>Share timing · owned fraction of period</dt><dd>{formatRatio(deal.ownedPeriodFraction)}</dd>
              <dt>Weighted shares</dt><dd>{formatRatio(deal.weightedAverageUnitsExact)}</dd>
              <dt>Pro-forma net income (minor units)</dt><dd>{formatRatio(deal.proFormaNetIncomeExactMinor)}</dd>
              {deal.closingBalanceSheet && <>
                <dt>Closing cash, debt and equity (minor units)</dt>
                <dd>{deal.closingBalanceSheet.cashMinor} / {deal.closingBalanceSheet.debtMinor} / {deal.closingBalanceSheet.equityMinor}</dd>
                <dt>Balance-sheet residual (minor units)</dt><dd>{deal.closingBalanceSheet.residualMinor}</dd>
              </>}
              {out.eps && <><dt>Standalone EPS (minor units per share)</dt><dd>{formatRatio(out.eps.standalone)}</dd></>}
              <dt>Pro-forma EPS (minor units per weighted share)</dt><dd>{formatRatio(proFormaEps)}</dd>
              {out.eps && <>
                <dt>Absolute EPS change (minor units per share)</dt><dd>{formatRatio(out.eps.absoluteChange)}</dd>
                <dt>Relative EPS change</dt><dd>
                  {out.eps.relativeChange ? `${formatRatio(out.eps.relativeChange)} (ratio)`
                    : out.eps.relativeChangeStatus === "undefined_zero_baseline"
                      ? "Undefined because standalone EPS is zero"
                      : "Withheld because percentage accretion is misleading when standalone EPS is negative"}
                </dd>
              </>}
            </dl>
          )}
          {out && view.run?.receipt && (
            <a href={`${API_BASE}/v1/projects/${view.project}/receipts/${view.run.receipt.id}/artifact`}>Retained output · verified SHA-256</a>
          )}
        </section>
      )}
    </section>
  );
}
