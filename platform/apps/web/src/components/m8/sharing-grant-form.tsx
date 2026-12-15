"use client";
// G03-S10 "Who may use it, for what, until when" (#100, #85). No sharing-grant contract or membership read is
// connected: the form checks a draft against the recorded terms of the demo Billing export and a member fixture,
// and keeps the draft in this browser tab only, without the note. It never shows a grant ID and never says anything was granted.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SHARING_CONTEXT, SHARING_LINKS, dayLabel } from "@/lib/m8/provider-sharing";
import {
  BILLING_FIELD_COUNT, DEFAULT_DRAFT, DEFAULT_EXPIRY, FIELD_CHOICES, GRANT_FIELD_LABELS, GRANT_PURPOSES,
  GRANT_STORAGE_KEY, GRANT_TODAY, LAST_START, MEMBERS_AFTER_CHANGE, NOTE_MAX, OFFERED_FIELDS, PROJECT_MEMBERS, TERMS_END,
  checkGrant, dropFormerMembers, fieldsText, grantSummary, longestGrantDays, nameList, parseStoredDraft, storableDraft, purposePermitted,
  type GrantCheck, type GrantDraft, type GrantFieldName, type StoredGrantDraft,
} from "@/lib/m8/sharing-grant";
import methodStyles from "./sharing-methods.module.css";
import styles from "./sharing-grant.module.css";

const FIELD_ID: Record<GrantFieldName, string> = {
  recipient: "grant-recipient", purpose: "grant-purpose", fields: "grant-fields", start: "grant-start", expiry: "grant-expiry", note: "grant-note",
};
const ORDER: readonly GrantFieldName[] = ["recipient", "purpose", "fields", "start", "expiry", "note"];
const REVIEW_HREF = SHARING_LINKS.review;
const GRANTS_HREF = SHARING_LINKS.grants;
const CARDS_HREF = `${SHARING_LINKS.cards}#choose-direct-read`;

export function SharingGrantForm({ example, focusHeading }: { example: "notmember" | null; focusHeading: boolean }) {
  const members = example === "notmember" ? MEMBERS_AFTER_CHANGE : PROJECT_MEMBERS;
  const [draft, setDraft] = useState<GrantDraft>(DEFAULT_DRAFT);
  const [check, setCheck] = useState<GrantCheck | null>(null);
  const [saved, setSaved] = useState<{ text: string; rechecked: boolean } | null>(null);
  const [storeError, setStoreError] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [online, setOnline] = useState(true);
  const summary = useRef<HTMLDivElement>(null);
  const conflictPanel = useRef<HTMLDivElement>(null);
  const firstRecipient = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusHeading) document.getElementById("h-sharing-grant")?.focus();
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    // A kept draft opens as it was saved; anyone no longer in the member list is removed and named.
    const current = example === "notmember" ? MEMBERS_AFTER_CHANGE : PROJECT_MEMBERS;
    let stored: StoredGrantDraft | null = null;
    try { stored = parseStoredDraft(window.sessionStorage.getItem(GRANT_STORAGE_KEY)); } catch { stored = null; }
    // The "recipient left" example needs a draft that names the member who left; the default draft does.
    const start = example === "notmember" && !(stored && dropFormerMembers(stored, current).removed.length) ? DEFAULT_DRAFT : stored;
    if (start) {
      const result = dropFormerMembers(start, current);
      setDraft(result.draft);
      setRemoved(result.removed);
      if (stored && start === stored && !result.removed.length) setSaved({ text: grantSummary(stored), rechecked: stored.rechecked });
    }
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, [example, focusHeading]);

  function update(next: Partial<GrantDraft>) {
    setDraft((d) => ({ ...d, ...next }));
    setSaved(null);
    setStoreError(false);
    // A conflict was judged against the old draft; once the draft changes it no longer applies.
    setCheck((c) => (c?.conflict ? null : c));
  }
  function toggleRecipient(name: string, on: boolean) {
    update({ recipients: on ? PROJECT_MEMBERS.filter((m) => m === name || draft.recipients.includes(m)) : draft.recipients.filter((r) => r !== name) });
  }
  function focusField(name: GrantFieldName) {
    const target = name === "recipient" ? firstRecipient.current : document.getElementById(FIELD_ID[name]);
    target?.focus();
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const result = checkGrant(draft, { members });
    setCheck(result);
    setStoreError(false);
    if (Object.keys(result.errors).length) {
      setSaved(null);
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    if (result.conflict) {
      setSaved(null);
      requestAnimationFrame(() => conflictPanel.current?.focus());
      return;
    }
    const rechecked = navigator.onLine;
    try {
      window.sessionStorage.setItem(GRANT_STORAGE_KEY, JSON.stringify(storableDraft(draft, rechecked)));
    } catch {
      setSaved(null);
      setStoreError(true);
      return;
    }
    setRemoved([]);
    setSaved({ text: grantSummary(draft), rechecked });
  }

  const errors = check?.errors ?? {};
  const problems = ORDER.filter((f) => errors[f]);
  const purposeNo = draft.purpose && !purposePermitted(draft.purpose);
  const help = (name: GrantFieldName, hint: string) => (
    <p id={`${FIELD_ID[name]}-help`} className={`xs ${errors[name] ? "bad-t" : "mu"}`}>{errors[name] ?? hint}</p>
  );

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">Local draft · nothing is granted</span>{" "}
        <span className={`mono ${styles.wrap}`}>
          {SHARING_CONTEXT.datasetId} {SHARING_CONTEXT.datasetName} · {SHARING_CONTEXT.snapshotId} · {SHARING_CONTEXT.policyLabel} · method: direct read in workspace · draft grant (no ID yet)
        </span>
      </p>

      <section className="col" aria-labelledby="h-grant-summary">
        <h2 id="h-grant-summary" className="sm b">Limits from the recorded terms</h2>
        <div className={styles.tiles}>
          {[
            ["Method", "Direct read in workspace"],
            ["Terms end", `${dayLabel(TERMS_END)} (UTC)`],
            ["Longest possible grant from today", `${longestGrantDays()} days`],
            ["Fields offered", `${OFFERED_FIELDS.length} of ${BILLING_FIELD_COUNT}`],
          ].map(([label, value]) => (
            <div className="kpi" key={label}><div className="kl">{label}</div><div className="kv">{value}</div></div>
          ))}
        </div>
      </section>

      {!online && (
        <section className="st warn" aria-labelledby="h-grant-offline">
          <h2 id="h-grant-offline" className="sm b">You are offline</h2>
          <p>Membership and terms cannot be rechecked. You can keep typing; the draft is saved locally and marked &quot;not rechecked&quot;.</p>
          <button type="button" className={`btn s ${styles.action}`} onClick={() => focusField("recipient")}>Keep editing</button>
        </section>
      )}

      {removed.length > 0 && (
        <section className="st warn" role="alert" aria-labelledby="h-grant-left">
          <h2 id="h-grant-left" className="sm b">A recipient is no longer a member of {SHARING_CONTEXT.projectId}</h2>
          <p>
            {nameList(removed)} {removed.length === 1 ? "was" : "were"} in your draft but {removed.length === 1 ? "is" : "are"} not in the current member list.
            {" "}{removed.length === 1 ? "The name is" : "The names are"} removed from the draft and shown here, so the change is visible.
          </p>
          <button type="button" className={`btn s ${styles.action}`} onClick={() => { setRemoved([]); focusField("recipient"); }}>
            Continue with {nameList(draft.recipients) || "no recipient"}
          </button>
        </section>
      )}

      {!saved && !check && !storeError && !removed.length && (
        <section className="st" aria-labelledby="h-grant-editing">
          <h2 id="h-grant-editing" className="sm b">Nothing is saved yet</h2>
          <p>
            The recipient list shows only people who are members of {SHARING_CONTEXT.projectId} now. The purpose list shows
            what {SHARING_CONTEXT.policyLabel} permits, and names what it does not.
          </p>
        </section>
      )}

      {problems.length > 0 && (
        <div ref={summary} tabIndex={-1} className={`call bad col ${styles.summary}`} role="alert" aria-labelledby="h-grant-problems">
          <h2 id="h-grant-problems" className="sm b">
            {problems.length === 1 ? "1 problem to fix before the draft can be kept" : `${problems.length} problems to fix before the draft can be kept`}
          </h2>
          <ul className="sm">
            {problems.map((f) => (
              <li key={f}>
                <a href={`#${FIELD_ID[f]}`} onClick={(e) => { e.preventDefault(); focusField(f); }}>{GRANT_FIELD_LABELS[f]}: {errors[f]}</a>
              </li>
            ))}
          </ul>
          <p className="xs">Nothing was saved. Everything you typed is kept in the form.</p>
          <div className="row">
            {errors.purpose && check?.state === "purposeno" && (
              <button type="button" className={`btn s ${styles.action}`} onClick={() => { update({ purpose: "evaluation" }); document.getElementById(FIELD_ID.purpose)?.focus(); }}>Choose evaluation</button>
            )}
            {errors.expiry && draft.expiry > TERMS_END && (
              <button type="button" className={`btn s ${styles.action}`} onClick={() => { update({ expiry: DEFAULT_EXPIRY }); document.getElementById(FIELD_ID.expiry)?.focus(); }}>
                Use {dayLabel(DEFAULT_EXPIRY)}
              </button>
            )}
          </div>
        </div>
      )}

      {check?.conflict && !problems.length && (
        <div ref={conflictPanel} tabIndex={-1} className={`call wa col ${styles.summary}`} role="alert" aria-labelledby="h-grant-conflict">
          <h2 id="h-grant-conflict" className="sm b">An active grant already covers this</h2>
          <p className="sm">
            {check.conflict.id} (active since {dayLabel(check.conflict.start)}) already gives the same recipients direct read
            of the same fields for the same purpose until {dayLabel(check.conflict.expiry)}. A second identical grant would add nothing. Nothing was saved.
          </p>
          <div className="row"><Link prefetch={false} className={`btn s ${styles.action}`} href={GRANTS_HREF}>Open existing grants</Link></div>
        </div>
      )}

      <form noValidate className={`card ${styles.form}`} onSubmit={save} aria-labelledby="h-grant-form">
        <h2 id="h-grant-form" className="sm b">Draft grant</h2>
        <fieldset className={styles.field} aria-describedby={`${FIELD_ID.recipient}-help`} aria-invalid={!!errors.recipient || undefined}>
          <legend className="sm">Recipient</legend>
          {PROJECT_MEMBERS.map((name, i) => {
            const member = members.includes(name);
            return (
              <label key={name} className={`sm ${styles.check}`}>
                <input ref={i === 0 ? firstRecipient : undefined} id={i === 0 ? FIELD_ID.recipient : undefined} type="checkbox"
                  checked={draft.recipients.includes(name)} disabled={!member}
                  onChange={(e) => toggleRecipient(name, e.target.checked)} />
                {name}{member ? "" : ` · no longer a member of ${SHARING_CONTEXT.projectId}`}
              </label>
            );
          })}
          {help("recipient", `Choose who may read. Only members of ${SHARING_CONTEXT.projectId} can be chosen for this method. ${SHARING_CONTEXT.projectId} members: ${nameList(members)}.`)}
        </fieldset>

        <div className={styles.field}>
          <label className="sm" htmlFor={FIELD_ID.purpose}>Purpose</label>
          <select id={FIELD_ID.purpose} className="btn" value={draft.purpose} aria-invalid={!!errors.purpose}
            aria-describedby={`${FIELD_ID.purpose}-help`} onChange={(e) => update({ purpose: e.target.value })}>
            {GRANT_PURPOSES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {help("purpose", purposeNo
            ? `Training is not permitted by the recorded terms. ${SHARING_CONTEXT.policyLabel} allows evaluation and derived artifacts. The option is listed so you can see it was considered, and it cannot be saved.`
            : `Choose a purpose the recorded terms permit (evaluation or derived artifacts).`)}
        </div>

        <div className={styles.field}>
          <label className="sm" htmlFor={FIELD_ID.fields}>Fields</label>
          <select id={FIELD_ID.fields} className="btn" value={draft.fields} aria-invalid={!!errors.fields}
            aria-describedby={`${FIELD_ID.fields}-help`} onChange={(e) => update({ fields: e.target.value as GrantDraft["fields"] })}>
            <option value="all">{fieldsText("all")}</option>
            <option value="subset">{fieldsText("subset")}</option>
          </select>
          {help("fields", `Choose which fields may be read. Fields you marked sensitive are not offered. All offered: ${FIELD_CHOICES.all.join(", ")}.`)}
        </div>

        <div className={styles.field}>
          <label className="sm" htmlFor={FIELD_ID.start}>Access starts (UTC date, YYYY-MM-DD)</label>
          <input id={FIELD_ID.start} type="text" inputMode="numeric" autoComplete="off" className="btn mono" value={draft.start}
            aria-invalid={!!errors.start} aria-describedby={`${FIELD_ID.start}-help`} onChange={(e) => update({ start: e.target.value.trim() })} />
          {help("start", `Use a real date from today, ${GRANT_TODAY}, to ${LAST_START}, written YYYY-MM-DD.`)}
        </div>

        <div className={styles.field}>
          <label className="sm" htmlFor={FIELD_ID.expiry}>Access ends (UTC date, YYYY-MM-DD)</label>
          <input id={FIELD_ID.expiry} type="text" inputMode="numeric" autoComplete="off" className="btn mono" value={draft.expiry}
            aria-invalid={!!errors.expiry} aria-describedby={`${FIELD_ID.expiry}-help`} onChange={(e) => update({ expiry: e.target.value.trim() })} />
          {help("expiry", `Use a real date after the start and no later than ${TERMS_END}, when the recorded terms end, written YYYY-MM-DD. Access stops at 00:00 UTC on this date.`)}
        </div>

        <div className={styles.field}>
          <label className="sm" htmlFor={FIELD_ID.note}>Note to the recipient (optional)</label>
          <textarea id={FIELD_ID.note} className="btn" rows={3} maxLength={NOTE_MAX} value={draft.note}
            aria-invalid={!!errors.note} aria-describedby={`${FIELD_ID.note}-help`} onChange={(e) => update({ note: e.target.value })} />
          {help("note", `At most ${NOTE_MAX} characters (${draft.note.length} used); do not include personal data. The note is not saved with the draft: it stays only while this page is open.`)}
        </div>

        <p className="xs mu">
          Saving keeps a draft in this browser tab until the tab closes; the note is not kept. The grant exists only after you submit it on the next screen and the service acknowledges it.
        </p>
        <button className={`btn p ${styles.action}`} type="submit">Save draft grant</button>
        {storeError && (
          <div className="call bad col" role="alert" aria-labelledby="h-grant-store-error">
            <h2 id="h-grant-store-error" className="sm b">The draft could not be kept</h2>
            <p className="sm">This browser refused to store it. Nothing was saved. Everything you typed is kept in the form.</p>
          </div>
        )}
        <div role="status" className="col">
          {saved && (
            <div className="call inf col">
              <p className="sm"><b>Draft grant saved in this browser{saved.rechecked ? "" : " · not rechecked"}</b></p>
              <p className="sm">{saved.text} This is a draft. No grant ID exists and nobody can read anything yet.</p>
              {!saved.rechecked && <p className="sm">Saved while offline: membership and terms were not rechecked.</p>}
            </div>
          )}
        </div>
      </form>

      <nav className="acts" aria-label="Grant draft actions">
        {saved && <Link prefetch={false} className={`btn p ${methodStyles.action}`} href={REVIEW_HREF}>Go to save and review</Link>}
        <Link prefetch={false} className={`btn ${methodStyles.action}`} href={CARDS_HREF}>Back to the method cards</Link>
        <Link prefetch={false} className={`btn ${methodStyles.action}`} href={SHARING_LINKS.rights}>Preview rights again</Link>
      </nav>
    </>
  );
}
