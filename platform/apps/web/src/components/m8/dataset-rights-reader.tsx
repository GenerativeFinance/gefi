"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  rightsFileLimit,
  rightsPreview,
  verifyRightsBundle,
  type RightsBundle,
} from "@/lib/m8/dataset-rights";
import example from "@/lib/m8/dataset-rights-example.json";
import styles from "./dataset-rights.module.css";

const remediation = {
  quarantine: "Quarantine under the supplied terms",
  delete: "Delete under the supplied terms",
  require_review: "Require review under the supplied terms",
};

type State =
  | { kind: "reading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; bundle: RightsBundle; source: "example" | "selected" }
  | null;

export function DatasetRightsReader() {
  const [state, setState] = useState<State>(null);
  const [date, setDate] = useState("");
  const generation = useRef(0);
  const dateValid = z.iso.date().safeParse(date).success;

  async function inspect(file: File | null) {
    const current = ++generation.current;
    setState({ kind: "reading" });
    try {
      if (file && file.size > rightsFileLimit)
        throw new Error("Choose a metadata file of 1 MiB or less.");
      const raw = file ? JSON.parse(await file.text()) : example;
      const bundle = await verifyRightsBundle(raw);
      if (generation.current === current) {
        setDate(
          file
            ? new Date().toISOString().slice(0, 10)
            : bundle.snapshot.body.asOf.slice(0, 10),
        );
        setState({
          kind: "ready",
          bundle,
          source: file ? "selected" : "example",
        });
      }
    } catch (error) {
      if (generation.current === current)
        setState({
          kind: "error",
          message:
            error instanceof Error &&
            !(error instanceof z.ZodError) &&
            !(error instanceof SyntaxError)
              ? error.message
              : "The selected file does not match the shared dataset metadata, snapshot and policy schemas.",
        });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("metadata");
    if (file instanceof File && file.size) await inspect(file);
  }

  const bundle = state?.kind === "ready" ? state.bundle : null;
  const preview =
    bundle && dateValid ? rightsPreview(bundle, date + "T00:00:00Z") : null;
  return (
    <div className="col">
      <form
        className="card col"
        onSubmit={submit}
        aria-busy={state?.kind === "reading"}
      >
        <label className="col">
          Dataset metadata bundle
          <input
            className="btn"
            name="metadata"
            type="file"
            accept=".json,application/json"
            required
            onChange={() => {
              generation.current++;
              setState(null);
            }}
          />
        </label>
        <div className="row">
          <button className="btn p">Inspect selected metadata</button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              void inspect(null);
            }}
          >
            Open synthetic example
          </button>
        </div>
      </form>
      {state?.kind === "reading" && (
        <p role="status">Checking snapshot and policy identities…</p>
      )}
      {state?.kind === "error" && (
        <p role="alert" className="call wa">
          {state.message}
        </p>
      )}
      {state?.kind === "ready" && bundle && (
        <section className="card col" aria-label="Dataset rights preview">
          <h2>{bundle.dataset.name}</h2>
          <p>
            {state.source === "example"
              ? "Synthetic example"
              : "Local metadata files"}{" "}
            · Current provider policy and workspace permission are unavailable
            here.
          </p>
          <dl className="kvs">
            <dt>Dataset and snapshot</dt>
            <dd>
              <code>{bundle.dataset.id}</code> ·{" "}
              <code>{bundle.snapshot.body.id}</code>
            </dd>
            <dt>Provider and project</dt>
            <dd>
              {bundle.dataset.providerId} · {bundle.dataset.scope.projectId}
            </dd>
            <dt>Snapshot time (UTC)</dt>
            <dd>{bundle.snapshot.body.asOf}</dd>
            <dt>Data period (UTC, end exclusive)</dt>
            <dd>
              {bundle.snapshot.body.interval.start} to{" "}
              {bundle.snapshot.body.interval.end}
            </dd>
            <dt>Snapshot digest</dt>
            <dd>
              <code>{bundle.snapshot.snapshotDigest}</code>
            </dd>
            <dt>Content commitment</dt>
            <dd>
              <code>{bundle.snapshot.body.contentDigest}</code>
            </dd>
            <dt>Storage</dt>
            <dd>
              {bundle.dataset.storageBoundary === "participant_local"
                ? "Records stay with the provider"
                : "Tenant storage"}
            </dd>
            <dt>Policy at snapshot</dt>
            <dd>
              {bundle.snapshotPolicy.id} · version{" "}
              {bundle.snapshotPolicy.version}
            </dd>
            <dt>Policy used for preview</dt>
            <dd>
              {bundle.policy.id} · version {bundle.policy.version}
              <br />
              <code>{bundle.policyDigest}</code>
            </dd>
            <dt>Policy dates (UTC)</dt>
            <dd>
              From {bundle.policy.validFrom} through {bundle.policy.expiresAt}{" "}
              (exclusive)
            </dd>
            <dt>Retention ends (UTC)</dt>
            <dd>{bundle.policy.retentionUntil}</dd>
            <dt>Allowed output types in supplied policy</dt>
            <dd>
              {bundle.policy.permittedOutputs
                .map((output) => output.replaceAll("_", " "))
                .join(", ") || "None listed"}
            </dd>
          </dl>
          {bundle.snapshot.body.parentSnapshotId && (
            <p>
              Corrects <code>{bundle.snapshot.body.parentSnapshotId}</code> ·{" "}
              {bundle.snapshot.body.correctionReason}.{" "}
              {bundle.parentSnapshot
                ? "Supplied parent identity matched."
                : "The parent file was not supplied."}
            </p>
          )}
          <details>
            <summary>Recorded data quality</summary>
            <ul>
              {bundle.snapshot.body.quality.map((check) => (
                <li key={check.checkId}>
                  {check.checkId} · {check.status.replaceAll("_", " ")} ·{" "}
                  {check.limitation}
                </li>
              ))}
            </ul>
          </details>
          <div>
            <label className="col">
              Check supplied terms on UTC date
              <input
                type="date"
                value={date}
                className="btn"
                onChange={(event) => setDate(event.currentTarget.value)}
              />
            </label>
          </div>
          {preview ? (
            <>
              {preview.inactive && (
                <p role="status">
                  Existing artifacts ·{" "}
                  {remediation[bundle.policy.existingArtifactAction]}. Follow-up
                  requires the owning service.
                </p>
              )}
              <div
                className="tw"
                tabIndex={0}
                role="region"
                aria-label="Use and disclosure preview"
              >
                <table className={"tbl " + styles.terms}>
                  <caption>
                    Compatibility with the supplied terms at midnight UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                      <th scope="col">Recorded terms</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.actions.map((action) => (
                      <tr key={action.label}>
                        <th scope="row">
                          {action.label}
                          <span className={styles.output}>
                            {action.output.replaceAll("_", " ")}
                          </span>
                        </th>
                        <td>
                          {action.reason ?? "Compatible with supplied terms"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p role="status">
              Select a valid UTC date to check the supplied terms.
            </p>
          )}
          <p>
            Proof scope and privacy guarantees require their own evidence.{" "}
            <Link href="/evidence/proof-profile">
              Read the supported proof profile
            </Link>
            .
          </p>
        </section>
      )}
    </div>
  );
}
