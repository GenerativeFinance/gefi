"use client";
// G03-S11 "Save and review" (#100, #85, #1127). A reading of the drafts kept in this browser. No provider write
// route exists, so the submit button is always disabled and described by its reason; nothing is ever sent, and the
// "submitting" and "no answer" states cannot occur. The draft grant comes from G03-S10 through tab storage (sessionStorage), without its note.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SHARING_CONTEXT } from "@/lib/m8/provider-sharing";
import { GRANT_STORAGE_KEY, nameList, parseStoredDraft, type StoredGrantDraft } from "@/lib/m8/sharing-grant";
import {
  COMMIT_POINT, REVIEW_COLUMNS, REVIEW_LINKS, REVIEW_STORAGE_KEY, REVIEW_SUMMARY, SUBMISSION_AVAILABLE,
  SUBMISSION_UNAVAILABLE_REASON, changedGrantFields, reviewFingerprint, reviewRows,
} from "@/lib/m8/sharing-review";
import tableStyles from "./dataset-versions.module.css";
import styles from "./sharing-grant.module.css";

type Reviewed = { fingerprint: string; draft: StoredGrantDraft | null; confirmed: boolean };

function readReviewed(): Reviewed | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(REVIEW_STORAGE_KEY) ?? "null") as Reviewed | null;
    return v && typeof v.fingerprint === "string" ? { fingerprint: v.fingerprint, draft: v.draft ?? null, confirmed: v.confirmed === true } : null;
  } catch {
    return null;
  }
}
function writeReviewed(value: Reviewed) {
  try { window.sessionStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(value)); } catch { /* storage refused: the review still reads */ }
}
function readDraft(): StoredGrantDraft | null {
  try { return parseStoredDraft(window.sessionStorage.getItem(GRANT_STORAGE_KEY)); } catch { return null; }
}

export function SharingReview() {
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<StoredGrantDraft | null>(null);
  const [changed, setChanged] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [online, setOnline] = useState(true);
  const [announce, setAnnounce] = useState("");
  const confirmBox = useRef<HTMLInputElement>(null);
  // The tick is enabled again only after the re-render; focus it then.
  const focusTick = useRef(false);
  useEffect(() => {
    if (focusTick.current && !changed.length) confirmBox.current?.focus();
    focusTick.current = false;
  }, [changed]);

  useEffect(() => {
    function load(fromOtherTab: boolean) {
      const current = readDraft();
      const reviewed = readReviewed();
      const print = reviewFingerprint(current);
      setDraft(current);
      if (!reviewed) {
        writeReviewed({ fingerprint: print, draft: current, confirmed: false });
        setChanged([]);
        setConfirmed(false);
      } else if (reviewed.fingerprint !== print) {
        // An old review cannot approve new contents: the tick is cleared until the changes are read.
        const fields = changedGrantFields(reviewed.draft, current);
        writeReviewed({ ...reviewed, confirmed: false });
        setChanged(fields);
        setConfirmed(false);
        setAnnounce(`The draft changed after you last reviewed it (${nameList(fields)}). The confirmation tick was cleared.`);
      } else {
        setChanged([]);
        setConfirmed(reviewed.confirmed);
        if (fromOtherTab) setAnnounce("");
      }
      setReady(true);
    }
    load(false);
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    const storage = (e: StorageEvent) => { if (e.key === GRANT_STORAGE_KEY) load(true); };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener("storage", storage);
    };
  }, []);

  function readChanges() {
    writeReviewed({ fingerprint: reviewFingerprint(draft), draft, confirmed: false });
    setChanged([]);
    setAnnounce("Changes read. Tick the confirmation again if the contents are what you mean to submit.");
    focusTick.current = true;
  }
  function tick(on: boolean) {
    setConfirmed(on);
    writeReviewed({ fingerprint: reviewFingerprint(draft), draft, confirmed: on });
  }

  const rows = reviewRows(draft, changed.length ? ["grant"] : []);
  const state = !online ? "offline" : changed.length ? "changed" : "local";

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">Draft review · not a submission</span>{" "}
        <span className={`mono ${styles.wrap}`}>
          {SHARING_CONTEXT.datasetId} {SHARING_CONTEXT.datasetName} · {SHARING_CONTEXT.snapshotId} · {SHARING_CONTEXT.policyLabel} · provider {SHARING_CONTEXT.providerId} · project {SHARING_CONTEXT.projectId}
        </span>
      </p>

      {!ready ? (
        <p className="sm mu">Reading the drafts kept in this browser…</p>
      ) : state === "offline" ? (
        <section className="st warn" aria-labelledby="h-review-state">
          <h2 id="h-review-state" className="sm b">You are offline</h2>
          <p>Nothing can be sent. The draft review stays complete and readable in this browser.</p>
          <a className={`btn s ${styles.action}`} href="#review-contents">Back to draft review</a>
        </section>
      ) : state === "changed" ? (
        <section className="st warn" aria-labelledby="h-review-state">
          <h2 id="h-review-state" className="sm b">The draft changed after you last reviewed it</h2>
          <p>
            Changed in another step: {nameList(changed)}. The table shows the new value, and the confirmation tick is
            cleared so an old review cannot approve new contents.
          </p>
          <button type="button" className={`btn p s ${styles.action}`} onClick={readChanges}>I have read the changes</button>
        </section>
      ) : (
        <section className="st" aria-labelledby="h-review-state">
          <h2 id="h-review-state" className="sm b">This is a local draft review. Nothing has been submitted</h2>
          <p>
            {draft ? "All five parts are held in this browser." : "Four of the five parts are held in this browser; the grant is not drafted yet."} &quot;Submit for provider review&quot; is unavailable: GeFi cannot
            receive provider submissions yet. Nothing has been sent.
          </p>
          <Link prefetch={false} className={`btn s ${styles.action}`} href={REVIEW_LINKS.answers}>See how a submission is answered</Link>
        </section>
      )}
      <p role="status" className="sm">{announce}</p>

      {ready && !draft && (
        <section className="st warn" aria-labelledby="h-review-nogrant">
          <h2 id="h-review-nogrant" className="sm b">No draft grant in this browser</h2>
          <p>The grant part is empty: no draft grant has been saved in this browser. Draft one before reviewing it here.</p>
          <Link prefetch={false} className={`btn s ${styles.action}`} href={REVIEW_LINKS.grant}>Draft the grant</Link>
        </section>
      )}

      <section className="col" aria-labelledby="h-review-summary">
        <h2 id="h-review-summary" className="sm b">What this page is</h2>
        <div className={styles.tiles}>
          {REVIEW_SUMMARY().map(([label, value]) => (
            <div className="kpi" key={label}><div className="kl">{label}</div><div className="kv">{value}</div></div>
          ))}
        </div>
      </section>

      <section className="col" aria-labelledby="h-review-contents" id="review-contents">
        <h2 id="h-review-contents" className="sm b">What would be submitted</h2>
        <div className="tw" role="region" tabIndex={0} aria-label="Contents of the submission">
          <table className={`tbl sm ${tableStyles.stack}`}>
            <thead>
              <tr>{REVIEW_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Edit</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className={styles.wrap}>
                    {row.part}{row.changed && <> <span className="chip wa">Changed</span></>}
                  </th>
                  <td data-label={REVIEW_COLUMNS[1]} className={styles.wrap}>{ready ? row.sent : "—"}</td>
                  <td data-label={REVIEW_COLUMNS[2]} className={styles.wrap}>{row.where}</td>
                  <td data-label={REVIEW_COLUMNS[3]}><span className="mono">{row.write}</span></td>
                  <td data-label={REVIEW_COLUMNS[4]} className={styles.wrap}>{row.after}</td>
                  <td data-label="Edit">
                    <Link prefetch={false} className={`btn s ${styles.action}`} href={row.edit.href}>{row.edit.label}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {draft && !draft.rechecked && <p className="xs mu">The draft grant was saved while offline: membership and terms were not rechecked.</p>}
      </section>

      <section className="card col" aria-labelledby="h-review-commit">
        <h2 id="h-review-commit" className="sm b">Commit point</h2>
        <p className="sm">{COMMIT_POINT}</p>
        <p className="sm" id="review-submit-reason"><b>{SUBMISSION_UNAVAILABLE_REASON}</b></p>
        <label className={`sm ${styles.check}`}>
          <input ref={confirmBox} type="checkbox" checked={confirmed} disabled={!ready || !!changed.length} onChange={(e) => tick(e.target.checked)} />
          I have read all five parts and they are what I mean to submit
        </label>
        <button className={`btn p ${styles.action}`} type="button" disabled={!SUBMISSION_AVAILABLE || !confirmed} aria-describedby="review-submit-reason">
          Submit for provider review
        </button>
      </section>
    </>
  );
}
