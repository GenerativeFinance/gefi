"use client";
import Link from "next/link";
import Form from "next/form";
import { useRef, useState, type FormEvent } from "react";
import {
  createMetadataDraft,
  DATASETS,
  datasetKey,
  datasetPreflight,
  inspectEvidence,
  metadataIdentity,
  type MetadataDraftInput,
} from "@/lib/m8/data-workspace";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";

export function DataWorkbench({
  view,
  selected = "DS-0102@3",
}: {
  view: "data" | "federations" | "evidence";
  selected?: string;
}) {
  const { datasets, addDataset } = useWorkspace();
  const records = [...DATASETS, ...datasets];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState("");
  const [proof, setProof] = useState(false);
  const [inspected, setInspected] = useState(false);
  const [envelope, setEnvelope] = useState("");
  const [evidenceResult, setEvidenceResult] = useState<ReturnType<
    typeof inspectEvidence
  > | null>(null);
  const [offline, setOffline] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dataset = records.find((dataset) => datasetKey(dataset) === selected);
  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as MetadataDraftInput;
    const result = createMetadataDraft(raw);
    if (!result.ok) {
      setErrors(result.errors);
      (
        form.current?.elements.namedItem(
          Object.keys(result.errors)[0],
        ) as HTMLInputElement | null
      )?.focus();
      return;
    }
    setErrors({});
    if (datasets.length >= 50) {
      setErrors({
        _form: "This local session is limited to 50 metadata drafts.",
      });
      return;
    }
    const existing = datasets.find(
      (record) => metadataIdentity(record) === metadataIdentity(result.dataset),
    );
    if (existing) {
      setReceipt(
        `${existing.id}@1 already holds this exact metadata draft; no duplicate was created.`,
      );
      return;
    }
    addDataset(result.dataset);
    setReceipt(
      `${result.dataset.id}@1 retained as an unregistered metadata draft in this session. No records were uploaded, connection tested or grant approved.`,
    );
  }
  if (!dataset)
    return (
      <StatePanel
        title="Dataset version unavailable in this session"
        tone="error"
        action={{
          href: "/data?dataset=DS-0102%403",
          label: "Open DS-0102 v3 explicitly",
        }}
      >
        The exact selected version was not found. A refreshed local metadata
        draft is not replaced by a fixture.
      </StatePanel>
    );
  const preflight = datasetPreflight(dataset, proof);
  const ready =
    DATASETS.filter((dataset) => datasetPreflight(dataset).metadataCompatible)
      .length - (offline ? 1 : 0);
  return (
    <section className="col" aria-label="Connected dataset and evidence demo">
      <div className="call sim">
        <p>
          <b>Metadata-only demo</b> · {dataset.id} v{dataset.version}. No raw
          records are loaded or transferred by this UI. Fixture permissions and
          connector health are illustrative, not verified rights or runtime
          guarantees.
        </p>
      </div>
      <nav className="row" aria-label="Dataset journey">
        {(["data", "federations", "evidence"] as const).map((target) => (
          <Link
            className={`btn${target === view ? " p" : ""}`}
            href={`/${target}?dataset=${encodeURIComponent(datasetKey(dataset))}`}
            key={target}
            aria-current={target === view ? "page" : undefined}
          >
            {target === "data"
              ? "Dataset metadata"
              : target === "federations"
                ? "Federation readiness"
                : "Evidence inspection"}
          </Link>
        ))}
      </nav>
      <Form noValidate className="row" action={`/${view}`}>
        <label className="col sm">
          Exact dataset version
          <select className="btn" name="dataset" defaultValue={selected}>
            {records.map((record) => (
              <option key={datasetKey(record)} value={datasetKey(record)}>
                {record.id} v{record.version} · {record.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" type="submit">
          Open dataset version
        </button>
      </Form>
      <section className="card col">
        <h2 className="b">Version and permitted-use metadata</h2>
        <dl className="kvs sm">
          <dt>Owner / source</dt>
          <dd>
            {dataset.owner} · {dataset.source.replaceAll("_", " ")}
          </dd>
          <dt>Currency / schema</dt>
          <dd>
            {dataset.currency} · {dataset.columns.join(", ")}
          </dd>
          <dt>Event time · UTC</dt>
          <dd>{dataset.eventTime}</dd>
          <dt>Available time · UTC</dt>
          <dd>{dataset.availableTime}</dd>
          <dt>Location</dt>
          <dd>{dataset.location}; no live location attestation</dd>
          <dt>Rights / purpose</dt>
          <dd>
            {dataset.rights.replaceAll("_", " ")} ·{" "}
            {dataset.purpose.replaceAll("_", " ")}
          </dd>
          <dt>License / access</dt>
          <dd>{dataset.license}. No raw dataset download is available.</dd>
          <dt>Downstream fixture</dt>
          <dd>
            MDL-0012 v0.5 / FR-118. A changed version requires new compatibility
            and policy checks.
          </dd>
        </dl>
      </section>
      {view === "data" && (
        <form noValidate ref={form} className="card col" onSubmit={register}>
          <h2 className="b">Prepare metadata draft</h2>
          <p className="sm mu">
            Creates a separate LOCAL-DATA record in browser memory; it does not
            alter DS-0102, grant rights or register a connector. Do not enter
            credentials, personal records or secret URLs.
          </p>
          {Object.keys(errors).length > 0 && (
            <div role="alert" className="call bad">
              Correct the marked metadata fields. {errors._form}
            </div>
          )}
          <div className="g2">
            {Object.entries({
              name: "Dataset name",
              owner: "Metadata owner",
              columns: "Schema column names, comma-separated",
              eventTime: "Event time (ISO UTC)",
              availableTime: "Availability time (ISO UTC)",
              location: "Location description",
              license: "Rights / license reference",
            }).map(([key, label]) => (
              <div className="col" key={key}>
                <label className="sm b" htmlFor={`meta-${key}`}>
                  {label}
                </label>
                <input
                  className="btn"
                  id={`meta-${key}`}
                  name={key}
                  maxLength={256}
                  defaultValue={
                    key === "eventTime"
                      ? "2026-11-30T00:00:00Z"
                      : key === "availableTime"
                        ? "2026-12-01T00:00:00Z"
                        : ""
                  }
                  aria-invalid={!!errors[key]}
                  aria-describedby={`meta-help-${key}`}
                />
                <p className="xs mu" id={`meta-help-${key}`}>
                  {errors[key] ??
                    "Illustrative metadata only; subject to custodian review."}
                </p>
              </div>
            ))}
          </div>
          <label className="col sm">
            Currency
            <select name="currency" className="btn" defaultValue="USD">
              <option>USD</option>
              <option>EUR</option>
            </select>
          </label>
          <button className="btn p" type="submit">
            Keep unregistered metadata draft
          </button>
          {receipt && (
            <p role="status" className="call inf">
              {receipt}
            </p>
          )}
          {datasets.length > 0 && (
            <ul>
              {datasets.map((record) => (
                <li key={record.id}>
                  <Link href={`/data?dataset=${datasetKey(record)}`}>
                    {record.id} v1 · {record.name}
                  </Link>{" "}
                  · pending review, not connected
                </li>
              ))}
            </ul>
          )}
        </form>
      )}
      {view === "federations" && (
        <section className="card col">
          <h2 className="b">MDL-0012 v0.5 · readiness preflight</h2>
          <p className="sm mu">
            Prototype expectation: USD and loan_status_12m. This is not an
            accepted backend schema. Custodian-approved purpose, fresh
            connection, immutable roster and server policy are still required.
          </p>
          <label className="row">
            <input
              type="checkbox"
              checked={proof}
              onChange={(event) => {
                setProof(event.target.checked);
                setInspected(false);
              }}
            />
            Require proof for classifier training
          </label>
          <button
            className="btn"
            type="button"
            onClick={() => setInspected(true)}
          >
            Inspect selected compatibility
          </button>
          {inspected && (
            <div role="status">
              <StatePanel
                title={
                  preflight.metadataCompatible
                    ? "Fixture metadata compatible; execution unavailable"
                    : "Compatibility blocked"
                }
                tone="warning"
              >
                {preflight.reasons.length ? (
                  <ul>
                    {preflight.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    The selected fixture passes these local metadata checks
                    only. No real participant, grant, aggregation or
                    verification service was checked.
                  </p>
                )}
              </StatePanel>
            </div>
          )}
          <h3 className="sm b">Readiness and dropout fixture</h3>
          <label className="row">
            <input
              type="checkbox"
              checked={offline}
              onChange={(event) => setOffline(event.target.checked)}
            />
            Preview Harbor dropout (fixture only)
          </label>
          <p className="sm" role="status">
            {Math.max(0, ready)} of {DATASETS.length} fixture participants pass
            current metadata checks. Quorum 3 required; no round can start.
            Restoring this preview does not reconnect a real participant.
          </p>
          <div className="tw">
            <table className="tbl">
              <caption>
                Each row retains exact dataset version and distinct rejection
                reasons
              </caption>
              <thead>
                <tr>
                  <th>Participant metadata</th>
                  <th>Readiness</th>
                </tr>
              </thead>
              <tbody>
                {DATASETS.map((record) => (
                  <tr key={record.id}>
                    <th scope="row">
                      <Link href={`/data?dataset=${datasetKey(record)}`}>
                        {record.owner} · {record.id} v{record.version}
                      </Link>
                    </th>
                    <td>
                      {offline && record.id === "DS-0102"
                        ? "Offline in dropout preview"
                        : datasetPreflight(record).reasons.join(" ") ||
                          "Fixture metadata compatible; not live readiness"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn" type="button" disabled>
            Start federation · service integration unavailable
          </button>
          <Link className="btn" href="/evidence/proof-profile?workload=classifier">Inspect classifier proof capability</Link>
          <p className="xs mu">
            Raw ledgers are not available to this page. Future clients
            contribute authorized updates; the coordinator receives only
            artifacts explicitly permitted by the accepted protocol. No
            transport, aggregation, differential privacy or ZK guarantee is
            established here.
          </p>
        </section>
      )}
      {view === "evidence" && (
        <section className="card col">
          <h2 className="b">Inspect an illustrative evidence envelope</h2>
          <p className="sm mu">
            Expected context: FR-118 / MDL-0012 v0.5. Parsing metadata is not
            authenticating an artifact or verifying a proof. No arbitrary
            classifier relation is supported by the standalone example.
          </p>
          <label htmlFor="evidence-envelope">
            JSON metadata (maximum 64 KiB; no raw data or secrets)
          </label>
          <textarea
            className="btn resize-none"
            style={{ height: 160 }}
            id="evidence-envelope"
            maxLength={65536}
            value={envelope}
            onChange={(event) => {
              setEnvelope(event.target.value);
              setEvidenceResult(null);
            }}
          />
          <div className="row">
            <button
              className="btn"
              type="button"
              onClick={() => setEvidenceResult(inspectEvidence(envelope))}
            >
              Inspect metadata only
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setEnvelope(
                  JSON.stringify(
                    {
                      runId: "FR-118",
                      modelId: "MDL-0012",
                      modelVersion: "0.5",
                      statementId: "illustrative-only-not-a-proof",
                    },
                    null,
                    2,
                  ),
                );
                setEvidenceResult(null);
              }}
            >
              Load labelled example
            </button>
          </div>
          {evidenceResult && (
            <div
              role={evidenceResult.kind === "malformed" ? "alert" : "status"}
            >
              <StatePanel
                title={evidenceResult.kind.replaceAll("_", " ")}
                tone={evidenceResult.kind === "malformed" ? "error" : "warning"}
              >
                {evidenceResult.message}
              </StatePanel>
            </div>
          )}
          <div className="tw">
            <table className="tbl">
              <caption>
                Capability scope for MDL-0012 / FR-118; no authenticated
                execution receipt supplied
              </caption>
              <thead>
                <tr>
                  <th>Mechanism</th>
                  <th>Current frontend outcome</th>
                </tr>
              </thead>
              <tbody>
                {[
                  [
                    "Raw-data location",
                    "Unknown at runtime; fixture metadata only",
                  ],
                  [
                    "Transport / storage protection",
                    "Not measured by this UI; no connected artifact",
                  ],
                  [
                    "Secure aggregation",
                    "Not integrated with this selected classifier run",
                  ],
                  [
                    "Differential privacy",
                    "Not integrated with this selected classifier run",
                  ],
                  [
                    "ZK computation verification",
                    "Unsupported for this arbitrary classifier; no verifier call",
                  ],
                  [
                    "Statistical evaluation",
                    "EVAL-0440 is a demo reference, not proof or privacy evidence",
                  ],
                ].map(([label, state]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sm mu">
            FZKML-EX-01 remains standalone. Integration requires an authenticated run binding, proof artifact and verifier receipt
            before a real Verified state is possible. This inspector never
            promotes a client-provided status field to verified.
          </p>
        </section>
      )}
    </section>
  );
}
