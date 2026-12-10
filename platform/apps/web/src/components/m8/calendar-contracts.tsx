"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { calendarContractView, calendarExact, calendarSource, type CalendarRead } from "@/lib/m8/calendar-contracts";

export function CalendarContracts({ read, initialId }: { read: CalendarRead; initialId?: string }) {
  const archive = read.state === "available" ? read.archive : null;
  const initial = archive?.records.find((r) => r.id === (initialId ?? "held-contract-sizes"));
  const [id, setId] = useState(initialId ?? "held-contract-sizes");
  const [control, setControl] = useState("none");
  const [asOf, setAsOf] = useState(initial?.entryDate ?? "");
  const [proposed, setProposed] = useState(initial?.plannedRollDate ?? initial?.exitDate ?? "");
  const [shown, setShown] = useState({ id, control, asOf, proposed, revision: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (shown.revision) heading.current?.focus(); }, [shown]);
  const view = archive ? calendarContractView(archive, shown.id, shown.asOf, shown.proposed, shown.control) : null;
  const dirty = id !== shown.id || control !== shown.control || asOf !== shown.asOf || proposed !== shown.proposed;
  function chooseRecord(value: string) {
    setId(value); setControl("none"); const r = archive?.records.find((r) => r.id === value);
    setAsOf(r?.entryDate ?? ""); setProposed(r?.plannedRollDate ?? r?.exitDate ?? "");
  }
  function chooseControl(value: string) {
    setControl(value); const c = archive?.controls.cases.find((c) => c.id === value);
    if (c) { setAsOf(c.asOfDate); setProposed(c.proposedRollDate); }
  }
  function submit(e: FormEvent) { e.preventDefault(); setShown({ id, control, asOf, proposed, revision: shown.revision + 1 }); }
  const words = (s: string) => s.replaceAll("_", " ");
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <header className="ph"><div><h1>Calendar contracts and exit limits</h1>
      <p>Read each retained contract’s dates and metadata gaps. Review a proposed date without rerunning the signed-mark ledger, changing the paper study or placing an order.</p></div></header>
    <Link href="/evaluation">Return to evaluation</Link>
    {!archive ? <section className="card"><h2>Contract evidence unavailable</h2><p role="status">{read.state === "unavailable" ? read.reason : ""} Reload to retry the shipped archive.</p></section> : <>
      <p>Public authored synthetic evidence · {archive.producerVersion}. #812 mechanics study: <strong>{archive.study.status}</strong>;
        full empirical GF-M63: <strong>{archive.study.empiricalStatus}</strong>; shared admission: <strong>{words(archive.study.admission)}</strong>.</p>
      <form className="card col" style={{ gap: 12 }} onSubmit={submit} aria-label="Calendar contract date review">
        <label className="col">Retained case<select className="btn" value={id} onChange={(e) => chooseRecord(e.target.value)}>
          {!archive.records.some((r) => r.id === id) && <option value={id}>Unavailable case · choose retained evidence</option>}
          {archive.records.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
        </select></label>
        <label className="col">Metadata source<select className="btn" value={control} onChange={(e) => chooseControl(e.target.value)}>
          <option value="none">Retained fields only · missing terms stay unavailable</option>
          {archive.controls.cases.filter((c) => c.episodeId === id).map((c) => <option key={c.id} value={c.id}>Synthetic control · {words(c.id.replaceAll("-", "_"))}</option>)}
        </select></label>
        <label className="col">Review as of<input value={asOf} placeholder="YYYY-MM-DD" onChange={(e) => setAsOf(e.target.value)} /></label>
        <label className="col">Proposed roll or exit date<input value={proposed} placeholder="YYYY-MM-DD" onChange={(e) => setProposed(e.target.value)} /></label>
        <p className="xs muted">Date-only synthetic review. Controls add invented reporting metadata; they are not #812 instrument revisions or approved production policies.</p>
        <button type="submit" className="btn p">Review contract dates</button>
        {dirty && <p role="status">Selection changed. The displayed case and review dates remain identified below until you submit.</p>}
      </form>
      {view?.state === "unavailable" ? <section className="card col" role="status"><h2 tabIndex={-1} ref={heading}>Contract review unavailable</h2>
        <p>{view.reason}</p><p>Choose a retained case and correct the ISO dates or metadata selection to recover. No new eligibility or financial result is supplied.</p></section>
        : view?.state === "available" && <section className="card col" style={{ gap: 16, minWidth: 0 }} aria-label="Displayed calendar contract review">
          <h2 tabIndex={-1} ref={heading}>{view.record.id} · contract review</h2>
          <p>Displayed review: as of {view.asOfDate}; proposed date {view.proposedRollDate}. {shown.control === "none" ? "Retained native fields only." : "Supplemental synthetic reporting control; archived instruments remain unchanged."}</p>
          <dl className="kvs"><dt>Instrument-record freshness</dt><dd>{words(view.freshness)}</dd>
            <dt>Declared window check</dt><dd>{words(view.windowStatus)}</dd><dt>Exclusive cutoff screen</dt><dd>{words(view.dateChecks)}</dd>
            <dt>Current action state</dt><dd><strong>{words(view.reviewState)}</strong></dd>
            <dt>Approval / execution</dt><dd>Unavailable · no verified approval or current authorized execution interface is supplied here.</dd>
            <dt>Archived planned roll</dt><dd>{view.record.plannedRollDate ?? "Unavailable · #723 is a two-contract mark observation, not a roll schedule"}</dd>
          </dl>
          {view.instrumentRecord && <p style={{ overflowWrap: "anywhere" }}>Synthetic instrument record <code>{view.instrumentRecord.id}</code>, revision {view.instrumentRecord.revision};
            observed {view.instrumentRecord.observedOn}, first published {view.instrumentRecord.publishedOn}, valid through {view.instrumentRecord.validThrough} inclusive. Source {view.instrumentRecord.sourceId}.</p>}
          {view.freshness === "stale" && <p role="status">Aged instrument record: these supplemental terms are historical. Refresh the source record before any current-use assessment; the retained financial result remains visible.</p>}
          {view.windowStatus === "outside_declared_window" && <p role="status">Proposed roll is outside the declared synthetic window. This reporting check is blocked; the archived roll and outcome are preserved.</p>}
          {view.declaredWindow && <p>Fixture-declared window {view.declaredWindow.startDate} to {view.declaredWindow.endDate}, inclusive · {view.declaredWindow.id}.
            This is not a verified approved window. The original fixed rule and actual approval authority remain separate.</p>}
          {view.contracts.map((c) => <section className="col" key={c.contractId} style={{ gap: 8 }} aria-label={`Contract ${c.contractId}`}>
            <h3>Contract {c.contractId}</h3>
            <dl className="kvs"><dt>Settlement type</dt><dd>{c.supplementalTerms?.settlementType
              ? `${c.supplementalTerms.settlementType} · ${words(c.termsState)}` : "Unavailable · delivery dates do not identify cash or physical settlement"}</dd>
              <dt>Exclusive exit cutoff</dt><dd>Exit strictly before {c.exitBeforeDate}</dd>
              <dt>Latest allowed calendar exit date</dt><dd>{c.lastAllowedCalendarExit} · date-only bound, not an exchange session</dd>
              <dt>Last eligible exit session</dt><dd>{c.supplementalTerms?.lastEligibleExitSession
                ? `${c.supplementalTerms.lastEligibleExitSession} · synthetic supplemental session bound` : "Unavailable · exchange/session calendar and notice rules are not supplied"}</dd>
              <dt>Expiry / delivery interval</dt><dd>{c.expiryDate} / {c.deliveryStart} to {c.deliveryEnd}</dd>
              <dt>Delivery restriction</dt><dd>{c.supplementalTerms?.deliveryRestriction ?? "Only caller-supplied date ordering and the strict exit cutoff are supported; physical-delivery and broker restrictions are unavailable"}</dd>
              <dt>Multiplier</dt><dd>{c.multiplier} {view.record.underlyingUnit} per contract</dd>
              <dt>Proposed-date check</dt><dd>{words(c.proposedDateCheck)}; session: {words(c.lastSessionCheck)}</dd>
            </dl><p className="xs" style={{ overflowWrap: "anywhere" }}><a href={calendarSource(archive, view.record.sourceKind)}>Frozen contract input</a> · JSON pointer <code>{c.sourcePointer}</code></p>
          </section>)}
          <section aria-label="Unchanged retained financial result" className="col" style={{ gap: 8 }}>
            <h3>Unchanged retained result · {words(view.record.retainedStatus)}</h3>
            {view.record.reason && <p>Original reason: {words(view.record.reason)}.</p>}
            <p>Entry {view.record.entryDate}; original exit {view.record.exitDate}. The proposed date and supplemental metadata do not change these recorded events.</p>
            {view.record.completedNetMajor ? <p>Recorded exact gross {calendarExact(view.record.completedGrossMajor!)} {view.record.currency};
              explicit costs {calendarExact(view.record.completedCostsMajor!)} {view.record.currency}; net {calendarExact(view.record.completedNetMajor)} {view.record.currency}.
              Synthetic descriptive accounting, not investment performance.</p> : <p>Completed strategy P&amp;L unavailable. No zero, completed exit or liquidation is substituted.</p>}
            {view.record.openContracts && <p>Original open contracts: {Object.entries(view.record.openContracts).map(([id, q]) => `${id} ${q}`).join("; ")};
              known costs through block {view.record.knownCostsThroughBlockMajor ? calendarExact(view.record.knownCostsThroughBlockMajor) : "unavailable"} {view.record.currency}. Residual exposure remains open.</p>}
            {view.record.ledgerViews.map((l, i) => <details key={i} style={{ overflowWrap: "anywhere" }}><summary>Retained signed-mark segment {i + 1} · {l.entryDate} to {l.exitDate}</summary>
              <p>Entry / exit spread {calendarExact(l.entryCurve.spreadPerUnit)} / {calendarExact(l.exitCurve.spreadPerUnit)} {view.record.currency} per {view.record.underlyingUnit}.</p>
              <p>Entry log carry: {l.entryCurve.logCarry.status === "available" ? `${l.entryCurve.logCarry.value} per year (recorded)` : `Unavailable · ${l.entryCurve.logCarry.reason}`}.
                Exit log carry: {l.exitCurve.logCarry.status === "available" ? `${l.exitCurve.logCarry.value} per year (recorded)` : `Unavailable · ${l.exitCurve.logCarry.reason}`}.</p>
              <p>Negative/zero marks are retained; no positive price shift or new logarithm is computed.</p>
              <p>Producer {l.modelVersion}; original configuration SHA-256 <code>{l.configurationSha256}</code>.</p>
            </details>)}
          </section>
          <details style={{ overflowWrap: "anywhere" }}><summary>Missing contract metadata and original study provenance</summary>
            <p>Neither #723 nor #812 supplies settlement type, an authenticated instrument revision/publication or freshness policy, first-notice time, exchange/broker calendar, last eligible trading session, current source rights or approved roll-window authority. Date-only exitBeforeDate is supported; it cannot establish those missing facts.</p>
            <p>The synthetic controls exercise reporting boundaries only. Inside-window and current-record labels never grant authorization. Controls cannot revise the archived ledger or promote its outcome.</p>
            <p>Retained study {archive.study.experimentId}: {archive.study.status}; registration <code>{archive.study.registration}</code>. Full GF-M63 remains not_run; shared projection remains not_admitted.</p>
            {(["example", "fixture", "protocol", "report"] as const).map((kind) => <p key={kind}><a href={calendarSource(archive, kind)}>Pinned {kind}</a> · SHA-256 <code>{archive.sources[kind].sha256}</code></p>)}
          </details>
        </section>}
    </>}
  </div>;
}
