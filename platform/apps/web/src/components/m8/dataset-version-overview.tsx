"use client";
import Link from "next/link";
import styles from "./dataset-versions.module.css";
import { useEffect, useRef, useState } from "react";
import {
  OUTPUT_LABEL,
  PROJECT_LABEL,
  RESULTS,
  TASK,
  VERSIONS,
  comparisonFor,
  compareVersions,
  currentAuthorization,
  inputStatus,
  missingFields,
  nextAction,
  permittedOutputs,
  readable,
  recordedDecision,
  resultLineage,
  revocationAt,
  resultsFor,
  versionByKey,
  versionLabel,
  versionsOf,
  type CatalogueVersion,
} from "@/lib/m8/dataset-versions";

const short = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-4)}`;
const day = (iso: string) => iso.slice(0, 10);
const q = encodeURIComponent;

export const JOURNEYS = [
  { key: "DS-0102@2", label: "A corrected version replaces an earlier one" },
  { key: "DS-0108@5", label: "Permission expired after a completed run" },
  { key: "DS-0111@2", label: "A schema mismatch blocks a new calculation" },
  { key: "DS-0120@1", label: "A predecessor this project cannot open" },
] as const;

/** Browser date, set after mount so server and client render the same markup. */
function useToday() {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), []);
  return today;
}

function statusChip(v: CatalogueVersion) {
  if (!readable(v)) return <span className="chip bad">Not accessible to this project</span>;
  if (v.supersededBy) return <span className="chip wa">Superseded</span>;
  return <span className="chip ok">Current version</span>;
}

/** The version this document last showed; null until the first render after a full page load. */
let lastShownKey: string | null = null;

export function DatasetVersionOverview({ selectedKey, compareKey }: { selectedKey: string; compareKey?: string }) {
  const today = useToday();
  const heading = useRef<HTMLHeadingElement>(null);
  // Move focus only when the reader opens a different version. Choosing one submits a form that remounts this
  // component, so the previous key is kept per document; on a full page load focus stays at the start (#96).
  useEffect(() => {
    const changed = lastShownKey !== null && lastShownKey !== selectedKey;
    lastShownKey = selectedKey;
    if (changed) heading.current?.focus({ preventScroll: true });
  }, [selectedKey]);
  const v = versionByKey(selectedKey)!;
  const known = RESULTS.find((r) => r.binding.snapshotId === v.snapshot.body.id);
  const compare = comparisonFor(v, compareKey);
  const accessible = readable(v);
  const binding = accessible ? {
    snapshotId: v.snapshot.body.id,
    snapshotDigest: v.snapshot.snapshotDigest,
    schemaDigest: v.snapshot.body.schemaDigest,
    policyDigest: v.snapshot.body.policyDigest,
  } : known?.binding;
  const auth = currentAuthorization(v);
  const action = today ? nextAction(v, today) : null;
  const status = today ? inputStatus(v, today) : null;
  return (
    <section className="col" aria-labelledby="h-selected-version">
      <section className="card col" aria-describedby="selected-version-note">
        <div className="row">
          <h2 ref={heading} id="h-selected-version" className="b" tabIndex={-1}>
            {versionLabel(v.key)}
            {accessible ? ` · ${v.dataset.name}` : ""}
          </h2>
          {statusChip(v)}
          {today && status && status.blockers.length > 0 && readable(v) && !v.supersededBy && (
            <span className="chip bad">Not usable for a new calculation</span>
          )}
        </div>
        <p id="selected-version-note" className="xs mu">
          Synthetic catalogue in the shared dataset contracts. The policy shown is the one recorded when this
          snapshot was created. It is not current authorization.
        </p>
        <dl className="kvs sm">
          <dt>Which version am I viewing?</dt>
          <dd data-question="version">
            {accessible ? (
              <>
                <b className="mono">{versionLabel(v.key)}</b> · as of {day(v.snapshot.body.asOf)}
                {v.supersededBy && <> · superseded by {versionLabel(v.supersededBy)}</>}
                {v.snapshot.body.correctionReason && (
                  <> · corrects {versionLabel(VERSIONS.find((o) => o.snapshot.body.id === v.snapshot.body.parentSnapshotId)?.key ?? v.snapshot.body.parentSnapshotId ?? "")}: {v.snapshot.body.correctionReason}</>
                )}
                {v.predecessor && <> · corrects {versionLabel(v.predecessor.key)}: {v.predecessor.correctionReason}</>}
              </>
            ) : (
              <>
                <b className="mono">{versionLabel(v.key)}</b>{known && <> · binding recorded by {known.id}</>}.
                Its metadata and terms are not shown because {PROJECT_LABEL} cannot read this snapshot.
              </>
            )}
            {binding && <details style={{ marginTop: 8 }}>
              <summary className="xs">Inspect snapshot identity</summary>
              <p className="xs mu">{accessible ? "Exact binding of this recorded snapshot, not a current-use authorization or proof." : `Only the binding already recorded by ${known!.id} is shown. Foreign metadata and policy terms remain unavailable.`}</p>
              <dl className="kvs xs" style={{ overflowWrap: "anywhere" }}>
                <dt>Snapshot ID</dt><dd className="mono">{binding.snapshotId}</dd>
                <dt>Snapshot SHA-256</dt><dd className="mono">{binding.snapshotDigest}</dd>
                <dt>Schema SHA-256</dt><dd className="mono">{binding.schemaDigest}</dd>
                <dt>Recorded policy SHA-256</dt><dd className="mono">{binding.policyDigest}</dd>
              </dl>
            </details>}
          </dd>
          <dt>What financial task does it support?</dt>
          <dd data-question="task">
            {!accessible
              ? "Unknown to this project."
              : missingFields(v).length
                ? <>Not {TASK.label} ({TASK.model}): it is missing {missingFields(v).join(", ")}.</>
                : <>{TASK.label} ({TASK.model}). It has the required fields {TASK.requiredFields.join(", ")}.</>}
          </dd>
          <dt>Which output is permitted?</dt>
          <dd data-question="output">
            {!accessible ? (
              "No recorded terms are available to this project."
            ) : permittedOutputs(v).length ? (
              <>
                {(() => { const t = permittedOutputs(v).map((o) => OUTPUT_LABEL[o]).join(", "); return t[0].toUpperCase() + t.slice(1); })()} only, under recorded terms{" "}
                <span className="mono">{v.recordedPolicy.id}</span> v{v.recordedPolicy.version} for{" "}
                {v.recordedPolicy.permittedUses.join(" and ")}.
                {v.dataset.storageBoundary === "participant_local" && " Raw records stay with the provider."}
              </>
            ) : (
              `None for ${TASK.intendedUse}.`
            )}
          </dd>
          <dt>Can I download raw records?</dt>
          <dd data-question="download">
            {!accessible
              ? "Unavailable. This project cannot read the selected snapshot."
              : v.dataset.storageBoundary === "participant_local"
                ? "Unavailable. Raw records stay with the provider. Only snapshot metadata is shown here."
                : "Unavailable. The dataset API provides metadata and advisory use decisions. Raw records are not served."}
          </dd>
          <dt>When was permission evaluated?</dt>
          <dd data-question="evaluated" className="col">
            {accessible ? (
              <span>
                <b>Recorded policy:</b>{" "}
                {recordedDecision(v, v.snapshot.body.asOf).status} when the snapshot was created ({day(v.snapshot.body.asOf)})
                {today && (
                  <>
                    {"; "}
                    {recordedDecision(v, today).status === "permitted"
                      ? `still permitted by those terms on ${day(today)}`
                      : `blocked on ${day(today)}: ${recordedDecision(v, today).reason}`}{" "}
                    (browser date)
                  </>
                )}
                .
              </span>
            ) : (
              <span><b>Recorded policy:</b> not readable by {PROJECT_LABEL}.</span>
            )}
            {accessible && today && revocationAt(v, today) && (
              <span data-testid="policy-revocation">
                <b>Later policy:</b> <span className="chip bad">Revoked</span>{" "}
                <span className="mono">{v.revocation!.policy.id} v{v.revocation!.policy.version}</span>, recorded{" "}
                {day(v.revocation!.recordedAt)} in this synthetic catalogue. {v.revocation!.reason}. Existing outputs that used this
                version now need: {v.revocation!.policy.existingArtifactAction.replaceAll("_", " ")}.
              </span>
            )}
            <span>
              <b>Current authorization</b> for {PROJECT_LABEL} · {TASK.intendedUse} · {OUTPUT_LABEL[TASK.intendedOutput]}:{" "}
              <span className="chip wa">Not evaluated</span>
            </span>
            <details>
              <summary className="xs">Why current authorization is unavailable</summary>
              <ul className={`xs mu ${styles.bullets}`}>
                {auth.missing.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </details>
          </dd>
          <dt>What can I do next?</dt>
          <dd data-question="next" className="col">
            {status && <span>{status.verdict}</span>}
            {status && status.blockers.length > 0 && (
              <ul className={`xs ${styles.bullets}`}>{status.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            )}
            <span className="row">
              {action ? (
                <Link className={`btn${action.kind === "proceed" ? " p" : ""}`} href={action.href}>
                  {action.label}
                </Link>
              ) : (
                <span className="xs mu">Checking today&apos;s date…</span>
              )}
              {accessible && compare && (
                <Link className="btn" href={`/data?dataset=${q(v.key)}&compare=${q(compare.key)}#compare`}>
                  Compare with {versionLabel(compare.key)}
                </Link>
              )}
            </span>
            {action?.kind === "proceed" && (
              <span className="xs mu">
                The link carries <span className="mono">{v.key}</span>. Execution stays unavailable until current authorization is
                evaluated by the service.
              </span>
            )}
          </dd>
        </dl>
      </section>

      <nav className="card col" aria-labelledby="h-journeys">
        <h2 id="h-journeys" className="sm b">Version situations to check</h2>
        <ul className={`row ${styles.plain}`}>
          {JOURNEYS.map((j) => (
            <li key={j.key}>
              <Link className="btn s" href={`/data?dataset=${q(j.key)}`} aria-current={j.key === v.key ? "page" : undefined}>
                {j.label} · {versionLabel(j.key)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className="card col" id="compare" aria-labelledby="h-compare">
        <h2 id="h-compare" className="sm b">{v.dataset.id} versions</h2>
        <ol className={`tl sm ${styles.timeline}`} aria-label={`${v.dataset.id} version history`}>
          {versionsOf(v.dataset.id).map((o) => (
            <li key={o.key}>
              <span className={`d${!o.supersededBy && readable(o) ? " ok" : ""}`} aria-hidden="true"></span>
              <div>
                {o.key === v.key ? (
                  <b className="mono" aria-current="true">{versionLabel(o.key)} (viewing)</b>
                ) : (
                  <Link className="mono" href={`/data?dataset=${q(o.key)}`}>{versionLabel(o.key)}</Link>
                )}{" "}
                · {readable(o) ? (o.supersededBy ? `superseded · as of ${day(o.snapshot.body.asOf)}` : `current · as of ${day(o.snapshot.body.asOf)}`) : `in another project · not readable by ${PROJECT_LABEL}`}
              </div>
            </li>
          ))}
        </ol>
        {accessible && compareKey && !compare && (
          <p className="sm call wa">The requested comparison is unavailable for this dataset and project.</p>
        )}
        {compare && (() => {
          const d = compareVersions(v, compare);
          return (
            <div className="tw" role="region" tabIndex={0} aria-label="Dataset version comparison">
              <table className="tbl">
                <caption className="xs mu">{versionLabel(v.key)} compared with {versionLabel(compare.key)}</caption>
                <tbody>
                  <tr><th scope="row">As of</th><td>{day(d.asOf[0])} vs {day(d.asOf[1])}</td></tr>
                  <tr><th scope="row">Fields added</th><td>{d.added.join(", ") || "None"}</td></tr>
                  <tr><th scope="row">Fields removed</th><td>{d.removed.join(", ") || "None"}</td></tr>
                  <tr><th scope="row">Correction</th><td>{d.correction ?? "Not a correction of the compared version"}</td></tr>
                  <tr><th scope="row">Recorded terms</th><td>{d.samePolicy ? "Same recorded policy digest" : "Different recorded policies"}</td></tr>
                  <tr><th scope="row">Results comparable</th><td>{d.comparable ? (d.correction ? "Same schema, but corrected history: results on the two versions are not comparable" : "Same schema") : "No: the schemas differ"}</td></tr>
                </tbody>
              </table>
            </div>
          );
        })()}
        {v.predecessor && (
          <p className="sm call wa">
            The predecessor {versionLabel(v.predecessor.key)} belongs to another project. Its metadata cannot be compared from {PROJECT_LABEL};
            only the identifiers recorded by results that used it are shown.
          </p>
        )}
      </section>

      <section className="card col" id={`results-${v.dataset.id}`} aria-labelledby="h-results">
        <h2 id="h-results" className="sm b">Completed results that used {v.dataset.id}</h2>
        {resultsFor(v.dataset.id).length === 0 ? (
          <p className="sm mu">No completed result in this catalogue used {v.dataset.id}.</p>
        ) : (
          <div className="tw" role="region" tabIndex={0} aria-labelledby="h-results">
            <table className={`tbl ${styles.stack}`}>
              <caption className="xs mu">Each row shows the exact binding the result recorded.</caption>
              <thead>
                <tr>
                  <th scope="col">Result</th>
                  <th scope="col">Consumed</th>
                  <th scope="col">Recorded permission at completion</th>
                  <th scope="col">May a new calculation use this input today?</th>
                </tr>
              </thead>
              <tbody>
                {resultsFor(v.dataset.id).map((r) => {
                  const l = today ? resultLineage(r, today) : null;
                  return (
                    <tr key={r.id}>
                      <th scope="row">
                        <span className="mono">{r.id}</span>
                        <div className="xs mu">{r.label} · completed {day(r.completedAt)}</div>
                      </th>
                      <td data-label="Consumed">
                        {l?.consumedKey ? (
                          <Link className="mono" href={`/data?dataset=${q(l.consumedKey)}`}>{versionLabel(l.consumedKey)}</Link>
                        ) : (
                          <span className="mono">{r.binding.snapshotId}</span>
                        )}
                        <div className="xs mu mono">{short(r.binding.snapshotDigest)}</div>
                      </td>
                      <td data-label="Recorded permission at completion">
                        {l === null ? "…" : l.atCompletion ? `${l.atCompletion.status} (${r.use}, ${OUTPUT_LABEL[r.output]})` : `Not readable by ${PROJECT_LABEL}; the result's binding is all that is shown`}
                      </td>
                      <td data-label="May a new calculation use this input today?">
                        {l?.today ? (
                          <>
                            {l.today.blockers.length ? "No" : "Not decided"}
                            <ul className={`xs ${styles.bullets}`}>
                              {(l.today.blockers.length ? l.today.blockers : ["Recorded terms allow it; current authorization not evaluated."]).map((b) => <li key={b}>{b}</li>)}
                              {l.existingArtifactAction && (
                                l.revokedBy ? (
                                  <li>
                                    Under the revocation ({l.revokedBy.policy.id} v{l.revokedBy.policy.version}), {r.id}&apos;s outputs now need:{" "}
                                    {l.existingArtifactAction.replaceAll("_", " ")}.
                                    {l.revokedAfterCompletion && ` ${r.id} completed while the recorded terms permitted it; the result's binding is unchanged.`}
                                  </li>
                                ) : (
                                  <li>Under the recorded terms, {r.id}&apos;s outputs now need: {l.existingArtifactAction.replaceAll("_", " ")}.</li>
                                )
                              )}
                            </ul>
                          </>
                        ) : "…"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

export const CATALOGUE_KEYS = new Set(VERSIONS.map((v) => v.key));
