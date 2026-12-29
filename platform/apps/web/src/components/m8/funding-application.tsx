"use client";

import { useCallback, useEffect, useState } from "react";
import { cashAmountText, cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { contentResponse, DETAIL, explainFunding, exportResponse, fundingResponse, HISTORY, RECORD, STAGE, toUnits, nextRecords, verifyApplicationFile, type Content, type Funding, type Lasting } from "@/lib/m8/funding-records";
import { Table } from "./dataset-parts";
import { ApplicationForm } from "./funding-application-form";
import { FundingDuties } from "./funding-duties";
import { ProjectQuestions } from "./project-questions";
import { Choice, DocumentDigest, Entries, field, lines, submit, Text, useSend, utc } from "./funding-parts";

type Props = { base: string; projectId: string; applicationId: string; onChanged: () => Promise<void>; onError: (code: string) => void; onMessage: (text: string) => void };
type Shown = { funding: Funding; content: Content | null; lasting: Lasting | null; work: boolean; review: boolean };

export function FundingApplication({ base, projectId, applicationId, onChanged, onError, onMessage }: Props) {
  const path = `${base}/applications/${encodeURIComponent(applicationId)}`, [shown, setShown] = useState<Shown | null>(null), [busy, setBusy] = useState(false), send = useSend();
  const read = useCallback(async () => {
    const [funding, work, review] = await Promise.all([cashCall(path, fundingResponse), cashCall(`${path}/working-copy`, contentResponse), cashCall(`${path}/review-copy`, contentResponse)]);
    // Someone who lost access sees nothing of the application, not even what was on the page.
    if (!funding.ok) { setShown(null); onError(funding.error); return; }
    const read = work.ok ? work.data : review.ok ? review.data : null;
    setShown({ funding: funding.data, content: read?.withheld === false ? read : null, lasting: read, work: work.ok, review: review.ok });
  }, [path, onError]);
  useEffect(() => { void read(); }, [read]);
  /** Record one thing, then read everything again, whether or not it was accepted. */
  async function record(part: string, body: unknown, done: string) {
    setBusy(true); onError(""); onMessage("");
    const result = await send(`${path}/${part}`, fundingResponse, body);
    await read(); await onChanged();
    if (result.ok) onMessage(done); else onError(result.error);
    setBusy(false);
  }
  async function makeFile() {
    setBusy(true); onError(""); onMessage("");
    const result = await send(`${path}/exports`, exportResponse);
    if (!result.ok) onError(result.error);
    else if (!result.data.exported) onError(result.data.reasons[0] ?? "not_approved");
    else if (!await verifyApplicationFile(result.data.bytes, result.data.packageDigest)) onError("unexpected_response_shape");
    else {
      const link = document.createElement("a"), address = URL.createObjectURL(new Blob([result.data.bytes], { type: "application/json" }));
      link.href = address; link.download = `${applicationId}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(address), 1000);
      onMessage("The file is saved on your computer. GeFi sent it to nobody. Submit it yourself, then record that here.");
    }
    await read(); await onChanged(); setBusy(false);
  }
  if (!shown) return null;
  const { funding, content, lasting, work, review } = shown, me = funding.readerId, digits = lasting?.minorDigits ?? 2, sequence = funding.history.at(-1)!.sequence, records = nextRecords(funding);
  const mine = funding.history.some(row => row.kind === "package" && row.actorId === me), editable = funding.stage === "draft" || funding.stage === "approved";
  return <article className="col" style={{ gap: 16, minWidth: 0 }} aria-label="Selected application">
    <section className="card col"><h2 className="b">{applicationId}</h2>
      <p className="sm" data-testid="stage"><b>{STAGE[funding.stage]}</b>{DETAIL[funding.detail] && ` ${DETAIL[funding.detail]}`}</p>
      {editable && funding.reasons.length > 0 && <><h3 className="b sm">Before a file can be made</h3><ul className="sm" aria-label="Before a file can be made">{funding.reasons.map(code => <li key={code} style={{ overflowWrap: "anywhere" }}>{explainFunding(code)}</li>)}</ul></>}
      {funding.submission?.award && <><p className="sm">Award on record: {formatMinor(funding.submission.award.minor, digits, funding.submission.award.currency)}. This is not money in the bank, and cash in GeFi does not change.</p>
        {[...funding.submission.award.restrictions, ...funding.submission.award.outstandingConditions.map(text => `Still open: ${text}`)].length > 0 && <ul className="sm" aria-label="Award terms">{funding.submission.award.restrictions.map(text => <li key={text}>{text}</li>)}{funding.submission.award.outstandingConditions.map(text => <li key={text}>Still open: {text}</li>)}</ul>}</>}
      {funding.submission?.lateReceipt && <p className="sm">A receipt arrived after the outcome was known.</p>}
      {content ? <FunderView content={content} digits={digits} /> : <p className="sm">{lasting ? "The permission to use the data behind these amounts has ended, so they are no longer shown and no file can be made. What was agreed with the funder stays below." : "You can see where this application stands, but not what is in it."}</p>}
      <details><summary className="sm">History</summary><ol className="sm">{funding.history.map(row => <li key={row.sequence} style={{ overflowWrap: "anywhere" }}>{HISTORY[row.kind] ?? row.kind} · {utc(row.at)} · {row.actorId === me ? "you" : <code className="xs">{row.actorId}</code>}</li>)}</ol></details>
    </section>
    {content && work && editable && <section className="card col" aria-labelledby="prepare"><h2 className="b" id="prepare">Prepare</h2>
      <details><summary className="sm b">Check the call</summary><NoticeForm content={content} digits={digits} busy={busy} onSave={body => record("notices", body, "The call is recorded as you found it.")} /></details>
      <details><summary className="sm b">Correct the application</summary><ApplicationForm key={content.packageDigest} base={base} projectId={projectId} me={me} before={content.application} cited={{ raw: content.fundingGap, sha256: content.application.fundingGapRunDigest, currency: content.application.requested.currency, digits }} onError={onError}
        onSaved={async () => { await read(); await onChanged(); onMessage("The corrected version is saved. It needs a new review."); }} /></details>
      <button type="button" className="btn p wrap" disabled={busy || funding.reasons.length > 0} onClick={() => void makeFile()}>Make the file for the funder</button>
      {!funding.submission && <details><summary className="sm b">Drop this application</summary><form className="col" onSubmit={submit(form => record("withdrawal", { reason: field(form, "reason") }, "Withdrawn."))}><label className="col sm">Reason<input className="btn" name="reason" required maxLength={4000} /></label><button className="btn wrap" disabled={busy}>Withdraw for good</button></form></details>}
    </section>}
    {content && review && editable && !mine && <section className="card col" aria-labelledby="review"><h2 className="b" id="review">Review what the funder would get</h2><ReviewForm key={content.packageDigest} busy={busy} onSave={body => record("reviews", { ...body, packageDigest: content.packageDigest }, "Your decision is recorded for exactly this version.")} /></section>}
    {(work || review) && <ProjectQuestions key={funding.packageDigest} projectId={projectId} type="funding_application" id={applicationId} onChanged={() => { void read(); void onChanged(); }} />}
    {lasting && work && records.length > 0 && (content || funding.submission) && <section className="card col" aria-labelledby="outside"><h2 className="b" id="outside">Record what happened outside GeFi</h2>
      <OutsideForm key={sequence} content={lasting} funding={funding} records={records} digits={digits} busy={busy} onSave={body => record("submissions", { id: `event-${sequence + 1}`, ...body }, "Recorded. GeFi contacted nobody.")} /></section>}
    {lasting && funding.submission?.award && <FundingDuties funding={funding} content={lasting} work={work} busy={busy} onRecord={record} />}
  </article>;
}

function FunderView({ content: { preview, application, notice }, digits }: { content: Content; digits: number }) {
  const money = (minor: string) => formatMinor(minor, digits, preview.requested.currency);
  return <div className="col" role="group" aria-label="What the funder would get" style={{ minWidth: 0 }}>
    <h3 className="b sm">What the funder would get</h3>
    <p className="sm">{application.applicantId} asks {application.audienceId} for {money(preview.requested.minor)} and adds {money(preview.matchMinor)}. Call {application.notice.id}, version {application.notice.revision}.</p>
    <Table label="Budget" head={["What", "Amount", "Paid from"]} rows={preview.budget.map(row => [row.label, money(row.minor), row.funding === "match" ? "Own contribution" : "Requested"])} />
    <ul className="sm" aria-label="Milestones">{preview.milestones.map(row => <li key={row.id}>{row.id}: due {row.dueOn}</li>)}</ul>
    {preview.claims.length > 0 && <ul className="sm" aria-label="Statements">{preview.claims.map((row, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{row.text} <span className="xs mu">Source {row.sourceDigest === application.fundingGapRunDigest ? "the calculation" : row.sourceDigest.slice(0, 8)}</span></li>)}</ul>}
    {preview.attachments.length > 0 && <ul className="sm" aria-label="Documents">{preview.attachments.map(row => <li key={row.id}>{row.id} <code className="xs">{row.sha256.slice(0, 8)}</code></li>)}</ul>}
    {notice && <p className="sm">The call when it was last checked: {notice.notice.state}, until {utc(notice.notice.deadline)}, at most {formatMinor(notice.notice.ceilingMinor, digits, notice.notice.currency)}.</p>}
  </div>;
}

function NoticeForm({ content: { application, notice }, digits, busy, onSave }: { content: Content; digits: number; busy: boolean; onSave: (body: unknown) => Promise<void> }) {
  const [problem, setProblem] = useState(""), { currency } = application.requested;
  return <form className="col" onSubmit={submit(form => {
    const ceiling = toUnits(field(form, "ceiling"), digits);
    if (ceiling === null || ceiling === "0") return setProblem(`Enter the most this call gives, with at most ${digits} decimals.`);
    setProblem("");
    return onSave({ notice: { id: application.notice.id, revision: field(form, "revision"), state: field(form, "state"), deadline: `${field(form, "deadline")}:00Z`, currency: field(form, "currency"), ceilingMinor: ceiling }, sourceDigest: field(form, "source") });
  })}>
    <p className="sm">Enter what the funder&apos;s own page says today.</p>
    <label className="col sm">Version of the call<input className="btn" name="revision" required defaultValue={application.notice.revision} maxLength={128} pattern="[A-Za-z0-9_\-]+" /></label>
    <Choice label="The call is" name="state" options={{ open: "Open", closed: "Closed", withdrawn: "Withdrawn" }} empty="Choose" />
    <label className="col sm">Deadline, in UTC<input className="btn" type="datetime-local" name="deadline" required defaultValue={notice?.notice.deadline.slice(0, 16)} /></label>
    <label className="col sm">Currency of the call<input className="btn" name="currency" required defaultValue={currency} pattern="[A-Z]{3}" /></label>
    <label className="col sm">Most this call gives<input className="btn" name="ceiling" inputMode="decimal" required defaultValue={notice ? cashAmountText(notice.notice.ceilingMinor, digits) : ""} /></label>
    <DocumentDigest label="Saved copy of the call" name="source" />
    {problem && <p className="sm" role="alert">{problem}</p>}<button className="btn wrap" disabled={busy}>Record the call</button></form>;
}

type Condition = { id: string; due: string; met: string };
function ReviewForm({ busy, onSave }: { busy: boolean; onSave: (body: object) => Promise<void> }) {
  const [conditions, setConditions] = useState<Condition[]>([]);
  return <form className="col" onSubmit={submit(form => onSave({ decision: field(form, "decision"), reason: field(form, "reason"), conditions: conditions.map(row => ({ id: row.id, dueAt: `${row.due}T23:59:59Z`, met: row.met === "yes" })), dissent: lines(field(form, "dissent")) }))}>
    <Choice label="Your decision" name="decision" options={{ approve: "Approve", reject: "Reject" }} empty="Choose" />
    <label className="col sm">Reason<input className="btn" name="reason" required maxLength={4000} /></label>
    <Entries title="Conditions" one="Condition" rows={conditions} onChange={setConditions} blank={(): Condition => ({ id: "", due: "", met: "" })}>{(row, set) => <><Text label="Name" value={row.id} maxLength={128} pattern="[A-Za-z0-9_\-]+" placeholder="Letters, digits and dashes" onChange={id => set({ id })} />
      <Text label="Due" type="date" value={row.due} onChange={due => set({ due })} /><Choice label="Met now?" options={{ no: "No. No file can be made until I review again", yes: "Yes" }} empty="Choose" value={row.met} onChange={met => set({ met })} /></>}</Entries>
    <label className="col sm">Doubts to keep on record, one per line<textarea className="btn" name="dissent" rows={2} /></label>
    <button className="btn p wrap" disabled={busy}>Record decision</button></form>;
}

function OutsideForm({ content, funding, records, digits, busy, onSave }: { content: Lasting; funding: Funding; records: string[]; digits: number; busy: boolean; onSave: (body: object) => Promise<void> }) {
  const [kind, setKind] = useState(records.length === 1 ? records[0]! : ""), [problem, setProblem] = useState(""), { stated } = content, first = kind === "submission_stated", check = kind === "acknowledgment_checked", award = kind === "award_recorded" || kind === "award_amended";
  const submissionId = first ? `submission-${funding.history.at(-1)!.sequence + 1}` : funding.submission!.submissionId;
  const save = submit(form => {
    const externalReference = field(form, "reference"), common = { kind, submissionId, externalReference, evidenceDigest: field(form, "evidence"), occurredAt: new Date(`${field(form, "at")}Z`).toISOString(), sourceTimeZone: field(form, "zone") };
    setProblem("");
    if (first) return onSave({ ...common, packageDigest: content.packageDigest, noticeRevision: content.noticeRevision, replaces: funding.submission?.submissionId ?? null });
    if (check) {
      const same = field(form, "file") === "yes", matches = same && externalReference === stated!.externalReference, note = field(form, "discrepancy");
      if (!matches && !note) return setProblem("The receipt differs from the submission. Say what differs.");
      return onSave({ ...common, packageDigest: same ? stated!.packageDigest : field(form, "other"), matches, discrepancy: matches ? null : note });
    }
    if (!award) return onSave(common);
    const amount = toUnits(field(form, "amount"), digits);
    if (amount === null || amount === "0") return setProblem(`Enter the award with at most ${digits} decimals.`);
    return onSave({ ...common, amount: { currency: content.currency, minor: amount }, ...(kind === "award_recorded" && { restrictions: lines(field(form, "restrictions")) }), outstandingConditions: lines(field(form, "conditions")), acceptedTermsDigest: field(form, "terms") || null });
  });
  const [sameFile, setSameFile] = useState("");
  return <form className="col" onSubmit={save}>
    <Choice label="What happened" options={Object.fromEntries(records.map(key => [key, RECORD[key]!]))} empty="Choose" value={kind} onChange={setKind} />
    {kind && <>
      {check && <p className="sm">Copy the reference from the funder&apos;s receipt, not from this page. Whoever recorded the submission cannot check it.</p>}
      <label className="col sm">The funder&apos;s reference<input key={kind} className="btn" name="reference" required maxLength={200} defaultValue={first || check ? "" : stated?.externalReference} /></label>
      <label className="col sm">When, in UTC<input className="btn" type="datetime-local" step={1} name="at" required /></label>
      <label className="col sm">Time zone of the funder<input className="btn" name="zone" required defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} /></label>
      <DocumentDigest label={check ? "The receipt" : "Proof"} name="evidence" />
      {check && <><Choice label="Does the receipt name the file that was submitted?" name="file" options={{ yes: "Yes", no: "No, another file" }} empty="Choose" value={sameFile} onChange={setSameFile} />
        {sameFile === "no" && <DocumentDigest label="The file the receipt names" name="other" />}<label className="col sm">What differs, if anything<input className="btn" name="discrepancy" maxLength={4000} /></label></>}
      {award && <><label className="col sm">Amount awarded in {content.currency}<input className="btn" name="amount" inputMode="decimal" required /></label>
        {kind === "award_recorded" && <label className="col sm">What it may be spent on, one rule per line<textarea className="btn" name="restrictions" rows={2} /></label>}
        <label className="col sm">Conditions still open, one per line<textarea className="btn" name="conditions" rows={2} /></label><DocumentDigest label="The accepted terms, if both sides accepted them" name="terms" required={false} /></>}
      {problem && <p className="sm" role="alert">{problem}</p>}
      <button className="btn wrap" disabled={busy}>Record it</button></>}
  </form>;
}
