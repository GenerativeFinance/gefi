"use client";
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { RunEvidenceStates } from "./run-evidence-states";
import Link from "next/link";
import Form from "next/form";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  APPROVED_CLASSIFICATION,
  CLASSIFICATION_READ_STATES,
  PENDING_CLASSIFICATION_FIXTURE,
  classificationCell,
  classificationReads,
  createMetadataDraft,
  DATASETS,
  draftKeepOutcome,
  LOCAL_DRAFT_LIMIT,
  markingSummary,
  type ClassificationReadState,
  datasetKey,
  datasetPreflight,
  inspectEvidence,
  reconcileMarkings,
  schemaRows,
  sensitiveCategories,
  sensitiveCategoryLabels,
  proposalPurposes,
  proposalStorageBoundaries,
  type DatasetVersion,
  type MetadataDraftInput,
} from "@/lib/m8/data-workspace";
import styles from "./dataset-versions.module.css";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";
import { CATALOGUE_KEYS, DatasetVersionOverview } from "./dataset-version-overview";
import {
  VERSIONS,
  catalogueMetadata,
  draftReadiness,
  versionLabel,
} from "@/lib/m8/dataset-versions";

const CATALOGUE = catalogueMetadata();
const FORM_CLEARED = "The form is clear.";

// Unsaved metadata-draft fields, held in this tab's memory only. /data remounts the workbench when the
// inspected version changes; the draft does not belong to that version, so its typed fields carry over.
// A refresh discards them, as the form says. Keeping the draft or clearing the form drops them.
type UnsavedDraft = { fields: Record<string, string>; markings: Record<string, string> };
let unsavedDraft: UnsavedDraft | null = null;

export function DataWorkbench({
  view,
  selected = "DS-0102@3",
  compare,
}: {
  view: "data" | "federations" | "evidence";
  selected?: string;
  compare?: string;
}) {
  const { datasets, addDataset } = useWorkspace();
  const records = [
    ...CATALOGUE,
    ...DATASETS.filter((d) => !CATALOGUE.some((c) => datasetKey(c) === datasetKey(d))),
    ...datasets,
  ];
  const inCatalogue = CATALOGUE_KEYS.has(selected);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The outcome of the last "Keep" since the fields were last edited; null while nothing was kept since.
  const [keep, setKeep] = useState<
    { kind: "kept" | "duplicate"; dataset: DatasetVersion } | { kind: "limit"; last: DatasetVersion | undefined } | null
  >(null);
  const [editedSinceKeep, setEditedSinceKeep] = useState(false);
  const [classificationRead, setClassificationRead] = useState<ClassificationReadState>("none_recorded");
  const [proof, setProof] = useState(false);
  const [inspected, setInspected] = useState(false);
  const [envelope, setEnvelope] = useState("");
  const [evidenceResult, setEvidenceResult] = useState<ReturnType<
    typeof inspectEvidence
  > | null>(null);
  const [offline, setOffline] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Field-level sensitivity for the draft, keyed by field name; "" means marked but no category chosen yet.
  // Markings survive intermediate schema text while typing: one whose field is absent is set aside
  // (not saved, and named on the page) and applies again if the field returns. Reset clears all.
  const [schemaText, setSchemaText] = useState("");
  const [markings, setMarkings] = useState<Record<string, string>>({});
  const rows = schemaRows(schemaText);
  const { kept: appliedMarkings, dropped: setAside } = reconcileMarkings(markings, rows);
  // A changed marking or schema answers the sensitive-field error, so it no longer
  // describes the fieldset (every category select points at that text).
  function clearSensitiveError() {
    setErrors((current) => {
      if (!current.sensitiveFields) return current;
      const rest = { ...current };
      delete rest.sensitiveFields;
      return rest;
    });
  }
  const [restoredNote, setRestoredNote] = useState("");
  function rememberDraft(nextMarkings: Record<string, string> = markings) {
    if (!form.current) return;
    const fields: Record<string, string> = {};
    new FormData(form.current).forEach((value, name) => { if (typeof value === "string") fields[name] = value; });
    unsavedDraft = { fields, markings: { ...nextMarkings } };
  }
  useEffect(() => {
    const saved = unsavedDraft;
    if (view !== "data" || !saved || !form.current) return;
    for (const [name, value] of Object.entries(saved.fields)) {
      const control = form.current.elements.namedItem(name);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = value;
    }
    setSchemaText(saved.fields.columns ?? "");
    setMarkings(saved.markings);
    setRestoredNote("Unsaved draft fields from earlier in this tab were restored. They are not kept as a draft until you choose Keep.");
  }, [view]);
  useEffect(() => {
    // Category and checkbox changes live in state; remember them only while an unsaved draft exists,
    // so Keep or Clear (which drop it) are not undone by the re-render they cause.
    if (unsavedDraft) rememberDraft(markings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markings]);
  function clearDraftForm() {
    unsavedDraft = null;
    setRestoredNote(FORM_CLEARED);
    setSchemaText("");
    setMarkings({});
    setErrors({});
    setKeep(null);
    setEditedSinceKeep(false);
  }
  const dataset = records.find((dataset) => datasetKey(dataset) === selected);
  const localDraftGone = view === "data" && /^LOCAL-DATA-/.test(selected);
  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setKeep(null);
    const raw = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as MetadataDraftInput;
    const result = createMetadataDraft(raw, appliedMarkings);
    if (!result.ok) {
      setErrors(result.errors);
      const first = Object.keys(result.errors)[0];
      // Focus is moved before the re-render, so find the first uncategorized marking from state.
      const uncategorized = rows.find((row) => row.status === "field" && row.name in appliedMarkings && !appliedMarkings[row.name]);
      (first === "sensitiveFields"
        ? (uncategorized?.status === "field"
            ? form.current?.querySelector<HTMLElement>(`select[aria-label="Category for ${CSS.escape(uncategorized.name)}"]`)
            : form.current?.querySelector<HTMLElement>("#meta-sensitive-help"))
        : (form.current?.elements.namedItem(first) as HTMLInputElement | null)
      )?.focus();
      return;
    }
    setErrors({});
    const outcome = draftKeepOutcome(datasets, result.dataset);
    if (outcome.kind === "limit") {
      // Not a field error: nothing is wrong with the form, the session is full.
      setKeep({ kind: "limit", last: datasets.at(-1) });
      return;
    }
    unsavedDraft = null;
    setRestoredNote("");
    setEditedSinceKeep(false);
    if (outcome.kind === "duplicate") {
      setKeep({ kind: "duplicate", dataset: outcome.existing });
      return;
    }
    addDataset(result.dataset);
    setKeep({ kind: "kept", dataset: result.dataset });
  }
  const marking = markingSummary(rows, markings);
  if (!dataset && !(view === "data" && inCatalogue))
    return (
      <StatePanel
        title="Dataset version unavailable in this session"
        tone="error"
        action={{
          href: "/data?dataset=DS-0102%403",
          label: "Open DS-0102 v3 explicitly",
        }}
      >
        {localDraftGone ? (
          <>
            <p>
              The draft is gone because the tab was reloaded. Drafts live in this tab only. The address still names
              the draft, but it is no longer held and nothing was saved anywhere else.
            </p>
            <dl className="kvs xs">
              <dt>Draft</dt><dd>Gone · the tab was reloaded</dd>
              <dt>Submitted</dt><dd>No · nothing to undo</dd>
              <dt>Uploaded</dt><dd>Nothing</dd>
            </dl>
            <p><Link className="btn s" href="/data#h-prepare-draft">Start the draft again</Link></p>
          </>
        ) : (
          <p>
            The address names a version this session does not hold, for example a local draft after a reload. No
            other version is shown in its place.
          </p>
        )}
      </StatePanel>
    );
  const preflight = dataset ? datasetPreflight(dataset, proof) : null;
  const ready =
    DATASETS.filter((dataset) => datasetPreflight(dataset).metadataCompatible)
      .length - (offline ? 1 : 0);
  const selector = (
    <Form noValidate className="row" action={`/${view}`}>
        <label className="col sm">
          Exact dataset version
          <select className="btn" name="dataset" defaultValue={selected}>
            {!records.some((record) => datasetKey(record) === selected) && (
              <option value={selected}>
                {versionLabel(selected)} · not accessible to this project
              </option>
            )}
            {records.map((record) => {
              const entry = VERSIONS.find((v) => v.key === datasetKey(record));
              return (
                <option key={datasetKey(record)} value={datasetKey(record)}>
                  {record.id} v{record.version} · {record.name}
                  {entry?.supersededBy ? " · superseded" : ""}
                  {record.source === "local_metadata_draft" ? " · local draft" : ""}
                </option>
              );
            })}
          </select>
        </label>
        <button className="btn" type="submit">
          Open dataset version
        </button>
        <FieldsFollowPage values={{ dataset: selected }} />
      </Form>
  );
  return (
    <section className="col" aria-label="Connected dataset and evidence demo">
      {view === "data" && inCatalogue && selector}
      {view === "data" && inCatalogue && (
        <DatasetVersionOverview selectedKey={selected} compareKey={compare} />
      )}
      <div className="call sim">
        <p>
          <b>Metadata-only demo</b> · {versionLabel(selected)}. No raw
          records are loaded or transferred by this UI. Fixture permissions and
          connector health are illustrative, not verified rights or runtime
          guarantees.
        </p>
      </div>
      <nav className="row" aria-label="Dataset journey">
        {(["data", "federations", "evidence"] as const).map((target) => (
          <Link
            className={`btn${target === view ? " p" : ""}`}
            href={`/${target}?dataset=${encodeURIComponent(selected)}`}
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
      {!(view === "data" && inCatalogue) && selector}
      {dataset && !(view === "data" && inCatalogue) && (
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
        {dataset.source === "local_metadata_draft" && <DraftReadiness dataset={dataset} />}
      </section>
      )}
      {view === "data" && (
        <form noValidate ref={form} className="card col" onSubmit={register} onReset={clearDraftForm} onInput={() => { rememberDraft(); setEditedSinceKeep(true); setRestoredNote((note) => note === FORM_CLEARED ? "" : note); }}>
          <h2 className="b" id="h-prepare-draft">Prepare metadata draft</h2>
          <ul className="sm">
            <li><b>Retained:</b> the proposal fields below, in this browser tab&apos;s memory only, including while you inspect another version. Refreshing the tab discards them.</li>
            <li><b>Reads raw records:</b> no. Nothing is uploaded, and no file or connector is read.</li>
            <li><b>Session-local:</b> the LOCAL-DATA identifier, version 1 and the pending-review status.</li>
            <li><b>Before it can be used:</b> provider enrollment, an authorized project, a verified source artifact, a rights policy and a bound snapshot. The provider registration write is unavailable here.</li>
          </ul>
          <p className="sm mu">
            Keeps a LOCAL-DATA proposal for local review. The proposed time and requested purpose record intent.
            Use a non-secret artifact reference. Keep credentials and personal records out of the form.
          </p>
          <p role="status" className="sm">{restoredNote}</p>
          <p role="status" className="sm">
            {(keep === null || editedSinceKeep) && (datasets.length === 0
              ? <><b>Nothing is kept yet.</b> The fields hold what you typed. Until you choose &ldquo;Keep unregistered metadata draft&rdquo; there is no draft, and nothing has left this page.</>
              : <><b>Changes since the last kept draft are not kept yet.</b> They stay in the fields until you choose &ldquo;Keep unregistered metadata draft&rdquo;; nothing has left this page.</>)}
          </p>
          <p className="sm"><a href="#meta-sensitive">Mark sensitive fields first</a></p>
          {Object.keys(errors).length > 0 && (
            <div role="alert" className="call bad">
              Correct the marked metadata fields. {errors._form}
            </div>
          )}
          <div className="g2">
            {Object.entries({
              name: "Dataset name",
              owner: "Metadata owner",
              columns: "Typed schema (name:type:unit, comma-separated)",
              eventTime: "Event time (ISO UTC)",
              availableTime: "Availability time (ISO UTC)",
              publicationTime: "Proposed publication time (ISO UTC)",
              artifactOrigin: "Artifact origin reference",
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
                  onChange={key === "columns" ? (event) => { setSchemaText(event.currentTarget.value); clearSensitiveError(); } : undefined}
                />
                <p className="xs mu" id={`meta-help-${key}`}>
                  {errors[key] ??
                    (key === "columns" ? "For example: amount:number:USD, repaid:boolean:flag."
                      : key === "artifactOrigin" ? "Use a provider batch or source-version identifier. The artifact is not fetched."
                        : key === "publicationTime" ? "Proposed publication must be at or after source availability."
                          : "Proposal metadata for local review.")}
                </p>
              </div>
            ))}
          </div>
          <fieldset className="col sm" id="meta-sensitive" aria-describedby="meta-sensitive-help">
            <legend className="b">Sensitive fields</legend>
            <p className="xs mu" id="meta-sensitive-help" tabIndex={-1}>
              {errors.sensitiveFields ??
                "Mark fields whose values are sensitive. The marking stays in this tab's draft; it is not part of the shared dataset schema and is not sent anywhere."}
            </p>
            <p role="status" className="xs">
              {setAside.length > 0 &&
                `Sensitive marking not applied for ${setAside.join(", ")}: the field is not in the typed schema, so the draft will not keep it. It applies again if the field returns.`}
            </p>
            {rows.length === 0 ? (
              <p className="xs mu">Enter the typed schema above to list its fields here.</p>
            ) : (
              <ul className="col" style={{ listStyle: "none", padding: 0 }} aria-label="Fields in the typed schema">
                {rows.map((row) => {
                  const entry = `Entry ${row.index + 1}`;
                  if (row.status === "empty")
                    return <li key={row.index} className="xs">{entry} is empty. Remove the extra comma; an empty entry cannot be marked.</li>;
                  if (row.status === "malformed")
                    return <li key={row.index} className="xs">{entry} (&ldquo;{row.text.trim()}&rdquo;) is not name:type:unit, so it cannot be marked.</li>;
                  if (row.status === "duplicate")
                    return <li key={row.index} className="xs">{entry} repeats field {row.name} from entry {row.firstIndex + 1}. Remove the repeat; only the first entry can be marked.</li>;
                  const marked = row.name in markings;
                  const missing = marked && !markings[row.name] && !!errors.sensitiveFields;
                  return (
                    <li key={row.index} className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <label className="row" style={{ gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={marked}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            clearSensitiveError();
                            setMarkings((current) => {
                              const next = { ...current };
                              if (checked) next[row.name] = "";
                              else delete next[row.name];
                              return next;
                            });
                          }}
                        />
                        <span>Sensitive: <code>{row.name}</code> <span className="mu">({row.type}, {row.unit})</span></span>
                      </label>
                        <select
                          className="btn"
                          aria-label={`Category for ${row.name}`}
                          value={markings[row.name] ?? ""}
                          disabled={!marked}
                          aria-invalid={missing || undefined}
                          aria-describedby="meta-sensitive-help"
                          onChange={(event) => {
                            const category = event.currentTarget.value;
                            clearSensitiveError();
                            setMarkings((current) => ({ ...current, [row.name]: category }));
                          }}
                        >
                          <option value="">Choose a category</option>
                          {sensitiveCategories.map((category) => (
                            <option key={category} value={category}>{sensitiveCategoryLabels[category]}</option>
                          ))}
                        </select>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          {marking.fields > 0 && (
            <MarkingComparison
              rows={rows}
              markings={markings}
              summary={marking}
              categoryMissing={!!errors.sensitiveFields}
              read={classificationRead}
              onRead={setClassificationRead}
            />
          )}
          <label className="col sm">
            Currency
            <select name="currency" className="btn" defaultValue="USD">
              <option>USD</option>
              <option>EUR</option>
            </select>
          </label>
          <div className="col sm">
            <label htmlFor="meta-storage">Proposed storage boundary</label>
            <select id="meta-storage" name="storageBoundary" className="btn" defaultValue="" aria-invalid={!!errors.storageBoundary} aria-describedby="meta-storage-help">
              <option value="">Choose a storage boundary</option>
              {proposalStorageBoundaries.map((value) => (
                <option key={value} value={value}>{value === "participant_local" ? "Provider-local" : "Tenant storage"}</option>
              ))}
            </select>
            <span id="meta-storage-help" className="xs mu">{errors.storageBoundary ?? "This describes the intended source location."}</span>
          </div>
          <div className="col sm">
            <label htmlFor="meta-purpose">Requested purpose</label>
            <select id="meta-purpose" name="requestedPurpose" className="btn" defaultValue="" aria-invalid={!!errors.requestedPurpose} aria-describedby="meta-purpose-help">
              <option value="">Choose a purpose</option>
              {proposalPurposes.map((value) => (
                <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
              ))}
            </select>
            <span id="meta-purpose-help" className="xs mu">{errors.requestedPurpose ?? "A requested purpose requires separate rights approval."}</span>
          </div>
          <div className="row">
            <button className="btn p" type="submit">Keep unregistered metadata draft</button>
            <button className="btn" type="reset">Clear draft form</button>
            <button className="btn" type="button" disabled aria-describedby="provider-submit-help">Submit to provider review · unavailable</button>
          </div>
          <p className="xs mu" id="provider-submit-help">Provider review submissions need an authenticated registration endpoint. A draft stays unpublished.</p>
          <p className="xs"><Link prefetch={false} href="/data/sharing/review?dataset=DS-0131%401">Go to save and review</Link> to see everything a submission would contain.</p>
          <div role="status">
            {keep?.kind === "kept" && (
              <p className="call inf">
                {keep.dataset.id}@1 retained as an unregistered metadata draft in this session. No records were
                uploaded, connection tested or grant approved.
              </p>
            )}
            {keep?.kind === "duplicate" && (
              <p className="call inf">
                <b>This exact draft is already kept.</b> The session already holds this exact metadata draft
                ({keep.dataset.id}@1); no duplicate was created. Changing any field makes a different draft.
              </p>
            )}
            {keep?.kind === "limit" && (
              <p className="call wa">
                <b>This local session is limited to {LOCAL_DRAFT_LIMIT} metadata drafts.</b> Nothing was added.
                Drafts already kept stay readable. Reloading the tab starts a new local session and discards them all.
              </p>
            )}
          </div>
          {keep && (keep.kind === "limit" ? keep.last : keep.dataset) && (
            <KeptDraftNext dataset={(keep.kind === "limit" ? keep.last : keep.dataset)!} full={keep.kind === "kept"} />
          )}
          {datasets.length > 0 && (
            <ul>
              {datasets.map((record) => (
                <li key={record.id}>
                  <Link href={`/data?dataset=${datasetKey(record)}`}>
                    {record.id} v1 · {record.name}
                  </Link>{" "}
                  · pending local review, unsubmitted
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
          {inspected && preflight && (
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
          <div className="tw" role="region" tabIndex={0} aria-label="Dataset version records and rejections">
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
          <RunEvidenceStates />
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

/**
 * G03-S05: the local marking beside the recorded classification, so the two are never confused. A local draft has
 * never been on the service, so its own answer is "None recorded"; the other read answers of the classification
 * contract (#1127, no route) are a labelled preview. Nothing here ever reads "approved".
 */
function MarkingComparison({ rows, markings, summary, categoryMissing, read, onRead }: {
  rows: ReturnType<typeof schemaRows>;
  markings: Record<string, string>;
  summary: ReturnType<typeof markingSummary>;
  categoryMissing: boolean;
  read: ClassificationReadState;
  onRead: (read: ClassificationReadState) => void;
}) {
  const answer = classificationReads[read];
  const recordMarked = new Set<string>(PENDING_CLASSIFICATION_FIXTURE.marked);
  const tiles: [string, string][] = [
    ["Fields", String(summary.fields)],
    ["Marked sensitive (local)", summary.uncategorised ? `${summary.marked} · ${summary.uncategorised} without a category` : String(summary.marked)],
    ["Not marked", String(summary.notMarked)],
    ...(summary.setAside.length ? [["Marking set aside", `${summary.setAside.join(", ")} · not in the typed schema`] as [string, string]] : []),
    ["Recorded classification", answer.tile],
    categoryMissing ? ["Draft kept", "No · choose a category first"] : ["Approved classification", APPROVED_CLASSIFICATION],
  ];
  return (
    <section className="col sm" aria-labelledby="h-marking-compare">
      <h3 id="h-marking-compare" className="sm b">Your marking beside the recorded classification</h3>
      <div className="g4">
        {tiles.map(([label, value]) => (
          <div className="kpi" key={label}>
            <div className="kl">{label}</div>
            <div className="ks" style={{ fontSize: 14, color: "var(--tx)", overflowWrap: "anywhere" }}>{value}</div>
          </div>
        ))}
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <label className="col sm" htmlFor="classification-read">
          Classification read (demo fixture)
        </label>
        {/* A preview control, not a draft field: it has no name and does not mark the draft as edited. */}
        <select id="classification-read" className="btn" value={read} onInput={(event) => event.stopPropagation()}
          onChange={(event) => onRead(event.currentTarget.value as ClassificationReadState)}>
          {CLASSIFICATION_READ_STATES.map((key) => <option key={key} value={key}>{classificationReads[key].option}</option>)}
        </select>
        {read !== "none_recorded" && <span className="chip sim">Demo fixture · no classification service</span>}
      </div>
      <div role="status" className="xs">
        <p className="b">{answer.title}</p>
        <p className="mu">{answer.text}</p>
      </div>
      <div className="tw" role="region" tabIndex={0} aria-label="Local marking and recorded classification">
        <table className={`tbl sm ${styles.stack}`}>
          <thead>
            <tr><th>Field</th><th>Type</th><th>Unit</th><th>Your local marking</th><th>Recorded classification</th><th>In an aggregate output</th></tr>
          </thead>
          <tbody>
            {rows.flatMap((row) => {
              if (row.status !== "field") return [];
              const marked = row.name in markings;
              const category = markings[row.name] as keyof typeof sensitiveCategoryLabels | undefined;
              return [(
                <tr key={row.index}>
                  <td data-label="Field" className="mono" style={{ overflowWrap: "anywhere" }}>{row.name}</td>
                  <td data-label="Type">{row.type}</td>
                  <td data-label="Unit">{row.unit}</td>
                  <td data-label="Your local marking">
                    {!marked ? "Not marked" : category ? `Sensitive · ${sensitiveCategoryLabels[category]}` : "Sensitive · category missing"}
                  </td>
                  <td data-label="Recorded classification">{classificationCell(read, recordMarked.has(row.name))}</td>
                  <td data-label="In an aggregate output">— · not defined by any sharing method</td>
                </tr>
              )];
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Shown after Keep: what stays local, what is still missing, and where to go next. A plain list, not a region:
 * the region "This draft is not a usable dataset version" belongs to the kept draft's own view.
 */
function KeptDraftNext({ dataset, full }: { dataset: DatasetVersion; full: boolean }) {
  const r = draftReadiness(dataset);
  return (
    <div className="col sm">
      {full && (
        <>
          <p className="b">Session-local only</p>
          <ul className="xs">{r.sessionLocal.map((line) => <li key={line}>{line}</li>)}</ul>
          <p className="b">Still required for registration and use</p>
          <ul className="xs">{r.missingForContract.map((line) => <li key={line}>{line}</li>)}</ul>
        </>
      )}
      <div className="row">
        <Link className="btn" href={`/data?dataset=${encodeURIComponent(datasetKey(dataset))}`}>Open the kept draft</Link>
        {full && <Link className="btn" href="/data/rights">Preview the recorded terms</Link>}
      </div>
    </div>
  );
}

/** What an unregistered draft retains, and what must happen before it is a usable dataset version. */
function DraftReadiness({ dataset }: { dataset: Parameters<typeof draftReadiness>[0] }) {
  const r = draftReadiness(dataset);
  return (
    <section className="col" aria-labelledby="h-draft-readiness">
      <h3 id="h-draft-readiness" className="sm b">This draft is not a usable dataset version</h3>
      <p className="sm">
        Reads raw records: <b>{r.readsRawRecords ? "yes" : "no"}</b>. Only the values typed into the form were kept.
      </p>
      <dl className="kvs xs">
        {[...r.retained, ...r.proposalDetails].map(([label, value]) => (
          <div key={label} style={{ display: "contents" }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h4 className="xs b">Session-local only</h4>
      <ul className="xs">{r.sessionLocal.map((line) => <li key={line}>{line}</li>)}</ul>
      <h4 className="xs b">Still required for registration and use</h4>
      <ul className="xs">{r.missingForContract.map((line) => <li key={line}>{line}</li>)}</ul>
      <h4 className="xs b">Before it can be used in an analysis</h4>
      <ol className="xs">
        {r.steps.map((s) => (
          <li key={s.step}>
            {s.step}. <span className="mu">Server contract: {s.contract}.</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
