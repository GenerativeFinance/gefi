"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  PROVIDER_PREVIEW_DATE,
  RIGHTS_UNKNOWN_EXAMPLE,
  RightsBundleError,
  rightsDay,
  rightsErrorCopy,
  rightsFileLimit,
  rightsPreview,
  rightsVerdict,
  sharingHref,
  verifyRightsBundle,
  type RightsBundle,
} from "@/lib/m8/dataset-rights";
import example from "@/lib/m8/dataset-rights-example.json";
import providerExample from "@/lib/m8/dataset-rights-provider-example.json";
import styles from "./dataset-rights.module.css";

const remediation = {
  quarantine: "Quarantine under the supplied terms",
  delete: "Delete under the supplied terms",
  require_review: "Require review under the supplied terms",
};

type State =
  | { kind: "reading" }
  | { kind: "error"; title: string; text: string; task: string }
  | {
      kind: "ready";
      bundle: RightsBundle;
      source: "example" | "provider" | "selected";
      /** The date the preview opened on; "Return to …" goes back to it. */
      opened: string;
    }
  | { kind: "unknown" }
  | null;

type Source = "example" | "provider" | File;

export function DatasetRightsReader() {
  const [state, setState] = useState<State>(null);
  const [date, setDate] = useState("");
  const generation = useRef(0);
  const dateField = useRef<HTMLInputElement>(null);
  const dateValid = z.iso.date().safeParse(date).success;

  async function inspect(source: Source) {
    const current = ++generation.current;
    const file = source instanceof File ? source : null;
    setState({ kind: "reading" });
    let raw: unknown = null;
    try {
      if (file && file.size > rightsFileLimit)
        throw new Error("Choose a metadata file of 1 MiB or less.");
      raw = file
        ? JSON.parse(await file.text())
        : source === "provider"
          ? providerExample
          : example;
      const bundle = await verifyRightsBundle(raw);
      if (generation.current === current) {
        const opened = file
          ? new Date().toISOString().slice(0, 10)
          : source === "provider"
            ? PROVIDER_PREVIEW_DATE
            : bundle.snapshot.body.asOf.slice(0, 10);
        setDate(opened);
        setState({
          kind: "ready",
          bundle,
          source: file ? "selected" : (source as "example" | "provider"),
          opened,
        });
      }
    } catch (error) {
      if (generation.current !== current) return;
      if (error instanceof RightsBundleError || error instanceof z.ZodError || error instanceof SyntaxError) {
        const projectId = (raw as { dataset?: { scope?: { projectId?: unknown } } } | null)?.dataset?.scope?.projectId;
        const code = error instanceof RightsBundleError ? error.code : "not_usable";
        setState({ kind: "error", ...rightsErrorCopy(code, typeof projectId === "string" ? projectId : null, error.message) });
      } else
        setState({
          kind: "error",
          title: "The file could not be checked",
          text: error instanceof Error ? error.message : "The file could not be read.",
          task: "You can still: choose a different file, or load the bundled example.",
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
  const verdict =
    bundle && dateValid ? rightsVerdict(bundle, date + "T00:00:00Z") : null;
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
              void inspect("example");
            }}
          >
            Open synthetic example
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              void inspect("provider");
            }}
          >
            Load the bundled example
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              generation.current++;
              setState({ kind: "unknown" });
            }}
          >
            Open {RIGHTS_UNKNOWN_EXAMPLE.snapshotId} {RIGHTS_UNKNOWN_EXAMPLE.name} (no recorded terms)
          </button>
        </div>
      </form>
      {state?.kind === "reading" && (
        <div role="status" className="card col">
          <p className="b">Checking snapshot and policy identities…</p>
          <p className="sm">
            The browser is recomputing the identities from the file. Nothing is
            sent anywhere.
          </p>
          <dl className="kvs">
            <dt>Recorded terms</dt>
            <dd>Checking…</dd>
            <dt>Current authorization</dt>
            <dd>Not evaluated</dd>
          </dl>
        </div>
      )}
      {state?.kind === "error" && (
        <div role="alert" className="call wa col">
          <p className="b">{state.title}</p>
          <p className="sm">{state.text}</p>
          <p className="sm">{state.task}</p>
        </div>
      )}
      {state?.kind === "unknown" && <RightsUnknown />}
      {state?.kind === "ready" && bundle && (
        <section className="card col" aria-label="Dataset rights preview">
          <h2>{bundle.dataset.name}</h2>
          <p>
            {state.source === "example"
              ? "Synthetic example"
              : state.source === "provider"
                ? "Bundled provider example"
                : "Local metadata files"}{" "}
            · Current provider policy and workspace permission are unavailable
            here.
          </p>
          <p className={"sm mu " + styles.wrap}>
            {bundle.dataset.id} {bundle.dataset.name} ·{" "}
            {bundle.snapshot.body.id} · {bundle.snapshotPolicy.id} v
            {bundle.snapshotPolicy.version}
            {dateValid ? ` · preview date ${rightsDay(date)} (UTC)` : ""} · file
            stays on this device
          </p>
          {verdict && (
            <div
              role="status"
              className={
                "st col" +
                (verdict.key === "revoked"
                  ? " err"
                  : verdict.key === "inactive" || verdict.key === "unavailable"
                    ? " warn"
                    : "")
              }
            >
              <h3 className="sm b">{verdict.title}</h3>
              <p className="sm">{verdict.text}</p>
              <p className="sm mu">{verdict.task}</p>
            </div>
          )}
          {verdict && (
            <dl className={"kvs " + styles.facts}>
              <dt>Recorded terms</dt>
              <dd>{verdict.recordedTerms}</dd>
              {verdict.key !== "revoked" && (
                <>
                  <dt>Terms active</dt>
                  <dd>{verdict.termsActive}</dd>
                  <dt>Retention ends</dt>
                  <dd>{verdict.retentionEnds}</dd>
                </>
              )}
              {verdict.key === "revoked" && (
                <>
                  <dt>Existing outputs</dt>
                  <dd>
                    {remediation[verdict.existingArtifactAction]}; this preview
                    does not carry it out
                  </dd>
                </>
              )}
              <dt>Raw records</dt>
              <dd>{verdict.rawRecords}</dd>
              <dt>Current authorization</dt>
              <dd>{verdict.currentAuthorization} · no service route answers it here</dd>
            </dl>
          )}
          <dl className={"kvs " + styles.facts}>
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
                ref={dateField}
                onChange={(event) => setDate(event.currentTarget.value)}
              />
            </label>
          </div>
          {(verdict?.key === "inactive" || verdict?.key === "unavailable") && (
            <div>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setDate(state.opened);
                  // The button goes with the state it answers; the date field holds the restored date.
                  dateField.current?.focus();
                }}
              >
                Return to {rightsDay(state.opened)}
              </button>
            </div>
          )}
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
                <table
                  className={"tbl " + styles.terms}
                  aria-label="Uses under the recorded terms"
                >
                  <caption>
                    Compatibility with the supplied terms at midnight UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                      <th scope="col">Recorded terms on the preview date</th>
                      <th scope="col">Output allowed</th>
                      <th scope="col">What it means for sharing</th>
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
                        <td data-label="Recorded terms on the preview date">
                          {action.terms}
                        </td>
                        <td data-label="Output allowed">
                          {action.outputAllowed}
                        </td>
                        <td data-label="What it means for sharing">
                          {action.sharingMeaning}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {verdict?.sharing && (
                <p>
                  <Link className="btn" href={verdict.sharing} prefetch={false}>
                    {verdict.key === "revoked"
                      ? "See what this means for sharing"
                      : "Choose a sharing method"}
                  </Link>
                </p>
              )}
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

/** SNP-0029 has no policy bound, so there is nothing to evaluate and no uses table. */
function RightsUnknown() {
  const record = RIGHTS_UNKNOWN_EXAMPLE;
  const sharing = sharingHref(record.datasetId, "norights");
  return (
    <section className="card col" aria-labelledby="h-rights-unknown">
      <h2 id="h-rights-unknown">{record.name}</h2>
      <p className={"sm mu " + styles.wrap}>
        {record.datasetId} {record.name} · {record.snapshotId} · no policy
        recorded · bundled provider record
      </p>
      <div role="status" className="st warn col">
        <h3 className="sm b">{record.title}</h3>
        <p className="sm">{record.text}</p>
        <p className="sm mu">{record.task}</p>
      </div>
      <dl className={"kvs " + styles.facts}>
        <dt>Dataset and snapshot</dt>
        <dd>
          <code>{record.datasetId}</code> · <code>{record.snapshotId}</code>
        </dd>
        <dt>Provider and project</dt>
        <dd>
          {record.providerId} · {record.projectId}
        </dd>
        <dt>Recorded terms</dt>
        <dd>None recorded</dd>
        <dt>Terms active</dt>
        <dd>— · unknown, no policy is bound</dd>
        <dt>Retention ends</dt>
        <dd>— · unknown, no policy is bound</dd>
        <dt>Raw records</dt>
        <dd>{record.rawRecords}</dd>
        <dt>Current authorization</dt>
        <dd>Not evaluated · no service route answers it here</dd>
      </dl>
      {sharing && (
        <p>
          <Link className="btn" href={sharing} prefetch={false}>
            See the sharing methods for it
          </Link>
        </p>
      )}
    </section>
  );
}
