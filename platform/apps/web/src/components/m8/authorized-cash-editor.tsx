"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { API_BASE } from "@/lib/utils";
import { appliedCashChangeResponse, cashAmountMinor, cashAmountText, cashCall, cashChangeRecord, cashChangeResponse, cashSnapshotResponse, compareCashAmount, createdCashRunResponse, currentCashAmount, currentCashInput, formatMinor, runResponse, sha256Hex, type CashRevision, type EditableCashKey } from "@/lib/m8/authorized-cash";
import { hasUnsentText, markSent, textIn } from "@/lib/m8/cash-unsent-text";

type Snapshot = z.infer<typeof cashSnapshotResponse>;
type Change = z.infer<typeof cashChangeResponse>;
type Props = {
  modelId: string; scenarioId: string; projectId: string; runId: string;
  revision: CashRevision | null; input: unknown;
  currency: string; minorDigits: number;
  onApplied: (version: number) => Promise<void>;
  onCalculated: (runId: string) => Promise<void>;
};

const TARGET = { minHeight: 44 };

export function AuthorizedCashEditor(props: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  /** The automatic read of the current inputs failed. Shown and announced, but it never takes focus from a field in use. */
  const [unread, setUnread] = useState("");
  const [busy, setBusy] = useState(false);
  const [load, setLoad] = useState(0);
  /** What the proposal form holds now, to compare with the current amount. The form itself keeps the text. */
  const [proposal, setProposal] = useState<{ key: EditableCashKey; text: string }>({ key: "monthly_payments", text: "" });
  const live = useRef(true);
  const status = useRef<HTMLParagraphElement>(null);
  const requests = useRef(new Map<string, string>());
  const decision = useRef<HTMLFormElement>(null);
  const cancellation = useRef<HTMLFormElement>(null);
  const proposalForm = useRef<HTMLFormElement>(null);
  /** The current revision read again after the owner refused an apply as out of date (#1559). It replaces the one the run was opened with. */
  const [reread, setReread] = useState<CashRevision["current"]>(null);
  /** The change the owner refused to apply as out of date. Apply is not offered for it again, even while the inputs are being read. */
  const [refusedStale, setRefusedStale] = useState("");
  const current = reread ?? props.revision?.current;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { if (error) status.current?.focus(); }, [error]);
  useEffect(() => {
    const abort = new AbortController();
    // A reread after a refused apply keeps the open change and the message that explains it.
    setSnapshot(null); setUnread("");
    if (!reread) { setChange(null); setError(""); }
    if (!current) return;
    void (async () => {
      try {
        const response = await fetch(`${API_BASE}/v1/artifacts/${encodeURIComponent(current.snapshotArtifactId)}`, { cache: "no-store", signal: abort.signal });
        if (!response.ok) throw new Error(`Current input snapshot unavailable (${response.status}). Recheck project access and retry.`);
        const bytes = await response.arrayBuffer();
        let parsed: Snapshot;
        try { parsed = cashSnapshotResponse.parse(JSON.parse(new TextDecoder().decode(bytes))); }
        catch { throw new Error("The current input snapshot is not in a form this page can read. Editing and recalculation are withheld."); }
        if (await sha256Hex(bytes) !== current.snapshotDigest || parsed.model.id !== props.modelId || parsed.model.version !== current.modelVersion)
          throw new Error("Current input snapshot does not match this model revision. Editing and recalculation are withheld.");
        if (!abort.signal.aborted) setSnapshot(parsed);
      } catch (e) {
        if (!abort.signal.aborted) setUnread(e instanceof Error ? e.message : "Current input snapshot unavailable.");
      }
    })();
    return () => abort.abort();
  }, [current, reread, props.modelId, load]);

  function idempotency(fingerprint: string) {
    if (!requests.current.has(fingerprint)) requests.current.set(fingerprint, crypto.randomUUID());
    return requests.current.get(fingerprint)!;
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (e) { if (live.current) setError(e instanceof Error ? e.message : "The owner response could not be confirmed. Retry the same action."); }
    finally { if (live.current) setBusy(false); }
  }
  function acceptChange(value: Change) {
    if (value.modelId !== props.modelId || value.args.modelId !== props.modelId || value.args.scenarioId !== props.scenarioId)
      throw new Error("This change belongs to another model or scenario. It has not been opened here.");
    if (live.current) setChange(value);
  }
  /** Another change replaces the decision form, and a reason typed for this change must be neither lost nor moved to that one. */
  function keepTypedReason() {
    if (decision.current && hasUnsentText([decision.current]))
      throw new Error("You typed a decision reason for the open change and have not sent it. Record that decision, or clear the reason, then try again.");
    if (cancellation.current && hasUnsentText([cancellation.current]))
      throw new Error("You typed a cancellation reason for the open change and have not sent it. Cancel that change, or clear the reason, then try again.");
  }
  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, typed = textIn(form);
    const data = new FormData(form);
    const value = String(data.get("value") ?? "").trim(), source = String(data.get("source") ?? "").trim();
    const key = String(data.get("key"));
    await perform(async () => {
      if (!snapshot || !["monthly_receipts", "monthly_payments"].includes(key)) throw new Error("Load the current input revision before proposing a change.");
      keepTypedReason();
      const amount = cashAmountMinor(value, props.minorDigits);
      if (!source || source.length > 2000) throw new Error("Give a source for the changed assumption (up to 2000 characters).");
      const body = { modelId: props.modelId, scenarioId: props.scenarioId, key, value: amount, unit: "currency" };
      const fingerprint = JSON.stringify([snapshot.model.version, body, source]);
      const send = () => cashCall("/v1/ai/tools/add_assumption", cashChangeResponse, {
        method: "POST", headers: { "content-type": "application/json", "X-GeFi-Tool-Source": source, "Idempotency-Key": idempotency(fingerprint) }, body: JSON.stringify(body),
      });
      let response = await send();
      // The key belongs to an earlier proposal of these values that was cancelled or rejected since. A closed change is not
      // proposed again, so this is a new proposal, with a key of its own.
      if (response.ok && response.data.state === "cancelled") {
        requests.current.delete(fingerprint);
        response = await send();
      }
      if (!response.ok) throw new Error(`Proposal not confirmed (${response.error}). Retry to recheck the same request.`);
      acceptChange(response.data);
      markSent(form, typed);
      if (live.current) setNotice(response.data.state === "approved" ? "You already proposed this change, and it is approved. It is shown below. Nothing new was proposed."
        : "Change proposed. The current model and historical result are unchanged until an independent review and apply.");
    });
  }
  async function loadChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get("change") ?? "").trim();
    await perform(async () => {
      if (!z.uuid().safeParse(id).success) throw new Error("Enter the returned change ID.");
      if (id.toLowerCase() !== change?.id.toLowerCase()) keepTypedReason();
      const response = await cashCall(`/v1/ai/changes/${id}`, cashChangeResponse);
      if (!response.ok) throw new Error(`Change unavailable (${response.error}). Recheck the ID and your current access.`);
      acceptChange(response.data);
    });
  }
  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await perform(async () => {
      if (!change) return;
      const response = await cashCall(`/v1/ai/changes/${change.id}/review`, cashChangeResponse, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: data.get("decision"), reason: String(data.get("reason") ?? "").trim() }),
      });
      if (!response.ok) throw new Error(response.error === "independent_reviewer_required"
        ? "An independent project owner or admin must review this change. The proposer cannot approve it."
        : `Review not confirmed (${response.error}). Refresh the change before retrying.`);
      acceptChange(response.data);
      if (live.current) setNotice("The owner's recorded decision is shown below. The model has not been changed by this review.");
    });
  }
  /** The proposer, or a project owner or admin, closes an open change. The owner keeps the reason in its audit log only. */
  async function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    await perform(async () => {
      if (!change) return;
      if (!reason) throw new Error("Give a reason for cancelling this change.");
      const response = await cashCall(`/v1/ai/changes/${change.id}/cancel`, cashChangeResponse, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }),
      });
      if (!response.ok) throw new Error(response.error === "permission_denied"
        ? "Only the person who proposed this change, or a project owner or admin, can cancel it. Nothing was changed."
        : response.error === "already_applied" ? "This change was already applied, so it cannot be cancelled. Open it again to see its current state."
        : `Cancellation not confirmed (${response.error}). Open the change again before retrying.`);
      acceptChange(response.data);
      if (live.current) setNotice("Change cancelled. It can no longer be applied. Your reason went to the audit log; it is not returned with the change, so it is not shown here.");
    });
  }
  /** Fills the proposal form from a closed or out-of-date change. Nothing is sent, and text already typed there is kept. */
  function copyIntoForm() {
    setError(""); setNotice("");
    const form = proposalForm.current;
    if (!change || !record?.canCopy || record.proposedMinor === null || !form) return;
    if (hasUnsentText([form]))
      return setError("The proposal form already holds text you have not sent. Send it or clear it, then copy these values. Nothing was changed.");
    const text = cashAmountText(record.proposedMinor, props.minorDigits);
    const amount = form.elements.namedItem("value") as HTMLInputElement, source = form.elements.namedItem("source") as HTMLInputElement;
    amount.value = text; source.value = change.source ?? "";
    setProposal({ key: record.key as EditableCashKey, text });
    setNotice(`Copied into the proposal form: the amount${change.source ? " and the source" : "; this change recorded no source, so enter one"}. Nothing has been sent. Check them, then propose the change.`);
    amount.focus();
  }
  async function apply() {
    await perform(async () => {
      if (!change) return;
      const response = await cashCall(`/v1/ai/changes/${change.id}/apply`, appliedCashChangeResponse, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok && response.status === 409 && response.error === "stale_model_version") {
        // The model moved on after this page read it. Read the current revision again and keep the change open.
        const [fresh, again] = await Promise.all([
          cashCall(`/v1/financial/cash-runs/${props.runId}`, runResponse), cashCall(`/v1/ai/changes/${change.id}`, cashChangeResponse)]);
        if (again.ok) acceptChange(again.data);
        if (live.current) setRefusedStale(change.id);
        const now = fresh.ok && fresh.data.runId === props.runId ? fresh.data.revision?.current ?? null : null;
        if (now && live.current) setReread(now);
        throw new Error(now
          ? `Not applied. This change was written for version ${change.expectedVersion} and the model is now at version ${now.modelVersion}. The current inputs are being read again, and the change stays open below.`
          : `Not applied. This change was written for version ${change.expectedVersion} and the model has moved on. The current version could not be read again; reopen this run, then open the change by its ID.`);
      }
      if (!response.ok) throw new Error(`Change not confirmed as applied (${response.error}). Refresh the change; a stale revision needs a new proposal.`);
      if (response.data.modelId !== props.modelId || response.data.changeId !== change.id || response.data.version <= change.expectedVersion)
        throw new Error("Apply response does not match this change. Refresh the current model before proceeding.");
      if (live.current) await props.onApplied(response.data.version);
    });
  }
  async function calculate() {
    await perform(async () => {
      if (!snapshot) throw new Error("Load and verify the current input revision first.");
      const input = currentCashInput(props.input, snapshot, props.scenarioId);
      const body = { projectId: props.projectId, modelId: props.modelId, scenarioId: props.scenarioId, modelVersion: snapshot.model.version, proofRequired: false, input };
      const response = await cashCall("/v1/financial/cash-runs", createdCashRunResponse, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": idempotency(JSON.stringify(body)) }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(`Recalculation did not return a usable result (${response.error}). The current version needs an admitted cash component and approved scenario policy. Recheck with the project operator, then retry. No new result is shown here.`);
      if (response.data.wire.status !== "passed") throw new Error(`The calculation returned ${response.data.wire.status}. No passed result is shown.`);
      if (response.data.input.modelId !== props.modelId || response.data.input.scenarioId !== props.scenarioId || response.data.input.projectId !== props.projectId || response.data.input.modelVersion !== snapshot.model.version)
        throw new Error("The returned run does not match the requested model, scenario and revision. It has not been opened.");
      if (live.current) await props.onCalculated(response.data.runId);
    });
  }
  const inForce = snapshot && currentCashAmount(props.input, snapshot, props.scenarioId, proposal.key);
  const compared = inForce && inForce.state !== "unavailable" ? compareCashAmount(proposal.text, props.minorDigits, inForce.minor) : null;
  const name = proposal.key === "monthly_receipts" ? "Monthly receipts" : "Monthly payments";
  const record = change && cashChangeRecord(change, { input: props.input, snapshot, scenarioId: props.scenarioId });
  const money = (minor: string) => formatMinor(minor, props.minorDigits, props.currency);
  return <section className="card col" aria-label="Edit and recalculate authorized inputs" style={{ minWidth: 0 }}>
    <h2 className="b">Edit inputs and calculate a new result</h2>
    <p className="sm">Changes are proposed for this model and scenario, independently reviewed, then applied as a new version. The historical result and its approved bytes stay attached to their original version.</p>
    {error && <p className="st err sm" role="alert" tabIndex={-1} ref={status}>{error}</p>}
    {unread && <p className="st err sm" role="alert" data-testid="inputs-unread">{unread}</p>}
    {notice && <p className="sm" role="status">{notice}</p>}
    {!snapshot ? <div className="col"><p className="sm">{current ? unread ? "Current inputs could not be verified." : "Current inputs are being read." : "The owner has not returned a current revision. Editing and recalculation are unavailable."}</p><button type="button" className="btn" style={TARGET} onClick={() => setLoad(n => n + 1)}>Retry current inputs</button></div> : <>
      <p className="sm">Current input snapshot verified · model version {snapshot.model.version} · <code>{current?.snapshotDigest}</code></p>
      <form className="col" data-unsent="input-change" ref={proposalForm} onSubmit={e => void propose(e)}>
        <label className="col sm">Assumption<select name="key" className="btn" style={TARGET} value={proposal.key} onChange={e => { const key = e.currentTarget.value as EditableCashKey; setProposal(now => ({ ...now, key })); }}><option value="monthly_payments">Monthly payments</option><option value="monthly_receipts">Monthly receipts</option></select></label>
        <p className="sm" data-testid="current-amount">{!inForce || inForce.state === "unavailable"
          ? "Current amount unavailable. The recorded assumptions are ambiguous or cannot be read, so no amount is shown."
          : <>{name} now: <b>{formatMinor(inForce.minor, props.minorDigits, props.currency)}</b> · {inForce.state === "recorded"
            ? `recorded in model version ${snapshot.model.version}` : "taken from this run's inputs. The current model version does not record it."}</>}</p>
        <p className="xs mu">Enter the monthly amount in {props.currency}, using up to {props.minorDigits} decimal places. Other inputs retain the verified run&apos;s values, with current recorded bindings applied.</p>
        <label className="col sm">New monthly amount ({props.currency})<input className="btn" style={TARGET} name="value" inputMode="decimal" required aria-describedby="cash-amount-state"
          onChange={e => { const text = e.currentTarget.value; setProposal(now => ({ ...now, text })); }} /></label>
        <p className="xs mu" role="status" id="cash-amount-state" data-testid="amount-state">{compared?.state === "unread" ? `Not read. ${compared.message}`
          : compared?.state === "same" ? "Same as the current amount. The figure would not change. A proposal would only record this amount or its source."
          : compared?.state === "different" ? "Different from the current amount."
          : compared ? "Not compared yet. Enter an amount." : "Not compared. The current amount is unavailable."}</p>
        <label className="col sm">Assumption source<input className="btn" style={TARGET} name="source" required maxLength={2000} /></label>
        <button className="btn" style={TARGET} disabled={busy} type="submit">Propose input change</button>
      </form>
      <button type="button" className="btn p" style={TARGET} disabled={busy} onClick={() => void calculate()}>Calculate current version {snapshot.model.version}</button>
      <p className="xs mu">The owner checks current access, policy and input binding on every calculation. A model edit does not itself admit its new version for execution.</p>
    </>}
    <form className="row" style={{ flexWrap: "wrap" }} onSubmit={e => void loadChange(e)}>
      <label className="col sm" style={{ minWidth: 0, flex: 1 }}>Change ID<input className="btn" style={TARGET} name="change" required /></label>
      <button type="submit" className="btn" style={TARGET} disabled={busy}>Open input change</button>
    </form>
    {change && record && <section className="col" aria-label="Recorded input change" style={{ minWidth: 0 }}>
      <p className="sm" role="status">Change <code data-testid="input-change-id">{change.id}</code> · {change.state} · proposed against version {change.expectedVersion}</p>
      <dl className="kvs" data-testid="input-change-record" style={{ overflowWrap: "anywhere" }}>
        <dt>Assumption</dt><dd>{change.args.key === "monthly_receipts" ? "Monthly receipts" : change.args.key === "monthly_payments" ? "Monthly payments" : "Another assumption"} (<code>{change.args.key}</code>)</dd>
        <dt>Monthly amount in force</dt>
        <dd data-testid="input-change-original">{record.original.state === "shown"
          ? <>{money(record.original.minor)} · {record.original.basis === "recorded" ? `recorded in model version ${record.writtenFor}` : `taken from this run's inputs; model version ${record.writtenFor} does not record it`}</>
          : <>Not shown. {record.original.reason}</>}</dd>
        <dt>Proposed monthly amount</dt>
        <dd data-testid="input-change-proposed">{record.proposedMinor !== null ? money(record.proposedMinor) : `${String(change.args.value)} ${change.args.unit}`}</dd>
        <dt>Difference, proposed less in force</dt>
        <dd data-testid="input-change-difference">{record.differenceMinor !== null ? money(record.differenceMinor) : "Not shown, because the amount in force is not shown."}</dd>
        <dt>Source</dt><dd>source: {change.source ?? "not recorded"}</dd>
        <dt>Proposed</dt><dd>by {change.proposedBy} · {record.proposedOn}</dd>
        <dt>Last updated</dt><dd>{record.updatedOn}</dd>
        <dt>Reviewed by</dt><dd>{change.reviewedBy ?? "no reviewer yet"}</dd>
        <dt>{record.review.label}</dt><dd data-testid="input-change-reason">{record.review.text}{record.review.note ? <> <span className="mu">{record.review.note}</span></> : null}</dd>
      </dl>
      <p className="xs mu">The service does not record the kind of change (a correction, new information, a scenario or an executed action), an evidence cutoff date, or which weeks are affected. None of these is shown or implied here.</p>
      {record.outOfDate && <p className="st err sm" data-testid="input-change-out-of-date">
        Out of date. This change was written for version {record.writtenFor}, and the model is now at version {record.currentVersion}. The owner refuses to apply a change written for an earlier version.
        {change.state === "proposed" ? " Approving it would not make it apply." : ""} To make the same change, propose it again against the current version.
      </p>}
      {record.pageBehind && <p className="st warn sm" data-testid="input-change-page-behind">
        This page verified version {record.currentVersion} of the inputs, and this change was written for the later version {record.writtenFor}. The inputs shown here are behind,
        so the amount this change would replace is not shown. Open this run again to read the current inputs.
      </p>}
      {record.canCopy && (snapshot
        ? <><button type="button" className="btn" style={TARGET} disabled={busy} onClick={copyIntoForm}>Use these values in a new proposal</button>
          <p className="xs mu">This fills the proposal form above with the assumption, the amount and the source. It sends nothing.</p></>
        : <p className="sm">These values can be copied into a new proposal once the current inputs are verified.</p>)}
      {change.state === "proposed" && <form key={change.id} ref={decision} className="col" data-unsent="input-change-review" onSubmit={e => void review(e)}><fieldset className="col sm"><legend>Independent input-change review</legend><label className="row" style={TARGET}><input name="decision" type="radio" value="approve" required /> Approve input change</label><label className="row" style={TARGET}><input name="decision" type="radio" value="reject" /> Reject input change</label><label className="col">Input-change decision reason<input className="btn" style={TARGET} name="reason" required maxLength={2000} /></label></fieldset><button className="btn" style={TARGET} disabled={busy}>Record input-change decision</button></form>}
      {change.state === "approved" && !record.outOfDate && refusedStale !== change.id && <button type="button" className="btn" style={TARGET} disabled={busy} onClick={() => void apply()}>Apply approved input change</button>}
      {change.state === "approved" && (record.outOfDate || refusedStale === change.id) && <p className="sm" data-testid="input-change-apply-withheld">Apply is not offered, because this approved change is out of date.</p>}
      {(change.state === "proposed" || change.state === "approved") && <form key={`cancel-${change.id}`} ref={cancellation} className="col" data-unsent="input-change-cancel" onSubmit={e => void cancel(e)}>
        <fieldset className="col sm"><legend>Cancel this change</legend>
          <p className="xs mu">The person who proposed it, or a project owner or admin, can cancel. A cancelled change cannot be applied. The reason goes to the audit log and is not returned with the change.</p>
          <label className="col">Cancellation reason<input className="btn" style={TARGET} name="reason" required maxLength={2000} /></label>
        </fieldset>
        <button className="btn" style={TARGET} disabled={busy}>Cancel this change</button>
      </form>}
      {change.state === "cancelled" && <p className="sm">This change was rejected or cancelled. It cannot be applied; propose a corrected change.</p>}
      {change.state === "applied" && <p className="sm">This change was applied. A result calculated before it still describes the earlier version.</p>}
    </section>}
  </section>;
}
