"use client";

// My workspace (#1256): the save step. First what the service answered (signed out, first visit, not offered or not
// answered), then the calculation handed over by the calculator (this tab only), then the consent form.
// "Saved to My workspace" appears only after the service returned a record this page could read.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CALCULATOR_HREF, NOTICE_TEXT, PERSONAL_ROUTE, calculatorHref, closedRefusal, firstNegativeText, inputRows, isPageRefusal, runHref, runwayText, sameResult, saveProblem, saveRun,
  savedAtText, savedLabel, usdAmount, type Fetcher, type Refusal, type RunVersionView,
} from "@/lib/m8/personal-workspace";
import { ERASE_LATER_TEXT } from "@/lib/m8/personal-erasure";
import { readHandoff, removeHandoff, returningDraft, tabStorage, type HandoffDraft, type HandoffReading } from "@/lib/site/runway-handoff";
import { Gate, WaysOn, type GateProps } from "./first-visit";
import css from "./personal.module.css";

function DraftCard({ draft, saved, unsure, closed }: { draft: HandoffDraft; saved: RunVersionView | null; unsure: boolean; closed: boolean }) {
  return (
    <section className={css.panel} aria-labelledby="personal-draft" data-testid="personal-draft">
      <div className={css.row}>
        <h2 id="personal-draft" className={css.h2}>{closed ? "Your calculation" : "The calculation to save"}</h2>
        {saved
          ? <span className={`${css.pill} ${css.pillSaved}`} data-testid="personal-save-state">{savedLabel(saved)}</span>
          : <span className={`${css.pill} ${css.pillUnsaved}`} data-testid="personal-save-state">In this tab · {unsure ? "save not confirmed" : "unsaved"}</span>}
      </div>
      <div className={css.scroll} role="region" tabIndex={0} aria-label="The six inputs of this calculation">
        <table className={css.table}>
          <thead><tr><th scope="col">Input</th><th scope="col" className={css.num}>Value</th></tr></thead>
          <tbody>
            {inputRows(draft.inputs).map((row) => (
              <tr key={row.id}><th scope="row">{row.name}</th><td className={css.num}>{row.text}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Calculated in this tab: runway <b className={css.whole}>{runwayText(draft.tab.runwayMonths)}</b>,
        first month below zero <b className={css.whole}>{firstNegativeText(draft.tab.firstNegativeLabel)}</b>,
        cash at the end of Dec 2028 <b className={css.whole}>{usdAmount(draft.tab.closingCash)}</b>.
      </p>
      <details className={css.details}>
        <summary>Details</summary>
        <p className={css.muted}>Tab result <span className={css.mono}>{draft.localRunId}</span>. An identifier made in this browser. It is not a server record.</p>
      </details>
    </section>
  );
}

function NoDraft({ reading, open }: { reading: Exclude<HandoffReading, { kind: "draft" }>; open: boolean }) {
  return (
    <section className={css.panel} aria-labelledby="personal-no-draft" data-testid="personal-no-draft">
      <h2 id="personal-no-draft" className={css.h2}>{reading.kind === "none" ? "No calculation is waiting in this tab" : "This page could not read a calculation from this tab"}</h2>
      <p>
        {reading.kind === "none"
          ? "The save step takes one calculated result from the runway calculator in the same tab. Calculate the example, then choose Save to My workspace."
          : "The browser may be blocking tab storage, or what it holds is not a calculation this page can read. Nothing was sent and nothing was saved. Calculate the example again in this tab, then choose Save to My workspace."}
      </p>
      <div className={css.row}>
        {/* Before a workspace is open, the panel above holds the main action. */}
        <Link className={open ? `${css.button} ${css.primary}` : css.button} href={CALCULATOR_HREF}>Open the runway calculator</Link>
        {open && <Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link>}
      </div>
    </section>
  );
}

function SavedPanel({ draft, record, replayed }: { draft: HandoffDraft; record: RunVersionView; replayed: boolean }) {
  const same = sameResult(draft.tab, record.summary);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${css.panel} ${css.ok}`} aria-labelledby="personal-saved" data-testid="personal-saved">
      <h2 id="personal-saved" ref={heading} tabIndex={-1} className={css.h2}>{savedLabel(record)}</h2>
      <p>Server time of the save: <span className={css.mono}>{savedAtText(record.savedAt)}</span>. The record holds the six inputs and the result the service calculated.</p>
      {replayed && <p className={css.message}>This request had already been saved. This is the stored record, not a second copy.</p>}
      <div className={css.scroll} role="region" tabIndex={0} aria-label="The result in this tab beside the saved record">
        <table className={css.table}>
          <thead><tr><th scope="col">Result</th><th scope="col" className={css.num}>Runway</th><th scope="col">First month below zero</th><th scope="col" className={css.num}>Cash, Dec 2028</th></tr></thead>
          <tbody>
            <tr><th scope="row">In this tab · unsaved</th><td className={css.num}>{runwayText(draft.tab.runwayMonths)}</td><td>{firstNegativeText(draft.tab.firstNegativeLabel)}</td><td className={css.num}>{usdAmount(draft.tab.closingCash)}</td></tr>
            <tr><th scope="row">{record.displayId} v{record.version} · saved</th><td className={css.num}>{runwayText(record.summary.runwayMonths)}</td><td>{firstNegativeText(record.summary.firstNegativeLabel)}</td><td className={css.num}>{usdAmount(record.summary.closingCash)}</td></tr>
          </tbody>
        </table>
      </div>
      {same
        ? <p data-testid="personal-saved-compare">The service calculated the same result as this tab.</p>
        : <p className={`${css.message} ${css.warn}`} data-testid="personal-saved-compare">The service&rsquo;s result differs from the one in this tab. Both are shown above. The saved record is the service&rsquo;s.</p>}
      {!record.reproduced && <p className={`${css.message} ${css.warn}`}>Warning: when the service calculated the stored inputs again, it did not get the stored result. Do not rely on this record.</p>}
      <div className={css.row}>
        <Link className={`${css.button} ${css.primary}`} href={runHref(record.displayId, record.version)}>Open {record.displayId} v{record.version}</Link>
        <Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link>
        <Link className={css.link} href={CALCULATOR_HREF}>Back to the calculator</Link>
      </div>
    </section>
  );
}

function ConsentForm({ asks, draft, busy, setBusy, unsure, onUnsure, onSaved, onRefusal }: {
  asks: Fetcher; draft: HandoffDraft; busy: boolean; setBusy: (busy: boolean) => void; unsure: boolean; onUnsure: () => void; onSaved: (record: RunVersionView, replayed: boolean) => void; onRefusal: (refusal: Refusal) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tick = useRef<HTMLInputElement>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!consent) {
      setProblem(saveProblem("Tick the box to confirm the copy. Nothing was sent and nothing was saved.", unsure));
      tick.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const outcome = await saveRun(draft.inputs, consent, undefined, undefined, asks);
    setBusy(false);
    if (outcome.kind === "ok") return onSaved(outcome.data, outcome.replayed);
    if (isPageRefusal(outcome)) return onRefusal(outcome);
    if (outcome.kind === "unconfirmed") onUnsure();
    setProblem(saveProblem(outcome.kind === "not_found" ? "The workspace service did not find My workspace. Nothing was saved." : outcome.reason, unsure));
  }
  return (
    <form className={css.panel} onSubmit={submit} noValidate aria-labelledby="personal-review" data-testid="personal-consent">
      <h2 id="personal-review" className={css.h2}>Review and save</h2>
      <dl className={css.facts}>
        <dt>Destination</dt><dd>My workspace · Only you</dd>
        <dt>What is copied</dt><dd>The six inputs above and the name of the example, <span className={css.mono}>example-runway-1</span>.</dd>
        <dt>What is not copied</dt><dd>The result in this tab. The service calculates its own from the six inputs and stores that.</dd>
        <dt>Version to be created</dt><dd>A new run, version 1. The service gives it the next run number.</dd>
        <dt>Removing it later</dt><dd>{ERASE_LATER_TEXT}</dd>
      </dl>
      <p className={css.notice}>{NOTICE_TEXT}</p>
      <label className={css.check}>
        <input ref={tick} type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); setProblem(null); }}
          aria-describedby={problem ? "personal-save-problem" : undefined} />
        <span>Copy these six inputs to My workspace. They are synthetic, not real company figures.</span>
      </label>
      <div className={css.row}>
        <button type="submit" className={`${css.button} ${css.primary}`} aria-disabled={busy}>{busy ? "Saving…" : "Save to My workspace"}</button>
        <Link className={css.link} href={calculatorHref(draft.localRunId)}>Cancel and go back to the calculator</Link>
      </div>
      {problem && <p id="personal-save-problem" className={`${css.message} ${css.bad}`} role="alert" data-testid="personal-save-problem"><b>{unsure ? "Not confirmed." : "Not saved."}</b> {problem}</p>}
    </form>
  );
}

export function SaveRun({ gate, asks, onChanged }: { gate: GateProps; asks: Fetcher | null; onChanged: () => void }) {
  const { access, onRefusal } = gate;
  // Read after mount: the server has no tab storage, so the first render is the same on both sides.
  const [reading, setReading] = useState<HandoffReading | null>(null);
  const [saved, setSaved] = useState<{ record: RunVersionView; replayed: boolean } | null>(null);
  // A save without a readable answer may have been stored. Until a save is confirmed, no part of the page says that nothing was.
  const [lost, setLost] = useState(false);
  // True while a save is on its way. The page can be closed before the answer: that save is not confirmed either.
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReading(readHandoff(tabStorage())); }, []);
  const open = access?.kind === "ok";
  const unsure = lost || (busy && !open);
  const shown = open ? saved : null;
  const closed = closedRefusal(access) !== null;
  // A calculation that was not saved is this tab's own and stays when the page is closed. A saved one is a record: it leaves
  // the page like every other record, and nothing calls it unsaved.
  const draft = reading?.kind === "draft" && (open || !saved) ? reading.draft : null;
  const draftId = draft?.localRunId ?? null;
  return (
    <>
      {/* The form and the saved record link to the calculator themselves. */}
      {(open || access?.kind === "first_visit") && <WaysOn calculator={!open} draftId={draftId} />}
      <Gate {...gate} view={saved ? "runs" : "save"} draftId={draftId} unsure={unsure && !saved} />
      {reading === null && <p className={css.message} role="status">Reading the calculation from this tab.</p>}
      {/* While saving is refused, "calculate, then save" would lead round in a circle, so that card is left out. */}
      {access && !closed && reading && reading.kind !== "draft" && <NoDraft reading={reading} open={open} />}
      {/* Another account sees no figure here. The calculator shows an unsaved calculation again. */}
      {draft && access?.kind !== "changed" && <DraftCard draft={draft} saved={shown?.record ?? null} unsure={unsure} closed={closed} />}
      {asks && draft && (shown
        ? <SavedPanel draft={draft} record={shown.record} replayed={shown.replayed} />
        : <ConsentForm asks={asks} draft={draft} busy={busy} setBusy={setBusy} unsure={unsure} onUnsure={() => setLost(true)} onRefusal={onRefusal} onSaved={(record, replayed) => {
            setSaved({ record, replayed });
            onChanged();
            // The draft is saved now, so it no longer waits in the tab. The page keeps its copy to show beside the record. A
            // newer calculation that has taken its place there meanwhile is not saved, and stays.
            if (returningDraft(draft.localRunId, tabStorage())) removeHandoff(tabStorage());
          }} />)}
    </>
  );
}
