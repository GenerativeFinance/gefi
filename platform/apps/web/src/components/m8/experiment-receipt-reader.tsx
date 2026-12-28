"use client";

import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { comparisonIssue } from "../../lib/m8/experiment-comparison";
import {
  experimentFileLimit,
  type ExperimentReceipt,
} from "../../lib/m8/experiment-receipt";
import { readConvertibleReceipt, type ConvertibleReceipt, type ConvertibleTermsView } from "../../lib/m8/convertible-terms";
import { ConvertibleTermsSummary } from "./convertible-terms-summary";
import { RecordedMetric } from "./recorded-metric";
import styles from "./experiment-receipt.module.css";
import { irrbbReceiptView } from "../../lib/m8/irrbb-receipt";
import { hftPerformanceView } from "../../lib/m8/hft-performance-receipt";
import { HftPerformanceSummary } from "./hft-performance-summary";

function pretty(value: string) {
  return value.replaceAll("_", " ");
}

async function read(file: File) {
  if (file.size > experimentFileLimit)
    throw new Error("Each evidence file must be 1 MiB or less.");
  return readConvertibleReceipt(JSON.parse(await file.text()));
}

export function ReceiptSummary({
  receipt,
  label,
  headingId,
  terms = null,
}: {
  receipt: ExperimentReceipt;
  label: string;
  headingId: string;
  terms?: ConvertibleTermsView | null;
}) {
  const { result, manifest, plan, receipts } = receipt;
  const hft = hftPerformanceView(receipt);
  const metrics = hft?.status === "unavailable" ? [] : result.metrics;
  const alm = irrbbReceiptView(receipt);
  return (
    <section className="card col" aria-label={label}>
      <h2 id={headingId} tabIndex={-1}>
        {label} · {pretty(result.wire.status)}
      </h2>
      {result.wire.reason && <p>{result.wire.reason}</p>}
      {alm && <section aria-label="Retained ALM input binding">
        <h3>Retained ALM inputs</h3>
        {alm.status === "unavailable" ? <p role="status">{alm.reason}</p> : <>
          <dl className="kvs">
            <dt>Valuation date</dt><dd>{alm.valuationDate}</dd>
            <dt>Currency</dt><dd>{alm.currency}</dd>
            <dt>Curve revision (snapshot)</dt><dd>{alm.curveSnapshotId} · <code>{alm.curveDigest}</code></dd>
            <dt>Behavioral policy revision</dt><dd>{alm.behavioralPolicyRevision} · <code>{alm.behavioralPolicyDigest}</code></dd>
            <dt>Policy support</dt><dd>{alm.policy}</dd>
            <dt>EVE horizon</dt><dd>{alm.eve} · {alm.periodsPerYear} periods per year</dd>
            <dt>NII horizon</dt><dd>{alm.nii}</dd>
          </dl>
          <p>Recorded manifest binding only. This does not verify artifact contents, source rights, policy approval or new execution availability. Observations below retain their recorded units and scope.</p>
        </>}
      </section>}
      <dl className="kvs">
        <dt>Experiment and version</dt>
        <dd>
          {result.experimentId} / {result.experimentVersion}
        </dd>
        <dt>Model version</dt>
        <dd>
          <code>{manifest.body.modelVersionId}</code>
        </dd>
        <dt>Run and attempt</dt>
        <dd>
          <code>{result.wire.runId}</code> /{" "}
          {result.attemptId ?? "No attempt recorded"}
        </dd>
        <dt>Parent attempt</dt>
        <dd>{result.parentAttemptId ?? "None recorded"}</dd>
        <dt>Computation</dt>
        <dd>{pretty(result.states.computation)}</dd>
        <dt>Proof</dt>
        <dd>{pretty(result.states.proof)}</dd>
        <dt>Privacy</dt>
        <dd>{pretty(result.states.privacy)}</dd>
        <dt>Review</dt>
        <dd>{pretty(result.states.review)}</dd>
        <dt>Data versions</dt>
        <dd>{result.dataVersions.join(", ") || "None recorded"}</dd>
        <dt>Test suite</dt>
        <dd>
          {result.suite
            ? result.suite.passed +
              " passed · " +
              result.suite.failed +
              " failed · " +
              result.suite.skipped +
              " skipped"
            : "No suite reported"}
        </dd>
      </dl>
      <HftPerformanceSummary receipt={receipt} />
      {terms && <ConvertibleTermsSummary terms={terms} />}
      {metrics.length ? (
        <div
          className="tw"
          role="region"
          tabIndex={0}
          aria-label={label + " metrics"}
        >
          <table className={"tbl " + styles.observations}>
            <caption>Recorded observations and uncertainty</caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Recorded value and population</th>
                <th scope="col">Interval</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((metric) => (
                <tr key={metric.id}>
                  <th scope="row">{metric.id}</th>
                  <td><RecordedMetric metric={metric} /></td>
                  <td>
                    {metric.interval
                      ? metric.interval.join(" to ")
                      : "Unavailable"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{hft?.status === "unavailable" ? "Qualified HFT performance is unavailable. Recorded raw metrics remain inspectable in the source bundle." : "No execution measurements are recorded."}</p>
      )}
      <details>
        <summary>Acceptance criteria, source and limitations</summary>
        <dl className="kvs">
          <dt>Manifest digest</dt>
          <dd>
            <code>{result.manifestId}</code>
          </dd>
          <dt>Source revision</dt>
          <dd>
            <code>{result.wire.sourceRevision}</code>
          </dd>
          <dt>Environment digest</dt>
          <dd>
            <code>{result.environmentDigest}</code>
          </dd>
          <dt>Configuration digest</dt>
          <dd>
            <code>{result.configurationDigest}</code>
          </dd>
        </dl>
        <ul>
          {plan.criteria.map((criterion) => (
            <li key={criterion.id}>
              {criterion.description} · {criterion.metricId}{" "}
              {{ gte: "≥", lte: "≤", eq: "=", lt: "<", gt: ">" }[criterion.operator]}{" "}
              {criterion.threshold} {criterion.unit}
            </li>
          ))}
        </ul>
        <ul>
          {result.limitations.map((limitation, index) => (
            <li key={index}>{limitation}</li>
          ))}
        </ul>
        {receipts.length > 0 && (
          <ul>
            {receipts.map((output) => (
              <li key={output.id}>
                Receipt {output.id} · <code>{output.artifact.sha256}</code>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}

function Comparison({
  left,
  right,
}: {
  left: ExperimentReceipt;
  right: ExperimentReceipt;
}) {
  const problem = comparisonIssue(left, right);
  const sources = (
    <nav className="col" aria-label="Compared run sources">
      <a href="#baseline-receipt" style={{ overflowWrap: "anywhere" }}>
        Open baseline run {left.result.wire.runId} · {pretty(left.result.wire.status)}
      </a>
      <a href="#comparison-receipt" style={{ overflowWrap: "anywhere" }}>
        Open comparison run {right.result.wire.runId} · {pretty(right.result.wire.status)}
      </a>
    </nav>
  );
  if (problem)
    return (
      <section className="card col" aria-label="Experiment comparison">
        <h2>Compare recorded evidence</h2>
        {sources}
        <p className="call wa" role="status">Comparison unavailable. {problem}</p>
      </section>
    );
  const metrics = [
    ...new Set(
      [...left.result.metrics, ...right.result.metrics].map(
        (metric) => metric.id,
      ),
    ),
  ];
  return (
    <section className="card col" aria-label="Experiment comparison">
      <h2>Compare recorded evidence</h2>
      {sources}
      <p>Protocol version {left.result.experimentVersion}. The benchmark baseline and evaluation window are not specified in these receipt fields.</p>
      <p>
        Configuration{" "}
        {left.result.configurationDigest === right.result.configurationDigest
          ? "matches"
          : "changed"}{" "}
        · Data versions {left.result.dataVersions.join(", ") || "none"} →{" "}
        {right.result.dataVersions.join(", ") || "none"}
        {" · Model versions "}{left.manifest.body.modelVersionId} → {right.manifest.body.modelVersionId}
      </p>
      <details>
        <summary>Manifest parameters</summary>
        <div className="g2">
          <div>
            <h3>Baseline</h3>
            <pre className="wrap-json">
              {JSON.stringify(left.manifest.body.parameters, null, 2)}
            </pre>
          </div>
          <div>
            <h3>Comparison</h3>
            <pre className="wrap-json">
              {JSON.stringify(right.manifest.body.parameters, null, 2)}
            </pre>
          </div>
        </div>
      </details>
      {metrics.length ? (
        <div
          className="tw"
          tabIndex={0}
          role="region"
          aria-label="Comparable recorded metrics"
        >
          <table className={"tbl " + styles.observations}>
            <caption>Recorded observations by attempt</caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Baseline</th>
                <th scope="col">Comparison</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((id) => (
                <tr key={id}>
                  <th scope="row">{id}</th>
                  {[left, right].map((receipt, index) => {
                    const metric = receipt.result.metrics.find(
                      (item) => item.id === id,
                    );
                    return (
                      <td key={index}>
                        {metric ? <RecordedMetric metric={metric} /> : "Unavailable"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Neither record supplies measured observations.</p>
      )}
    </section>
  );
}

type Ready = {
  baseline: ConvertibleReceipt;
  comparison?: ConvertibleReceipt;
  example: boolean;
  sourceLabel?: string;
};

export function ExperimentReceiptReader({ example, fixtures = [], termExamples = [] }: {
  example: unknown;
  fixtures?: {id:string;label:string;bundle:unknown;baseline?:unknown}[];
  termExamples?: { id: string; bundle: unknown }[];
}) {
  const [termIndex, setTermIndex] = useState(0);
  const [ready, setReady] = useState<Ready | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const resultHeading = useRef<HTMLDivElement>(null);
  const [fixtureId, setFixtureId] = useState("baseline");

  function clear() {
    generation.current++;
    setReady(null);
    setBusy(false);
    setError("");
  }

  async function inspect(
    files?: [File, File | null],
    selection?: number | {label:string;bundle:unknown;baseline?:unknown},
  ) {
    clear();
    const current = generation.current;
    setBusy(true);
    try {
      const baseline = await (files
        ? read(files[0])
        : readConvertibleReceipt(
            typeof selection === "object"
              ? (selection.baseline ?? selection.bundle)
              : typeof selection === "number"
                ? termExamples[selection]?.bundle
                : example,
          ));
      const comparison = files?.[1]
        ? await read(files[1])
        : typeof selection === "object" && selection.baseline
          ? await readConvertibleReceipt(selection.bundle)
          : undefined;
      if (generation.current === current) {
        const sourceLabel = typeof selection === "object"
          ? selection.label
          : typeof selection === "number"
            ? "Retained synthetic terms check: " + termExamples[selection]?.id.replaceAll("-", " ")
            : undefined;
        setReady({ baseline, comparison, example: !files, sourceLabel });
        requestAnimationFrame(() => resultHeading.current?.focus());
      }
    } catch (failure) {
      if (generation.current === current)
        setError(
          failure instanceof z.ZodError || failure instanceof SyntaxError
            ? "Choose a JSON bundle with the shared manifest, plan, result, attempt and receipts."
            : failure instanceof Error
              ? failure.message
              : "The local evidence could not be read.",
        );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const baseline = data.get("baseline");
    const comparison = data.get("comparison");
    if (baseline instanceof File && baseline.size)
      await inspect([
        baseline,
        comparison instanceof File && comparison.size ? comparison : null,
      ]);
  }

  return (
    <div className="col">
      <form
        className="card col"
        aria-busy={busy}
        onChange={clear}
        onSubmit={submit}
      >
        <label className="col">
          Baseline evidence bundle
          <input
            className="btn"
            name="baseline"
            type="file"
            accept=".json,application/json"
            required
          />
        </label>
        <label className="col">
          Comparison evidence bundle (optional)
          <input
            className="btn"
            name="comparison"
            type="file"
            accept=".json,application/json"
          />
        </label>
        <div className="row">
          <button className="btn p">Inspect evidence</button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              void inspect();
            }}
          >
            Open the shared synthetic example
          </button>
        </div>
        {termExamples.length > 0 && <div className="col">
          <label className="col">Convertible terms fixture
            <select value={termIndex} onChange={event => setTermIndex(Number(event.currentTarget.value))}>
              {termExamples.map((item, index) => <option key={item.id} value={index}>{item.id.replaceAll("-", " ")}</option>)}
            </select>
          </label>
          <button className="btn" type="button" onClick={() => { void inspect(undefined, termIndex); }}>Open selected terms fixture</button>
          <p>Retained synthetic metadata checks only. These examples do not run a convertible valuation or verify current contractual permissions.</p>
        </div>}
      </form>
      {fixtures.length > 0 && <section className="card col" aria-label="Retained HFT reader controls">
        <h2 id="hft-diagnostics">Inspect retained HFT diagnostics</h2>
        <p>Public synthetic transport fixtures from #815. No load generation or latency measurement runs in this reader. Changing the control clears the previous result.</p>
        <label className="col">HFT receipt control<select className="btn" value={fixtureId} onChange={e=>{clear();setFixtureId(e.target.value);}}>
          {fixtures.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}
        </select></label>
        <button className="btn" type="button" onClick={()=>{const f=fixtures.find(f=>f.id===fixtureId);if(f)void inspect(undefined,f);}}>Inspect HFT control</button>
      </section>}
      {busy && <p role="status">Checking manifest and evidence identities…</p>}
      {error && (
        <p className="call wa" role="alert">
          {error}
        </p>
      )}
      {ready && (
        <>
          <div tabIndex={-1} ref={resultHeading} role="status">
            {ready.sourceLabel ?? (ready.example
              ? "Shared synthetic example"
              : "Local file inspection")}{" "}
            · Artifact receipt metadata matched. Current authorization and
            artifact bytes require their source service.
          </div>
          <ReceiptSummary receipt={ready.baseline.receipt} terms={ready.baseline.terms} label="Baseline receipt" headingId="baseline-receipt" />
          {ready.comparison && (
            <>
              <ReceiptSummary
                receipt={ready.comparison.receipt}
                terms={ready.comparison.terms}
                label="Comparison receipt"
                headingId="comparison-receipt"
              />
              <Comparison left={ready.baseline.receipt} right={ready.comparison.receipt} />
            </>
          )}
        </>
      )}
    </div>
  );
}
