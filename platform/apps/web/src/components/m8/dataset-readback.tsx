"use client";
// G03-S14 "Exact version and readback" (#100, #85, #101) on /data?dataset=DS-0131@1.
// No provider write route exists and the web app does not call the dataset read with a caller session, so every
// readback here is a labelled demo example and no request is made. Submitting a grant is held: the commit point
// is shown inline and "Submit the grant" is always disabled with its reason.
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { PROJECT } from "@/lib/m8/fixtures";
import {
  ACKNOWLEDGED, BILLING_POLICY, FULL_VALUE_HELD, PROVIDER, READBACK, READBACK_LINKS, READBACK_STATES, SHARING_CONTEXT,
  compareReadback, dayLabel, readbackSummary, type ReadbackStateKey,
} from "@/lib/m8/provider-sharing";
import { BILLING_FIELD_COUNT, DEFAULT_EXPIRY, OFFERED_FIELDS, PROJECT_MEMBERS, nameList } from "@/lib/m8/sharing-grant";
import styles from "./provider-records.module.css";

const COLUMNS = ["Identity", "Acknowledged by the write", "Returned by the read", "Match"] as const;
const DEMO_GRANT = "GRT-0044";

export function DatasetReadback({ state: key }: { state: ReadbackStateKey }) {
  const state = READBACK[key];
  const readback = state.returned === undefined ? null : compareReadback(ACKNOWLEDGED, state.returned);
  const offersGrant = key === "match" || key === "grantcommit";
  const [open, setOpen] = useState(key === "grantcommit");
  const [status, setStatus] = useState("");
  const reviewButton = useRef<HTMLButtonElement>(null);
  const commitHeading = useRef<HTMLHeadingElement>(null);
  const opened = useRef(false);

  // The readback result is announced once the page is ready; focus stays where the reader is.
  const summary = readback ? readbackSummary(readback) : state.kv.find(([l]) => l === "Readback")?.[1] ?? "";
  useEffect(() => {
    const id = window.setTimeout(() => setStatus(summary), 150);
    return () => window.clearTimeout(id);
  }, [summary]);

  useEffect(() => {
    // Focus returns to the review button only after the commit point was opened; safe if the effect runs twice.
    if (open) {
      opened.current = true;
      commitHeading.current?.focus();
    } else if (opened.current) {
      reviewButton.current?.focus();
    }
  }, [open]);

  function onCommitKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  async function copy(identity: string, acknowledged: string, returned: string) {
    const text = `${identity}: acknowledged ${acknowledged}; returned ${returned}`;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(`Copied ${identity}: the values as shown here.`);
    } catch {
      setStatus(`Could not copy ${identity}: this browser did not allow it. The values are shown in the table.`);
    }
  }

  return (
    <section className="col" aria-labelledby="h-readback" style={{ gap: "14px" }}>
      <div>
        <h2 id="h-readback">Exact version and readback</h2>
        <p className="sm mu">
          After the service acknowledges a write, GeFi reads the version back and compares it, identity by identity, with
          what was acknowledged. Only a version that reads back the same is offered for sharing or for a calculation.
        </p>
      </div>
      <p className="sm mu">
        <span className="chip sim">Demo readback · no service read</span>{" "}
        <span className={`mono ${styles.wrap}`}>{state.context}</span>
      </p>

      <nav aria-label="Readback examples" className="col">
        <p className="xs mu">Example readbacks (demo records)</p>
        <ul className={styles.examples}>
          {READBACK_STATES.map((k) => (
            <li key={k}>
              <Link prefetch={false} className="btn s" href={READBACK_LINKS.example(k)} aria-current={k === key ? "page" : undefined}>
                {READBACK[k].label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className={`card col${state.tone === "error" ? " st err" : state.tone === "warning" ? " st warn" : ""}`} aria-labelledby="h-readback-state">
        <h3 id="h-readback-state" className="b">{state.title}</h3>
        <p className="sm">{state.text}</p>
        <p className="sm mu">{state.task}</p>
        {offersGrant ? (
          <div className="row">
            <button
              ref={reviewButton} type="button" className={`btn p ${styles.action}`}
              aria-expanded={open} aria-controls={open ? "readback-grant-commit" : undefined} onClick={() => setOpen(true)}
            >
              Review the grant for this version
            </button>
          </div>
        ) : state.cta ? (
          <div className="row">
            <Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>
          </div>
        ) : null}
      </section>

      <p role="status" aria-live="polite" className="sm">{status}</p>

      <dl className="kvs sm">
        {state.kv.map(([label, value]) => (
          <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd className={styles.wrap}>{value}</dd></div>
        ))}
      </dl>

      {offersGrant && open && (
        <section id="readback-grant-commit" className="card col" aria-labelledby="h-grant-commit" onKeyDown={onCommitKey}>
          <h3 id="h-grant-commit" ref={commitHeading} tabIndex={-1} className="b">
            Version confirmed. Submit the grant for {SHARING_CONTEXT.snapshotId}?
          </h3>
          <p className="sm">
            Commit point. Submitting would send one grant for this exact version as {PROVIDER.contact} for provider {PROVIDER.id}:
            direct read for {nameList(PROJECT_MEMBERS)}, for evaluation with MDL-0007 v1.3, {OFFERED_FIELDS.length} of {BILLING_FIELD_COUNT} fields,
            ending {dayLabel(DEFAULT_EXPIRY)}. It needs a current enrolment. Access begins only when the service returns a grant
            reference; until then nobody can read anything.
          </p>
          <dl className="kvs sm">
            <dt>Version</dt><dd>{SHARING_CONTEXT.datasetId} {SHARING_CONTEXT.datasetName} · {SHARING_CONTEXT.snapshotId} · {readback ? readbackSummary(readback) : "—"}</dd>
            <dt>Method</dt><dd>Direct read inside the workspace</dd>
            <dt>Recipients</dt><dd>{nameList(PROJECT_MEMBERS)} ({PROJECT.id})</dd>
            <dt>Purpose</dt><dd>Evaluation with MDL-0007 v1.3, permitted by {SHARING_CONTEXT.policyLabel} ({BILLING_POLICY.purpose})</dd>
            <dt>Fields</dt><dd>{OFFERED_FIELDS.length} of {BILLING_FIELD_COUNT}</dd>
            <dt>Access ends</dt><dd>{dayLabel(DEFAULT_EXPIRY)} (UTC)</dd>
            <dt>Provider</dt><dd>{PROVIDER.id}</dd>
          </dl>
          <p id="grant-commit-held" className="sm">
            No grant service is connected, so nothing can be sent and nobody gains access.
          </p>
          <p className="xs mu">Escape closes this review and returns to the readback.</p>
          <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
            <button type="button" className={`btn ${styles.action}`} onClick={() => setOpen(false)}>Back to the readback</button>
            <Link prefetch={false} className={`btn ${styles.action}`} href={READBACK_LINKS.grants}>Open the demo grant record {DEMO_GRANT}</Link>
            <button type="button" className={`btn p ${styles.action}`} disabled aria-describedby="grant-commit-held">Submit the grant</button>
          </div>
        </section>
      )}

      {readback && (
        <div className="col">
          <h3 id="h-readback-table" className="sm b">Readback comparison</h3>
          <div className="tw" role="region" tabIndex={0} aria-label="Readback comparison">
            <table className={`tbl fit sm ${styles.stack}`}>
              <thead><tr>{COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>
                {readback.rows.map((r) => {
                  const held = FULL_VALUE_HELD.includes(r.identity);
                  return (
                    <tr key={r.identity}>
                      <th scope="row">{r.identity}</th>
                      <td data-label={COLUMNS[1]}><span className={`mono ${styles.digest}`}>{r.acknowledged}</span></td>
                      <td data-label={COLUMNS[2]}><span className={`mono ${styles.digest}`}>{r.returned}</span></td>
                      <td data-label={COLUMNS[3]}>
                        <div className={styles.cell}>
                          <b>{r.match}</b>
                          <details className={styles.disclosure}>
                            <summary className="xs">Full value</summary>
                            <p className={`xs ${styles.full}`}>
                              {held
                                ? `Acknowledged ${r.acknowledged}; returned ${r.returned}. This identifier is shown in full.`
                                : "Full 64-character value: not held by this demo; no service digest was read. The shortened values above are placeholders."}
                            </p>
                          </details>
                          <button type="button" className="btn s" onClick={() => copy(r.identity, r.acknowledged, r.returned)} aria-label={`Copy ${r.identity}`}>Copy</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="xs mu">
            Match is Yes only when the two values are identical character for character. Rows that do not match are listed
            first. Exact binding of this recorded snapshot, not a current-use authorization or proof.
          </p>
        </div>
      )}

      {state.cards.length > 0 && (
        <section className="col" aria-labelledby="h-readback-versions">
          <h3 id="h-readback-versions" className="sm b">{SHARING_CONTEXT.datasetId} versions</h3>
          <ul className={styles.cards}>
            {state.cards.map((c) => (
              <li key={c.title} className="card col">
                <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
                  <h4 className="sm b">{c.title}</h4>
                  <span className={`chip ${c.tone}`}>{c.tag}</span>
                </div>
                <dl className="kvs sm">
                  {c.rows.map(([l, v]) => <div key={l} style={{ display: "contents" }}><dt>{l}</dt><dd className={styles.wrap}>{v}</dd></div>)}
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="xs mu">
        No provider write route is connected and this page makes no dataset read, so these are demo examples, not a
        service answer. Current authorization is not evaluated by any service yet.
      </p>

      <nav className="acts" aria-label="Readback actions">
        <Link prefetch={false} className={`btn ${styles.action}`} href={READBACK_LINKS.grants}>Manage grants for this version</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={READBACK_LINKS.inputs}>Open dataset inputs</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={READBACK_LINKS.usage}>Downstream usage</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={READBACK_LINKS.proposal}>Proposal review status for {SHARING_CONTEXT.datasetId}</Link>
      </nav>
    </section>
  );
}
