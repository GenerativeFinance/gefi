"use client";

import { useState } from "react";
import { cashAmountText } from "@/lib/m8/authorized-cash";
import { fundingResponse, toUnits, type Application, type Funding } from "@/lib/m8/funding-records";
import { Check, Choice, DocumentDigest, Entries, submit, Text, useSend } from "./funding-parts";

const SHARE = { permitted: "May be shared", confidential: "Confidential: leave it out", unlicensed: "No right to share: leave it out" } as const;
type Share = keyof typeof SHARE;
type Line = { label: string; amount: string; funding: "requested" | "match"; confidential: boolean };
type Claim = { text: string; source: "calculation" | "document" | "none"; digest: string; ownerId: string; disclosure: Share; generated: boolean; reviewed: boolean };
type Attachment = { id: string; sha256: string; disclosure: Share; required: boolean };
/** What the calculation behind the application gives: its digest, its currency, and the exact stored result. */
export type Cited = { raw: Record<string, unknown>; sha256: string; currency: string; digits: number };

/** #1571: save a new application, or a corrected version of one. Nothing is sent to a funder. */
export function ApplicationForm({ base, projectId, me, cited, before, start, onSaved, onError }: { base: string; projectId: string; me: string; cited: Cited; before?: Application; /** The call a person chose from the shortlist. */ start?: { id: string; revision: string; funderId: string }; onSaved: (saved: Funding) => Promise<void> | void; onError: (code: string) => void }) {
  const text = (minor: string) => cashAmountText(minor, cited.digits), send = useSend();
  const [head, setHead] = useState({ id: before?.id ?? "", applicantId: before?.applicantId ?? "", audienceId: before?.audienceId ?? start?.funderId ?? "fictional-", call: before?.notice.id ?? start?.id ?? "", revision: before?.notice.revision ?? start?.revision ?? "", requested: before ? text(before.requested.minor) : "", match: before ? text(before.matchMinor) : "0" });
  const [budget, setBudget] = useState<Line[]>(before?.budget.map(row => ({ label: row.label, amount: text(row.minor), funding: row.funding, confidential: row.confidential })) ?? [{ label: "", amount: "", funding: "requested", confidential: false }]);
  const [milestones, setMilestones] = useState(before?.milestones ?? [{ id: "", dueOn: "" }]);
  const [claims, setClaims] = useState<Claim[]>(before?.claims.map(row => ({ text: row.text, source: row.sourceDigest === null ? "none" : row.sourceDigest === before.fundingGapRunDigest ? "calculation" : "document", digest: row.sourceDigest ?? "", ownerId: row.ownerId, disclosure: row.disclosure, generated: row.generated, reviewed: row.reviewed })) ?? []);
  const [files, setFiles] = useState<Attachment[]>(before ? [...before.attachments.map(row => ({ ...row, required: before.requiredAttachmentIds.includes(row.id) })), ...before.requiredAttachmentIds.filter(id => !before.attachments.some(row => row.id === id)).map((id): Attachment => ({ id, sha256: "", disclosure: "permitted", required: true }))] : []);
  const [problem, setProblem] = useState(""), [busy, setBusy] = useState(false);
  const put = (change: Partial<typeof head>) => setHead({ ...head, ...change }), name = { maxLength: 128, pattern: "[A-Za-z0-9_\\-]+", placeholder: "Letters, digits and dashes" };

  async function save() {
    const requested = toUnits(head.requested, cited.digits), match = toUnits(head.match, cited.digits), amounts = budget.map(row => toUnits(row.amount, cited.digits));
    if (requested === null || match === null || amounts.some(row => row === null || row === "0") || requested === "0") return setProblem(`Enter each amount as a number above zero with at most ${cited.digits} decimals. Your own contribution may be zero.`);
    for (const rows of [milestones, files]) if (new Set(rows.map(row => row.id)).size !== rows.length) return setProblem("Give each milestone and each document its own name.");
    if (!budget.length || !milestones.length) return setProblem("Add at least one budget line and one milestone.");
    const application: Application = { id: head.id, projectId, applicantId: head.applicantId, preparedBy: me, audienceId: head.audienceId, notice: { id: head.call, revision: head.revision }, fundingGapRunDigest: cited.sha256, requested: { currency: cited.currency, minor: requested }, matchMinor: match,
      budget: budget.map((row, i) => ({ id: `line-${i + 1}`, label: row.label.trim(), minor: amounts[i]!, funding: row.funding, confidential: row.confidential })), milestones,
      claims: claims.map((row, i) => ({ id: `statement-${i + 1}`, text: row.text.trim(), sourceDigest: row.source === "calculation" ? cited.sha256 : row.source === "document" && row.digest ? row.digest : null, ownerId: row.ownerId, disclosure: row.disclosure, generated: row.generated, reviewed: row.reviewed })),
      attachments: files.filter(row => row.sha256).map(({ id, sha256, disclosure }) => ({ id, sha256, disclosure })), requiredAttachmentIds: files.filter(row => row.required).map(row => row.id) };
    setProblem(""); setBusy(true); onError("");
    const result = await send(`${base}/applications`, fundingResponse, { application, fundingGap: cited.raw });
    setBusy(false);
    if (result.ok) await onSaved(result.data); else onError(result.error);
  }
  return <form className="col" aria-label={before ? "Correct the application" : "New application"} onSubmit={submit(save)}>
    <p className="sm">Only a fictional funder can be used for now. Nothing is sent to anyone.</p>
    {!before && <Text label="Name of this application" value={head.id} onChange={id => put({ id })} {...name} />}
    <Text label="Applicant" value={head.applicantId} onChange={applicantId => put({ applicantId })} {...name} /><Text label="Funder" value={head.audienceId} onChange={audienceId => put({ audienceId })} {...name} pattern="(fictional|synthetic)-[A-Za-z0-9_\-]+" />
    <Text label="Call" value={head.call} onChange={call => put({ call })} {...name} /><Text label="Version of the call" value={head.revision} onChange={revision => put({ revision })} {...name} />
    <Text label={`Amount requested in ${cited.currency}`} value={head.requested} inputMode="decimal" onChange={requested => put({ requested })} /><Text label={`Your own contribution in ${cited.currency}`} value={head.match} inputMode="decimal" onChange={match => put({ match })} />
    <Entries title="Budget" one="Line" least={1} rows={budget} onChange={setBudget} blank={(): Line => ({ label: "", amount: "", funding: "requested", confidential: false })}>{(row, set) => <>
      <Text label="What it pays for" value={row.label} maxLength={4000} onChange={label => set({ label })} /><Text label={`Amount in ${cited.currency}`} value={row.amount} inputMode="decimal" onChange={amount => set({ amount })} />
      <Choice label="Paid from" options={{ requested: "The amount requested", match: "Your own contribution" }} value={row.funding} onChange={funding => set({ funding: funding as Line["funding"] })} />
      <Check label="Confidential: the funder sees only one total for all such lines" checked={row.confidential} onChange={confidential => set({ confidential })} /></>}</Entries>
    <Entries title="Milestones" one="Milestone" least={1} rows={milestones} onChange={setMilestones} blank={() => ({ id: "", dueOn: "" })}>{(row, set) => <><Text label="Name" value={row.id} onChange={id => set({ id })} {...name} /><Text label="Due" type="date" value={row.dueOn} onChange={dueOn => set({ dueOn })} /></>}</Entries>
    <Entries title="Statements" one="Statement" rows={claims} onChange={setClaims} blank={(): Claim => ({ text: "", source: "calculation", digest: "", ownerId: "", disclosure: "permitted", generated: false, reviewed: false })}>{(row, set) => <>
      <Text label="Statement" value={row.text} maxLength={4000} onChange={text => set({ text })} /><Choice label="Source" options={{ calculation: "The calculation above", document: "A document", none: "None yet" }} value={row.source} onChange={source => set({ source: source as Claim["source"] })} />
      {row.source === "document" && <DocumentDigest label="Source document" value={row.digest} onDigest={digest => set({ digest })} />}
      <Text label="Who answers for it" value={row.ownerId} onChange={ownerId => set({ ownerId })} {...name} /><Choice label="Sharing" options={SHARE} value={row.disclosure} onChange={disclosure => set({ disclosure: disclosure as Share })} />
      <Check label="Written by a computer" checked={row.generated} onChange={generated => set({ generated, reviewed: false })} />{row.generated && <Check label="I checked it against its source" checked={row.reviewed} onChange={reviewed => set({ reviewed })} />}</>}</Entries>
    <Entries title="Documents" one="Document" rows={files} onChange={setFiles} blank={(): Attachment => ({ id: "", sha256: "", disclosure: "permitted", required: true })}>{(row, set) => <>
      <Text label="Name" value={row.id} onChange={id => set({ id })} {...name} /><DocumentDigest label="Document" required={false} value={row.sha256} onDigest={sha256 => set({ sha256 })} /><Choice label="Sharing" options={SHARE} value={row.disclosure} onChange={disclosure => set({ disclosure: disclosure as Share })} />
      <Check label="The call requires it" checked={row.required} onChange={required => set({ required })} /></>}</Entries>
    {problem && <p className="sm" role="alert">{problem}</p>}
    <button className="btn p wrap" disabled={busy}>{before ? "Save the corrected version" : "Save the application"}</button>
  </form>;
}
