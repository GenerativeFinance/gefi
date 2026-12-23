"use client";
// G03-S15 "Grants, refusals and revocation" (#100, #85). No sharing-grant contract, grant read or revoke route is
// connected: every row is a labelled demo record and a revocation can never be sent from here. The revocation
// review is an inline commit point; "Revoke GRT-0044" is always disabled and says why. The "Revoked" example shows
// the demo acknowledgement inside a section that says no request was sent.
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  GRANTS, GRANT_LINKS, GRANT_RECORDS, GRANT_STATES, GRANT_STATE_COPY, REVOCATION, SHARING_CONTEXT,
  dayLabel, directReadPartyFields, grantRows, grantTiles, minuteLabel, revocationEffects, type GrantStateKey,
} from "@/lib/m8/provider-sharing";
import styles from "./provider-records.module.css";

const GRANT_COLUMNS = ["Grant", "Method", "Recipient", "Purpose", "Access", "State"] as const;
const EFFECT_COLUMNS = ["Result", "Used", "Completed", "Stays as it is", "Needs after revocation"] as const;
const REFUSAL_ROW = "REQ-0051";

export function DatasetGrants({ state: requested }: { state: GrantStateKey }) {
  // The revocation review opens over the active list; every other example is its own view.
  const key: GrantStateKey = requested === "confirm" ? "active" : requested;
  const copy = GRANT_STATE_COPY[key];
  const rows = grantRows(copy.view);
  const tiles = grantTiles(key);
  const [reviewing, setReviewing] = useState(requested === "confirm");
  const [status, setStatus] = useState("");
  const rowAction = useRef<HTMLButtonElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const opened = useRef(false);

  const g44 = GRANTS.find((g) => g.id === REVOCATION.grantId)!;
  const g44Row = rows.find((r) => r.id === REVOCATION.grantId)!;
  // Only an active grant can be reviewed for revocation, and not by someone who may not revoke it.
  const canReview = g44Row.state === "active" && key !== "notowner";
  const g44Note = key === "notowner" ? "None · not yours to revoke" : g44Row.state === "revocation_requested" ? "Revocation requested" : "None";
  // Both parties read the fields from the provider's local marking, the same 6 of 8 the grant commit shows.
  const { readable, withheld, total: fieldTotal } = directReadPartyFields();
  const recipients = g44.recipients.join(", ");
  const g44Ack = GRANT_RECORDS[g44.id]?.ack ?? "— · no reference recorded";
  const g44Access = `${dayLabel(g44.start)} to ${dayLabel(g44.expiry)}`;

  useEffect(() => {
    if (key === "revoked" || key === "retry") {
      resultHeading.current?.focus();
      if (key === "revoked") setStatus(`${REVOCATION.grantId} is revoked · ${REVOCATION.ack} (demo record)`);
    }
  }, [key]);

  useEffect(() => {
    if (reviewing) {
      opened.current = true;
      reviewHeading.current?.focus();
    } else if (opened.current) {
      rowAction.current?.focus();
    }
  }, [reviewing]);

  function setReview(open: boolean) {
    setReviewing(open);
    const url = new URL(window.location.href);
    if (open) url.searchParams.set("state", "confirm");
    else url.searchParams.delete("state");
    window.history.replaceState(window.history.state, "", url);
    setStatus(open ? "" : `Revocation review closed. Nothing was sent; ${REVOCATION.grantId} stays active.`);
  }
  function onReviewKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setReview(false);
    }
  }

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">Demo grants · no grant service connected</span>{" "}
        <span className={`mono ${styles.wrap}`}>{copy.context}</span>
      </p>

      <nav aria-label="Grant examples" className="col">
        <p className="xs mu">Example states (demo records)</p>
        <ul className={styles.examples}>
          {GRANT_STATES.map((k) => (
            <li key={k}>
              <Link prefetch={false} className="btn s" href={GRANT_LINKS.example(k)} aria-current={k === requested ? "page" : undefined}>
                {GRANT_STATE_COPY[k].label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {key === "revoked" ? (
        <section className="card col" aria-label="Demo record · no request was sent">
          <p className="xs mu">Demo record · no request was sent</p>
          <h2 id="h-grants-state" ref={resultHeading} tabIndex={-1} className="b">{copy.title}</h2>
          <p className="sm">{copy.text}</p>
          <dl className="kvs sm">
            <dt>Acknowledgement</dt><dd className={styles.ref}>{REVOCATION.ack}</dd>
            <dt>Recorded at</dt><dd>{minuteLabel(REVOCATION.at)}</dd>
            <dt>By</dt><dd>{REVOCATION.by}</dd>
          </dl>
          <p className="sm mu">{copy.task}</p>
          {copy.cta && <div className="row"><Link prefetch={false} className={`btn p ${styles.action}`} href={copy.cta.href}>{copy.cta.label}</Link></div>}
        </section>
      ) : (
        <section
          className={`card col${copy.tone === "error" ? " st err" : copy.tone === "warning" ? " st warn" : ""}`}
          aria-labelledby="h-grants-state" role={key === "retry" ? "alert" : undefined}
        >
          <h2 id="h-grants-state" ref={key === "retry" ? resultHeading : undefined} tabIndex={key === "retry" ? -1 : undefined} className="b">{copy.title}</h2>
          <p className="sm">{copy.text}</p>
          <p className="sm mu">{copy.task}</p>
          {key === "retry" ? (
            <>
              <p id="retry-held" className="sm">
                No revocation service is connected, so nothing can be sent again. {REVOCATION.grantId} is still active · no access changed.
              </p>
              <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
                <Link prefetch={false} className={`btn ${styles.action}`} href={GRANT_LINKS.example("pending")}>Show the pending example</Link>
                <button type="button" className={`btn p ${styles.action}`} disabled aria-describedby="retry-held">Retry the revocation</button>
              </div>
            </>
          ) : key === "pending" ? (
            <>
              <p id="pending-held" className="sm">
                No grant service is connected, so the state cannot be rechecked. {REVOCATION.grantId} is still shown as revocation requested.
              </p>
              <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
                {copy.cta && <Link prefetch={false} className={`btn ${styles.action}`} href={copy.cta.href}>{copy.cta.label}</Link>}
                <button type="button" className={`btn p ${styles.action}`} disabled aria-describedby="pending-held">Check again</button>
              </div>
            </>
          ) : copy.cta ? (
            <div className="row"><Link prefetch={false} className={`btn p ${styles.action}`} href={copy.cta.href}>{copy.cta.label}</Link></div>
          ) : null}
        </section>
      )}

      <p role="status" aria-live="polite" className="sm">{status}</p>

      <section className="col" aria-labelledby="h-grants-summary">
        <h2 id="h-grants-summary" className="sm b">Summary</h2>
        <div className={styles.tiles}>
          {tiles.map((t) => (
            <div className="kpi" key={t.label}><div className="kl">{t.label}</div><div className="kv">{t.value}</div></div>
          ))}
        </div>
      </section>

      <div className="col">
        <h2 id="h-grants-table" className="sm b">Grants on {SHARING_CONTEXT.snapshotId}</h2>
        <div className="tw" role="region" tabIndex={0} aria-label={`Grants on ${SHARING_CONTEXT.snapshotId}`}>
          <table className={`tbl fit sm ${styles.stack}`}>
            <thead><tr>{GRANT_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className={styles.ref}>{r.id}</th>
                  <td data-label="Method">{r.method}</td>
                  <td data-label="Recipient" className={styles.wrap}>{r.recipients}</td>
                  <td data-label="Purpose">{r.purpose}</td>
                  <td data-label="Access">{r.access}</td>
                  <td data-label="State" className={styles.wrap}>{r.stateText}</td>
                  <td data-label="Action">
                    {r.id === REVOCATION.grantId && canReview ? (
                      <button
                        ref={rowAction} type="button" className={`btn s ${styles.action}`}
                        aria-expanded={reviewing} aria-controls={reviewing ? "grant-revocation-review" : undefined} onClick={() => setReview(true)}
                      >
                        Review revocation for {REVOCATION.grantId}
                      </button>
                    ) : r.id === REFUSAL_ROW ? (
                      <Link prefetch={false} className={`btn s ${styles.action}`} href={GRANT_LINKS.example("refused")}>Open refusal {REFUSAL_ROW}</Link>
                    ) : (
                      <span className="xs mu">{r.id === REVOCATION.grantId ? g44Note : "None"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {reviewing && canReview && (
        <section id="grant-revocation-review" className="card col" aria-labelledby="h-revocation-review" onKeyDown={onReviewKey}>
          <h2 id="h-revocation-review" ref={reviewHeading} tabIndex={-1} className="b">{GRANT_STATE_COPY.confirm.title}</h2>
          <div className="row"><button type="button" className={`btn ${styles.action}`} onClick={() => setReview(false)}>Cancel</button></div>
          <p className="sm">{GRANT_STATE_COPY.confirm.text}</p>
          <p className="sm mu">{GRANT_STATE_COPY.confirm.task} The results it affects are listed below. Escape closes this review.</p>
          <p id="revoke-held" className="sm">
            No revocation service is connected, so nothing is sent and {REVOCATION.grantId} stays active.
          </p>
          <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
            <Link prefetch={false} className={`btn ${styles.action}`} href={GRANT_LINKS.example("revoked")}>Show the demo acknowledgement</Link>
            <button type="button" className={`btn d ${styles.action}`} disabled aria-describedby="revoke-held">Revoke {REVOCATION.grantId}</button>
          </div>
        </section>
      )}

      <div className="col">
        <h2 id="h-grants-effects" className="sm b">What revoking {REVOCATION.grantId} affects</h2>
        <div className="tw" role="region" tabIndex={0} aria-label={`What revoking ${REVOCATION.grantId} affects`}>
          <table className={`tbl fit sm ${styles.stack}`}>
            <thead><tr>{EFFECT_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {revocationEffects().map((e) => (
                <tr key={e.result}>
                  <th scope="row" className={styles.wrap}>{e.result}</th>
                  <td data-label={EFFECT_COLUMNS[1]}>{e.used}</td>
                  <td data-label={EFFECT_COLUMNS[2]}>{e.completed}</td>
                  <td data-label={EFFECT_COLUMNS[3]} className={styles.wrap}>{e.stays}</td>
                  <td data-label={EFFECT_COLUMNS[4]}>{e.needs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="xs mu">Each result keeps the exact binding it recorded; its numbers are worked out by the runway model and do not change.</p>
      </div>

      <div className="col">
        <h2 id="h-grants-parties" className="sm b">What each party sees for {REVOCATION.grantId}</h2>
        <div className="tw" role="region" tabIndex={0} aria-label={`What each party sees for ${REVOCATION.grantId}`}>
          <table className={`tbl fit sm ${styles.stack}`}>
            <thead><tr><th scope="col">Fact</th><th scope="col">You (provider)</th><th scope="col">Recipients ({recipients})</th></tr></thead>
            <tbody>
              {([
                ["Grant reference", `${g44.id} · acknowledged ${g44Ack}`, `${g44.id} · acknowledged ${g44Ack}`],
                ["Dataset and exact version", `${SHARING_CONTEXT.datasetId} ${SHARING_CONTEXT.datasetName} · ${SHARING_CONTEXT.snapshotId} · version ${SHARING_CONTEXT.version}`, `${SHARING_CONTEXT.datasetId} ${SHARING_CONTEXT.datasetName} · ${SHARING_CONTEXT.snapshotId} · version ${SHARING_CONTEXT.version}`],
                ["Method", g44Row.method, g44Row.method],
                ["Fields", `${readable.length} of ${fieldTotal}; ${withheld.join(" and ")} withheld`, `${readable.length} fields; ${withheld.length} fields withheld by the provider (${withheld.join(" and ")}): names shown, values never`],
                ["Purpose", g44Row.purpose, g44Row.purpose],
                ["Access", `${g44Access} (UTC)`, `${g44Access} (UTC)`],
                ["Location and copies", "Read in place; nothing copied or downloadable", "Read in place; no download offered"],
                ["Receipt", "One usage record per read, listed under usage", "Each read shows the grant reference it used"],
                ["If revoked", "Grant stays listed as revoked with its reference and time", "Grant reads “Revoked by the provider” with the same reference and time; reads stop"],
              ] as const).map(([fact, mine, theirs]) => (
                <tr key={fact}>
                  <th scope="row">{fact}</th>
                  <td data-label="You (provider)" className={styles.wrap}>{mine}</td>
                  <td data-label="Recipients" className={styles.wrap}>{theirs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="xs mu">
        No sharing-grant contract or revocation route is connected to this page. The grants, refusals and
        acknowledgements are demo records; nothing here can grant, revoke or change access.
      </p>

      <nav className="acts" aria-label="Grant actions">
        <Link prefetch={false} className={`btn ${styles.action}`} href={GRANT_LINKS.usage}>Downstream usage</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={GRANT_LINKS.draft}>Draft another grant</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={GRANT_LINKS.readback}>Exact version and readback</Link>
      </nav>
    </>
  );
}
