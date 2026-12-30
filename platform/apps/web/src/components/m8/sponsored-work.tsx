"use client";

import { previewImport, type FundingOffer } from "@gefi/schemas/domain/funding-workflow";
import { useCallback, useEffect, useState } from "react";
import { cashAmountText, cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { explainFunding, toUnits } from "@/lib/m8/funding-records";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { blankOffer, changedTerms, CLAIM_RULE, DECISION, formOf, formOfBrief, GROUND, offerOf, sponsoredResponse, stepText, SUBMISSION, termRows, TYPE, type OfferForm, type OfferView, type Sponsored, type SubmissionView } from "@/lib/m8/sponsored-work";
import { Table } from "./dataset-parts";
import { Check, Choice, DocumentDigest, Entries, field, submit, Text, useSend, utc } from "./funding-parts";
import { StatePanel } from "./state-panel";
import { useWorkspace } from "./workspace-provider";

type Save = (part: "offers" | "work" | "amounts", body: unknown, done: string) => Promise<string>;
type Shared = { data: Sponsored; project: ProjectRow; busy: boolean; save: Save; name: (id: string) => string };
const nameRule = { maxLength: 128, pattern: "[A-Za-z0-9_\\-]+", placeholder: "Letters, digits and dashes" };
const Area = ({ label, value, onChange, name }: { label: string; value?: string; onChange?: (value: string) => void; name?: string }) => <label className="col sm">{label}<textarea className="btn" required rows={2} maxLength={4000} name={name} {...(onChange ? { value, onChange: event => onChange(event.target.value) } : {})} /></label>;

/** #1570: research sponsorships and task bounties. It pays nobody, and accepted work qualifies no model. */
export function SponsoredWork() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [error, setError] = useState(""), project = projects?.find(row => row.id === projectId);
  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); }); }, []);
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col"><label className="col sm">Project<select className="btn" value={projectId} disabled={!projects} onChange={event => { setProjectId(event.target.value); setError(""); }}>
      <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : "No project available to you"}</option>{projects?.map(row => <option key={row.id} value={row.id}>{row.name ? `${row.name} (${row.id})` : row.id}</option>)}</select></label></section>
    {error && <div role="alert"><StatePanel title="Not done" tone="error">{explainFunding(error)}</StatePanel></div>}
    {project && <ProjectOffers key={projectId} project={project} base={`/v1/projects/${encodeURIComponent(projectId)}/funding/sponsored`} />}
  </div>;
}

function ProjectOffers({ base, project }: { base: string; project: ProjectRow }) {
  const send = useSend(), [data, setData] = useState<Sponsored | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [openId, setOpenId] = useState("");
  const read = useCallback(async () => { const result = await cashCall(base, sponsoredResponse); setData(result.ok ? result.data : null); return result.ok ? "" : result.error; }, [base]);
  useEffect(() => { void read().then(setError); }, [read]);
  const save: Save = async (part, body, done) => {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${base}/${part}`, sponsoredResponse, body);
    if (result.ok) { setData(result.data); setMessage(done); } else {
      setError(result.error);
      // The page shows what is stored now. Somebody who lost access keeps nothing on it.
      if ([401, 403, 404, 409].includes(result.status)) await read();
    }
    setBusy(false); return result.ok ? "" : result.error;
  };
  const name = (id: string) => data?.people.find(row => row.userId === id)?.name || `Person ${id.slice(0, 8)}`, shared = data && { data, project, busy, save, name }, open = data?.offers.find(row => row.offer.id === openId);
  return <>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{explainFunding(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {!data && !error && <p className="sm mu">Loading…</p>}
    {shared && <>
      <section className="card col" aria-labelledby="offers" style={{ minWidth: 0 }}><h2 className="b" id="offers">Sponsorships and bounties</h2><p className="sm">You see an offer only if it names you.</p>
        {shared.data.offers.length === 0 ? <p className="sm mu">No offer names you in this project.</p> : <ul className="sm col" aria-label="Offers">{shared.data.offers.map(row => <li key={row.offer.id}><button type="button" className="btn s wrap" aria-pressed={openId === row.offer.id} onClick={() => setOpenId(openId === row.offer.id ? "" : row.offer.id)}>{row.offer.id}</button> {TYPE[row.offer.type]}. {stateOf(row)}</li>)}</ul>}
        {shared.data.may.write && <details key={shared.data.offers.length}><summary className="sm b">Prepare an offer</summary><NewOffer {...shared} /></details>}</section>
      {open && <Offer key={open.offer.id} row={open} {...shared} />}</>}
  </>;
}
function stateOf(row: OfferView) {
  const accepted = row.submissions.some(item => item.state === "accepted"), disputed = row.submissions.some(item => item.state === "disputed");
  return row.withdrawn ? "Withdrawn." : disputed ? "Disputed." : accepted ? "Work accepted." : row.submissions.some(item => item.state === "submitted") ? "Waiting for the reviewer." : row.holderCount ? `Taken on by ${row.holderCount === 1 ? "one person" : `${row.holderCount} people`}.` : "Open to the invited people.";
}

function NewOffer(shared: Shared) {
  const { moduleDrafts } = useWorkspace(), briefs = moduleDrafts.filter(row => row.kind === "funding"), [start, setStart] = useState<{ key: string; form: OfferForm; note?: string }>({ key: "blank", form: blankOffer() });
  return <div className="col">{briefs.length > 0 && <div className="col sm" role="group" aria-label="Briefs in this tab"><p>Start from a brief you kept in this tab. Nothing is saved until you have checked it and chosen to save it.</p>
    {briefs.map(row => <button key={row.id} type="button" className="btn s wrap" onClick={() => setStart({ key: row.id, form: formOfBrief(row.payload), note: `The brief says: milestone “${row.payload.milestone}”, reviewer “${row.payload.reviewer}”. Choose the dates and the people yourself.` })}>Use the brief for a {TYPE[formOfBrief(row.payload).type].toLowerCase()} of {formOfBrief(row.payload).amount || "no amount"} USD</button>)}</div>}
    <OfferEditor key={start.key} first={start.form} note={start.note} {...shared} /></div>;
}

/** Enter the terms, check exactly what would be stored and where, then store it. If somebody was faster, the text stays. */
function OfferEditor({ first, before, note, data, project, busy, save, name }: { first: OfferForm; before?: OfferView; note?: string } & Shared) {
  const [form, setForm] = useState(first), [basis, setBasis] = useState(before?.offer), [preview, setPreview] = useState<{ offer: FundingOffer; previewDigest: string } | null>(null), [problem, setProblem] = useState("");
  const set = (change: Partial<OfferForm>) => { setForm({ ...form, ...change }); setPreview(null); }, workers = data.people.filter(row => row.works && row.userId !== data.readerId), newer = before && basis && before.offer.revision !== basis.revision;
  if (newer) return <section className="col" aria-label="Somebody saved another version"><h3 className="b sm">Somebody saved another version meanwhile</h3><p className="sm">Your text is still here. This is what the other version changed:</p>
    <Table label="What changed" head={["Term", "Before", "Now stored"]} rows={changedTerms(basis, before.offer, name).map(row => [row.label, row.before, row.after])} />
    <button type="button" className="btn wrap" onClick={() => setBasis(before.offer)}>Go on with my text</button><button type="button" className="btn wrap" onClick={() => { setForm(formOf(before.offer)); setBasis(before.offer); }}>Use the stored version</button></section>;
  if (preview) return <section className="col" aria-label="Check before saving"><h3 className="b sm">Check before saving</h3><p className="sm">This goes to the project <b>{project.name ?? project.id}</b> ({project.id}){basis ? ` as version ${preview.offer.revision}` : ""}. Everyone it names can read it.</p>
    <dl className="kvs sm">{[["Name", preview.offer.id], ...termRows(preview.offer, name)].map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{value}</dd></div>)}</dl>
    <button type="button" className="btn p" disabled={busy} onClick={async () => { const failed = await save("offers", { after: preview.offer.revision - 1, ...preview }, "Saved. Nothing was promised or paid."); if (failed) setPreview(null); }}>Save to {project.name ?? project.id}</button><button type="button" className="btn" onClick={() => setPreview(null)}>Change something</button></section>;
  return <form className="col" aria-label={before ? "Change the terms" : "New offer"} onSubmit={submit(async () => {
    const made = offerOf(form, { projectId: data.projectId, sponsorId: data.readerId, revision: (basis?.revision ?? 0) + 1 }, toUnits(form.amount, Number(form.digits)));
    if ("problem" in made) return setProblem(made.problem);
    setProblem(""); setPreview(await previewImport(made.offer));
  })}>{note && <p className="sm">{note}</p>}<p className="sm">You are the sponsor.</p>
    {!before && <><Text label="Name of this offer" value={form.id} onChange={id => set({ id })} {...nameRule} /><Choice label="Type" options={TYPE} value={form.type} onChange={type => set({ type: type as OfferForm["type"] })} /></>}
    {form.type === "task_bounty" && <Choice label="Who may work on it" options={CLAIM_RULE} value={form.claimRule} onChange={claimRule => set({ claimRule: claimRule as OfferForm["claimRule"] })} />}
    <Area label="Purpose" value={form.purpose} onChange={purpose => set({ purpose })} /><Area label="To deliver, one per line" value={form.deliverables} onChange={deliverables => set({ deliverables })} />
    <Text label="Currency" value={form.currency} pattern="[A-Za-z]{3}" onChange={currency => set({ currency })} /><Text label="Decimals" type="number" min={0} max={4} value={form.digits} onChange={digits => set({ digits })} /><Text label="Amount asked for" value={form.amount} inputMode="decimal" onChange={amount => set({ amount })} />
    <Area label="Rights to the result" value={form.rights} onChange={rights => set({ rights })} /><Area label="How it is judged" value={form.evaluationRules} onChange={evaluationRules => set({ evaluationRules })} />
    <Entries title="Milestones" one="Milestone" rows={form.milestones} blank={() => ({ id: "", dueOn: "" })} least={1} onChange={milestones => set({ milestones })}>{(row, change) => <><Text label="Name" value={row.id} onChange={id => change({ id })} {...nameRule} /><Text label="Due" type="date" value={row.dueOn} onChange={dueOn => change({ dueOn })} /></>}</Entries>
    <fieldset className="col sm"><legend className="b">Who is invited</legend>{workers.length ? workers.map(row => <Check key={row.userId} label={row.name} checked={form.invited.includes(row.userId)} onChange={on => set({ invited: on ? [...form.invited, row.userId] : form.invited.filter(id => id !== row.userId) })} />) : <p>Nobody else may work in this project yet.</p>}</fieldset>
    <Choice label="Independent reviewer" options={Object.fromEntries(data.people.filter(row => row.reviews && row.userId !== data.readerId).map(row => [row.userId, row.name]))} empty="Choose" value={form.reviewerId} onChange={reviewerId => set({ reviewerId })} /><Choice label="Who maintains it afterwards" options={Object.fromEntries(data.people.filter(row => row.works).map(row => [row.userId, row.name]))} empty="Choose" value={form.maintenanceOwnerId} onChange={maintenanceOwnerId => set({ maintenanceOwnerId })} />
    <Area label="When you may withdraw" value={form.withdrawalTerms} onChange={withdrawalTerms => set({ withdrawalTerms })} /><Area label="What happens in a dispute" value={form.disputeTerms} onChange={disputeTerms => set({ disputeTerms })} />
    {problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p">Check before saving</button></form>;
}

function Offer({ row, ...shared }: { row: OfferView } & Shared) {
  const { data, busy, save, name } = shared, { offer, may } = row, about = { offerId: offer.id, termsVersion: offer.revision }, money = (minor: string, currency: string) => formatMinor(minor, [...row.amounts.map(item => ({ currency: item.currency, digits: item.minorDigits })), { currency: offer.amount.currency, digits: offer.minorDigits }].find(item => item.currency === currency)?.digits ?? 2, currency);
  const step = (kind: string, rest: object, done: string) => save("work", { ...about, kind, ...rest }, done), others = (test: (person: Sponsored["people"][number]) => boolean) => Object.fromEntries(data.people.filter(test).map(person => [person.userId, person.name]));
  const Reason = ({ title, label = "Reason", kind, done, children }: { title: string; label?: string; kind: string; done: string; children?: React.ReactNode }) => <details><summary className="sm b">{title}</summary><form className="col" aria-label={title} onSubmit={submit(async form => { await step(kind, Object.fromEntries([...form.keys()].map(key => [key, field(form, key)])), done); })}>{children}<Area label={label} name="reason" /><button className="btn p" disabled={busy}>{title}</button></form></details>;
  return <section className="card col" aria-label={`Offer ${offer.id}`} style={{ minWidth: 0 }}><h2 className="b">{TYPE[offer.type]} {offer.id}</h2><p className="sm">{stateOf(row)}</p>
    {row.sponsorCannot && !row.withdrawn && <StatePanel title="The sponsor may no longer work in this project" tone="warning" headingLevel={3}>Nobody can take on this work now.</StatePanel>}
    {row.reviewerCannot && !row.withdrawn && <StatePanel title="This offer needs another reviewer" tone="warning" headingLevel={3}>{name(row.reviewerId)} may not decide any more. The sponsor has to name somebody else.</StatePanel>}
    {row.maintainerCannot && !row.withdrawn && <StatePanel title="Nobody maintains the result" tone="warning" headingLevel={3}>{name(row.maintenanceOwnerId)} may no longer work in this project. The sponsor has to name a successor.</StatePanel>}
    <dl className="kvs sm"><dt>Sponsor</dt><dd>{name(offer.sponsorId)}</dd><dt>Reviewer now</dt><dd>{name(row.reviewerId)}</dd><dt>Maintains it now</dt><dd>{name(row.maintenanceOwnerId)}</dd><dt>Working on it</dt><dd>{row.holders.map(item => `${name(item.userId)}${item.lostAccess ? " (no longer in the project)" : ""}`).join(", ") || (row.holderCount ? "" : "Nobody")}{row.holderCount > row.holders.length && ` ${row.holders.length ? "and " : ""}${row.holderCount - row.holders.length} more`}</dd></dl>
    <details><summary className="sm b">Terms, version {offer.revision}</summary><dl className="kvs sm">{termRows(offer, name).map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{value}</dd></div>)}</dl>
      {row.terms.slice(1).map((item, i) => <div key={item.version} className="col"><h3 className="b sm">Changed in version {item.version}, {utc(item.at)}</h3><Table label={`Changed in version ${item.version}`} head={["Term", "Before", "After"]} rows={changedTerms(row.terms[i]!.offer, item.offer, name).map(change => [change.label, change.before, change.after])} /></div>)}</details>
    {may.changeTerms && <details key={offer.revision === row.terms.length ? "terms" : "none"}><summary className="sm b">Change the terms</summary><OfferEditor first={formOf(offer)} before={row} {...shared} /></details>}
    {may.claim && <button type="button" className="btn p wrap" disabled={busy} onClick={() => void step("claim", {}, "The work is yours.")}>Take on this work</button>}
    {may.release && <button type="button" className="btn wrap" disabled={busy} onClick={() => void step("release", {}, "You gave the work back.")}>Give the work back</button>}

    <h3 className="b">What was handed in</h3>
    {row.submissions.length === 0 ? <p className="sm mu">Nothing yet.</p> : row.submissions.map(item => <Submission key={item.id} item={item} {...shared} step={step} />)}
    {row.hiddenSubmissions > 0 && <p className="sm">{row.hiddenSubmissions === 1 ? "One more was" : `${row.hiddenSubmissions} more were`} handed in by others. You see it once it is accepted.</p>}
    {may.submit && <details key={row.submissions.length}><summary className="sm b">Hand in work</summary>{data.versions.length === 0 ? <p className="sm">Work belongs to a stored model or dataset version, and you can read none in this project.</p> : <form className="col" aria-label="Hand in work" onSubmit={submit(async form => {
      const chosen = data.versions[Number(field(form, "version"))]!; await step("submit", { artifactDigest: field(form, "artifact"), testEvidenceDigest: field(form, "tests"), ownershipTerms: field(form, "ownership"), bound: { kind: chosen.kind, id: chosen.id, version: chosen.version } }, "Handed in. The reviewer decides.");
    })}><Choice label="Which version it belongs to" name="version" options={Object.fromEntries(data.versions.map((version, i) => [String(i), version.name]))} empty="Choose" /><DocumentDigest label="The work" name="artifact" /><DocumentDigest label="The test results" name="tests" /><Area label="Who owns it" name="ownership" /><button className="btn p" disabled={busy}>Hand it in</button></form>}</details>}
    <p className="sm">Accepted work is a reviewed deliverable. It does not approve a model for use, start a service or pay anybody.</p>

    <h3 className="b">Amounts</h3>
    {row.totals.length > 0 && <Table label={`Amounts of ${offer.id}`} head={["Currency", "Asked for", "Promised in a document", "Received, with bank evidence"]} rows={row.totals.map(item => [item.currency, money(item.requestedMinor, item.currency), money(item.documentedCommitmentMinor, item.currency), money(item.evidencedReceiptMinor, item.currency)])} />}
    {row.amounts.length > 0 && <ul className="sm" aria-label="Documents">{row.amounts.map(item => <li key={item.id}>{item.id}: {item.kind === "commitment" ? "promised" : "received"} {formatMinor(item.minor, item.minorDigits, item.currency)}, recorded by {name(item.by)}{item.voided ? ". Taken back." : item.by === data.readerId ? <> <button type="button" className="btn s" disabled={busy} onClick={() => { const { version, by: _by, at: _at, ...rest } = item; void save("amounts", { ...rest, offerId: offer.id, after: version, voided: true }, "Taken back."); }}>Take back {item.id}</button></> : "."}</li>)}</ul>}
    {(may.commitment || may.receipt) && <details key={`amount-${row.amounts.length}`}><summary className="sm b">Record a document about money</summary><AmountForm row={row} {...shared} /></details>}

    {row.steps.length > 0 && <details><summary className="sm b">Everything that happened</summary><ol className="sm" aria-label={`History of ${offer.id}`}>{row.steps.map(item => <li key={item.event.id}>{utc(item.at)}: {stepText(item, name)}</li>)}</ol></details>}
    {may.declareConflict && Reason({ title: "Declare a conflict of interest", kind: "declare_conflict", done: "Recorded. The sponsor has to name another reviewer." })}
    {may.nameReviewer && Reason({ title: "Name another reviewer", kind: "name_reviewer", done: "The new reviewer is named.", children: <Choice label="New reviewer" name="reviewerId" options={others(person => person.reviews && person.userId !== row.reviewerId && person.userId !== offer.sponsorId && !offer.invitedContributorIds.includes(person.userId))} empty="Choose" /> })}
    {may.handOver && Reason({ title: "Hand over the maintenance", kind: "hand_over", done: "Handed over.", children: <Choice label="Successor" name="successorId" options={others(person => person.works && person.userId !== row.maintenanceOwnerId)} empty="Choose" /> })}
    {offer.sponsorId === data.readerId && row.holders.filter(item => item.lostAccess).map(item => <div key={item.userId}>{Reason({ title: `Free the work of ${name(item.userId)}`, kind: "free_claim", done: "Somebody else can take it on now.", children: <input type="hidden" name="holderId" value={item.userId} /> })}</div>)}
    {may.withdraw && Reason({ title: "Withdraw the offer", kind: "withdraw", done: "Withdrawn. Its history stays." })}
  </section>;
}

function Submission({ item, busy, name, step }: { item: SubmissionView; step: (kind: string, rest: object, done: string) => Promise<string> } & Shared) {
  const grounds = Object.fromEntries(Object.entries(GROUND).filter(([key]) => item.mayDispute[key as keyof typeof GROUND]));
  return <section className="col" aria-label={`Work ${item.id}`}><h4 className="b sm">{item.id} by {name(item.by)}, {utc(item.at)}</h4><p className="sm">{SUBMISSION[item.state]}.</p>
    {!item.boundStands && <StatePanel title="Its version is not there any more" tone="warning" headingLevel={4}>The model or dataset version it was handed in for is gone or different.</StatePanel>}
    <dl className="kvs sm" style={{ overflowWrap: "anywhere" }}><dt>Belongs to</dt><dd>{item.bound.kind === "model_version" ? "Model" : "Dataset"} {item.bound.id}, version {item.bound.version}</dd><dt>Who owns it</dt><dd>{item.ownershipTerms}</dd><dt>SHA-256 of the work</dt><dd><code>{item.artifactDigest}</code></dd><dt>SHA-256 of the test results</dt><dd><code>{item.testEvidenceDigest}</code></dd></dl>
    {item.mayDecide && <form className="col" aria-label={`Decide on ${item.id}`} onSubmit={submit(async form => { await step("decide", { submissionId: item.id, decision: field(form, "decision"), rationale: field(form, "rationale") }, "Decision recorded."); })}><Choice label="Decision" name="decision" options={DECISION} empty="Choose" /><Area label="Reason" name="rationale" /><button className="btn p" disabled={busy}>Record the decision</button></form>}
    {Object.keys(grounds).length > 0 && <details key={item.state}><summary className="sm b">Dispute {item.id}</summary><form className="col" aria-label={`Dispute ${item.id}`} onSubmit={submit(async form => { await step("dispute", { submissionId: item.id, ground: field(form, "ground"), rationale: field(form, "rationale") }, "The dispute is recorded."); })}><Choice label="What is wrong" name="ground" options={grounds} empty="Choose" /><Area label="Reason" name="rationale" /><button className="btn p" disabled={busy}>Record the dispute</button></form></details>}</section>;
}

function AmountForm({ row, busy, save }: { row: OfferView } & Shared) {
  const { offer, may } = row, [problem, setProblem] = useState("");
  return <form className="col" aria-label="Record a document about money" onSubmit={submit(async form => {
    const currency = field(form, "currency").toUpperCase(), minorDigits = Number(field(form, "digits")), minor = toUnits(field(form, "amount"), minorDigits); if (minor === null || minor === "0") return setProblem(`Enter the amount as a number above zero with at most ${minorDigits} decimals.`);
    setProblem(""); await save("amounts", { id: field(form, "id"), after: 0, offerId: offer.id, kind: field(form, "kind"), currency, minor, minorDigits, evidenceSha256: field(form, "evidence"), voided: false }, "Recorded. No money moved.");
  })}><label className="col sm">Name of this record<input className="btn" name="id" required {...nameRule} /></label><Choice label="What the document proves" name="kind" options={{ ...(may.commitment ? { commitment: "A promise by the sponsor" } : {}), ...(may.receipt ? { receipt: "Money that arrived" } : {}) }} empty="Choose" />
    <label className="col sm">Currency<input className="btn" name="currency" required pattern="[A-Za-z]{3}" defaultValue={offer.amount.currency} /></label><label className="col sm">Decimals<input className="btn" name="digits" type="number" min={0} max={4} required defaultValue={offer.minorDigits} /></label>
    <label className="col sm">Amount<input className="btn" name="amount" required inputMode="decimal" placeholder={cashAmountText(offer.amount.minor, offer.minorDigits)} /></label><DocumentDigest label="Letter or bank statement" name="evidence" />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>Record the document</button></form>;
}
