"use client";

// My workspace (#1256): a private report from one saved run. The run and version are chosen from the service's
// lists, never typed. The audience is "Only you"; a project audience is shown and cannot be chosen. The preview is
// rebuilt from the version as the service returns it at that moment, every figure sits beside the record it came
// from, and the owner ticks their own checks before anything can be downloaded or printed. The report with its
// figures is never stored: it leaves this page only as a file the owner downloads or a page the owner prints.
// Where the deployment keeps drafts, stored-drafts.tsx lets the owner keep and reopen the choices (run, version,
// parts) as a draft. That panel appears only after the service returned the list of drafts. Without it this page
// sends no write and does what it did before; it adds one sentence when the list could not be read.
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ASM_0007_V4, runCashFlow } from "@/lib/m8/fixtures";
import {
  CONTENT_CHOICES, DEFAULT_CONTENTS, DRAFTS_KEPT_TEXT, NOT_STORED_TEXT, PROJECT_AUDIENCE_LABEL, PROJECT_AUDIENCE_REASON, REPORT_AUDIENCE, REPORT_REVIEW,
  REPORT_SHARING, REPORT_STATE, SELF_CHECKS, buildPersonalReport, downloadNote, exportFile, exportState, normalContents, preselected, selectionKey, superseded,
  type ContentId, type PersonalReport as Report, type Preview, type SelfCheckId,
} from "@/lib/m8/personal-report";
import {
  CALCULATOR_HREF, PERSONAL_ROUTE, isPageRefusal, listRuns, readRun, readRunVersion, runHref, runwayText, savedAtText, usdAmount,
  type Fetcher, type Refusal, type RunVersionView,
} from "@/lib/m8/personal-workspace";
import css from "./personal.module.css";
import { DRAFTS_UNREAD_TEXT } from "@/lib/m8/personal-stored-report";
import { StoredDraftsPanel, useStoredDrafts } from "./stored-drafts";

type Props = { asks: Fetcher; address: { runId: string; version: number | null } | null; changes: number; onRefusal: (refusal: Refusal, said?: string) => void };
type Listed = { kind: "ok"; runs: RunVersionView[] } | { kind: "problem"; reason: string } | null;

// Printing shows the previewed report alone, dark text on white. The controls are left out of the print.
const PRINT_RULES = `@media print {
  body * { visibility: hidden !important; }
  [data-report-print], [data-report-print] * { visibility: visible !important; color: #000 !important; background: #fff !important; border-color: #777 !important; }
  [data-report-print] { position: absolute; left: 0; top: 0; width: 100%; }
  [data-report-print] [data-no-print] { display: none !important; }
}`;

function ReportBody({ report }: { report: Report }) {
  const name = `${report.source.displayId} v${report.source.version}`;
  return (
    <>
      <h3 className={css.h3} data-testid="personal-report-title">{report.title}</h3>
      <p className={css.row}>
        <span className={`${css.pill} ${css.pillUnsaved}`}>{report.state}</span>
        <span className={css.pill}>{report.review}</span>
        <span className={css.pill}>Audience: {report.audience}</span>
        <span className={css.pill}>Sharing: {report.sharingAuthorization}</span>
      </p>
      <p className={css.notice}>{report.notice}</p>
      <p className={css.muted}>{report.storage} Prepared {savedAtText(report.preparedAt)} by this browser&rsquo;s clock.</p>

      <h4 className={css.h3}>Source run</h4>
      <dl className={css.facts} data-testid="personal-report-source">
        <dt>Run and version</dt><dd><b>{name}</b> in {report.source.workspace}</dd>
        <dt>Saved</dt><dd>{savedAtText(report.source.savedAt)} (the service&rsquo;s time)</dd>
        <dt>Record</dt><dd className={css.mono}>{report.source.recordId}</dd>
        <dt>Input digest</dt><dd className={css.mono}>{report.source.inputDigest}</dd>
        <dt>Result digest</dt><dd className={css.mono}>{report.source.resultDigest}</dd>
        <dt>Notice</dt><dd className={css.mono}>{report.noticeVersion}</dd>
        <dt>Data class</dt><dd>{report.dataClass}</dd>
      </dl>

      <h4 className={css.h3}>The answer, beside the record it came from</h4>
      <div className={css.scroll} role="region" tabIndex={0} aria-label={`Figures of the report beside their source in ${name}`}>
        <table className={css.table} data-testid="personal-report-figures">
          <thead><tr><th scope="col">Figure</th><th scope="col" className={css.num}>In the report</th><th scope="col" className={css.num}>As stored</th><th scope="col">Source</th></tr></thead>
          <tbody>
            {report.figures.map((figure) => (
              <tr key={figure.id}>
                <th scope="row">{figure.name}</th>
                <td className={css.num}>{figure.text}</td>
                <td className={css.num}>{figure.exact === null ? "none" : String(figure.exact)} <span className={css.muted}>({figure.unit})</span></td>
                <td className={css.mono}>{figure.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {report.inputs && (
        <>
          <h4 className={css.h3}>The six stored inputs</h4>
          <div className={css.scroll} role="region" tabIndex={0} aria-label={`The six stored inputs of ${name} beside their source`}>
            <table className={css.table} data-testid="personal-report-inputs">
              <thead><tr><th scope="col">Input</th><th scope="col" className={css.num}>In the report</th><th scope="col" className={css.num}>As stored</th><th scope="col">Source</th></tr></thead>
              <tbody>
                {report.inputs.map((row) => (
                  <tr key={row.id}><th scope="row">{row.name}</th><td className={css.num}>{row.text}</td><td className={css.num}>{String(row.exact)}</td><td className={css.mono}>{row.source}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {report.difference && (
        <>
          <h4 className={css.h3}>What changed from v{report.difference.fromVersion}</h4>
          <div className={css.scroll} role="region" tabIndex={0} aria-label={`Version ${report.difference.fromVersion} beside version ${report.source.version}`}>
            <table className={css.table} data-testid="personal-report-difference">
              <thead><tr><th scope="col">Item</th><th scope="col" className={css.num}>v{report.difference.fromVersion}</th><th scope="col" className={css.num}>v{report.source.version}</th></tr></thead>
              <tbody>
                {[...report.difference.inputs, ...report.difference.results].map((row) => (
                  <tr key={row.name}><th scope="row">{row.name}</th><td className={css.num}>{row.earlier}</td><td className={css.num}>{row.later}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {report.monthly && (
        <>
          <h4 className={css.h3}>Month-end cash, 24 months</h4>
          <p className={css.muted}>{report.monthly.origin}</p>
          <div className={css.scroll} role="region" tabIndex={0} aria-label={`Month-end cash calculated in this browser from the stored inputs of ${name}`}>
            <table className={css.table} data-testid="personal-report-monthly">
              <thead><tr><th scope="col">Month</th><th scope="col" className={css.num}>Month-end cash (USD)</th></tr></thead>
              <tbody>{report.monthly.rows.map((row) => <tr key={row.month}><th scope="row">{row.label}</th><td className={css.num}>{usdAmount(row.cash)}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}

      {report.omitted.map((part) => (
        <p key={part.id} className={`${css.message} ${css.warn}`} data-testid="personal-report-omitted">
          Left out: {CONTENT_CHOICES.find((choice) => choice.id === part.id)?.name}. {part.reason}
        </p>
      ))}

      <h4 className={css.h3}>What this report is</h4>
      <dl className={css.facts} data-testid="personal-report-labels">
        {report.labels.map((row) => (
          <div key={row.label} style={{ display: "contents" }}>
            <dt>{row.label}</dt><dd><b>{row.value}</b><br /><span className={css.muted}>{row.detail}</span></dd>
          </div>
        ))}
      </dl>

      <h4 className={css.h3}>Method and limits</h4>
      <ul>{report.methodAndLimits.map((line) => <li key={line}>{line}</li>)}</ul>
    </>
  );
}

export function PersonalReport({ asks, address, changes, onRefusal }: Props) {
  const [listed, setListed] = useState<Listed>(null);
  const [listAttempt, setListAttempt] = useState(0);
  // null until the person chooses: until then the address may preselect, when the service's lists hold what it names.
  const [pick, setPick] = useState<{ runId: string; version: number | null } | null>(null);
  const [held, setHeld] = useState<{ key: string; state: Listed }>({ key: "", state: null });
  const [versionAttempt, setVersionAttempt] = useState(0);
  const [contents, setContents] = useState<ContentId[]>([...DEFAULT_CONTENTS]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [blocked, setBlocked] = useState<{ key: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState<SelfCheckId[]>([]);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  // Focus moves in the same step that shows the preview: an animation frame could come before the heading existed.
  // A preview retired by a later choice is not shown, so there is no heading then and focus stays on that choice.
  useLayoutEffect(() => reviewHeading.current?.focus(), [preview]);
  // Drafts kept in My workspace. `drafts.on` is true only once the service returned the list of drafts.
  const drafts = useStoredDrafts(asks, onRefusal);

  useEffect(() => {
    const controller = new AbortController();
    void listRuns(controller.signal, asks).then((outcome) => {
      if (controller.signal.aborted) return;
      if (isPageRefusal(outcome)) return onRefusal(outcome);
      if (outcome.kind === "ok") return setListed({ kind: "ok", runs: outcome.data.runs });
      setListed({ kind: "problem", reason: outcome.kind === "unconfirmed" || outcome.kind === "refused" ? outcome.reason : "The workspace service did not find your saved runs." });
    });
    return () => controller.abort();
  }, [asks, listAttempt, changes, onRefusal]);

  const runs = listed?.kind === "ok" ? listed.runs : [];
  const fromAddress = pick ? null : preselected(address, runs);
  const runChoice = pick?.runId ?? fromAddress?.runId ?? null;
  const chosenRun = runs.some((run) => run.displayId === runChoice) ? runChoice : null;

  const versionsKey = `${chosenRun}/${versionAttempt}`;
  useEffect(() => {
    if (!chosenRun) return;
    const controller = new AbortController();
    void readRun(chosenRun, controller.signal, asks).then((outcome) => {
      if (controller.signal.aborted) return;
      if (isPageRefusal(outcome)) return onRefusal(outcome);
      const set = (state: Listed) => setHeld({ key: versionsKey, state });
      if (outcome.kind !== "ok") return set({ kind: "problem", reason: outcome.kind === "unconfirmed" || outcome.kind === "refused" ? outcome.reason : "The workspace service did not find this run." });
      const rows = [...outcome.data.runs].sort((a, b) => a.version - b.version);
      if (!rows.length || rows.some((row, i) => row.displayId !== chosenRun || (i > 0 && row.version === rows[i - 1].version)))
        return set({ kind: "problem", reason: "The service returned no version, records of another run, or one version twice. Nothing is shown." });
      set({ kind: "ok", runs: rows });
    });
    return () => controller.abort();
  }, [asks, chosenRun, versionsKey, onRefusal]);

  const versionState = chosenRun && held.key === versionsKey ? held.state : null;
  const versions = versionState?.kind === "ok" ? versionState.runs : [];
  const versionChoice = pick ? pick.version : fromAddress?.version ?? null;
  const chosenVersion = versions.find((row) => row.version === versionChoice) ?? null;
  // Version 1 has no version before it, so that part cannot be chosen for it.
  const noEarlier = chosenVersion !== null && chosenVersion.previousVersion === null;
  const parts = noEarlier ? contents.filter((id) => id !== "difference") : contents;
  const selection = chosenRun && chosenVersion ? { runId: chosenRun, version: chosenVersion.version, contents: parts } : null;
  const key = selection ? selectionKey(selection) : "";
  const gate = exportState(preview, selection, ticked);
  const stale = preview !== null && !gate.allowed && gate.code === "stale";
  const shown = preview && !stale ? preview : null;
  const blockedNow = blocked && blocked.key === key ? blocked.reason : null;
  const draftState = drafts.state(selection);

  function choose(next: { runId: string; version: number | null }) {
    setPick(next);
    setNote(null);
    // Any choice after the preview retires it for good: choosing the earlier version again does not bring it back.
    setPreview(superseded);
    setTicked([]);
  }

  async function makePreview() {
    if (busy) return;
    setNote(null);
    if (!selection || !chosenVersion) return;
    const at = { ...selection, key };
    setBusy(true);
    setBlocked(null);
    // The version is read again now, so the report is rebuilt from the saved run and the "calculated again" check is from this moment.
    const fresh = await readRunVersion(at.runId, at.version, undefined, asks);
    setBusy(false);
    if (isPageRefusal(fresh)) return onRefusal(fresh);
    const refuse = (reason: string) => { setPreview(null); setTicked([]); setBlocked({ key: at.key, reason }); };
    if (fresh.kind !== "ok") return refuse(fresh.kind === "unconfirmed" || fresh.kind === "refused" ? `${fresh.reason} No report was made.` : "The workspace service did not find this version. No report was made.");
    const record = fresh.data;
    if (record.displayId !== at.runId || record.version !== at.version || record.recordId !== chosenVersion.recordId)
      return refuse("The service returned another record than the one chosen from the list. No report was made.");
    // A saved version is never rewritten. Digests that differ from the row chosen in the list mean the figures
    // shown beside that row are not the ones the service holds now.
    if (record.inputDigest !== chosenVersion.inputDigest || record.resultDigest !== chosenVersion.resultDigest)
      return refuse("The record the service returned now does not carry the digests of the version chosen from the list. No report was made. Read the list again.");
    const earlier = record.previousVersion === null ? undefined : versions.find((row) => row.version === record.previousVersion);
    const monthly = at.contents.includes("monthly")
      ? runCashFlow(ASM_0007_V4, record.inputs).map((period) => ({ month: period.month, label: period.label, cash: period.cash }))
      : undefined;
    const built = buildPersonalReport({ record, earlier, contents: at.contents, monthly, preparedAt: new Date() });
    if (!built.ok) return refuse(built.reason);
    setTicked([]);
    setPreview({ key: at.key, report: built.report });
  }

  function download() {
    const file = exportFile(preview, selection, ticked);
    if (!file.ok) return setNote({ bad: true, text: `Not downloaded. ${file.reason}` });
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([file.text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setNote({ bad: false, text: downloadNote(file.name, drafts.on) });
    } catch {
      setNote({ bad: true, text: "Not downloaded. This browser could not prepare the file. Nothing was sent anywhere." });
    } finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function print() {
    if (!gate.allowed) return setNote({ bad: true, text: `Not printed. ${gate.reason}` });
    setNote(null);
    window.print();
  }

  if (listed === null) return <p className={css.message} role="status">Reading your saved runs.</p>;
  if (listed.kind === "problem") return (
    <section className={`${css.panel} ${css.warn}`} aria-labelledby="personal-report-h" data-testid="personal-report-problem">
      <h2 id="personal-report-h" className={css.h2}>Private report</h2>
      <p role="alert">{listed.reason} No saved run is shown and no report was made.</p>
      <div className={css.row}>
        <button type="button" className={css.button} onClick={() => { setListed(null); setListAttempt((n) => n + 1); }}>Read again</button>
        <Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link>
      </div>
    </section>
  );

  return (
    <>
      <style>{PRINT_RULES}</style>
      <div className={css.row}><Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link></div>
      <section className={css.panel} aria-labelledby="personal-report-h" data-testid="personal-report">
        <div className={css.row}>
          <h2 id="personal-report-h" className={css.h2}>Private report</h2>
          {drafts.on
            ? <span className={`${css.pill} ${draftState.saved ? css.pillSaved : css.pillUnsaved}`} data-testid="personal-report-state">{draftState.text}</span>
            : <span className={`${css.pill} ${css.pillUnsaved}`} data-testid="personal-report-state">{REPORT_STATE} · not stored</span>}
        </div>
        {drafts.on ? <p data-testid="personal-report-drafts-kept">{DRAFTS_KEPT_TEXT}</p> : <p data-testid="personal-report-not-stored">{NOT_STORED_TEXT}</p>}
        {drafts.unread && <p className={`${css.message} ${css.warn}`} role="status" data-testid="personal-report-drafts-unread">{DRAFTS_UNREAD_TEXT}</p>}
        <p className={css.muted}>It is {REPORT_REVIEW}. Sharing through GeFi is {REPORT_SHARING}.</p>

        {runs.length === 0 ? (
          <>
            <p data-testid="personal-report-empty">You have no saved run, so there is nothing to make a report from. Calculate the runway example, then choose Save to My workspace.</p>
            <div className={css.row}><Link className={`${css.button} ${css.primary}`} href={CALCULATOR_HREF}>Open the runway calculator</Link></div>
          </>
        ) : (
          <>
            <h3 className={css.h3}>1. Choose a saved run and version</h3>
            {address && !pick && !fromAddress && (
              <p className={`${css.message} ${css.warn}`} data-testid="personal-report-address">The address names a run that is not in your saved runs, so nothing is preselected. Choose from the list.</p>
            )}
            <fieldset data-testid="personal-report-runs">
              <legend className={css.muted}>Saved run</legend>
              {runs.map((run) => (
                <label key={run.recordId} className={css.check}>
                  <input type="radio" name="personal-report-run" checked={chosenRun === run.displayId} onChange={() => choose({ runId: run.displayId, version: null })} />
                  <span><b>{run.displayId}</b> · latest v{run.version}, saved {savedAtText(run.savedAt)} · runway {runwayText(run.summary.runwayMonths)}</span>
                </label>
              ))}
            </fieldset>
            {chosenRun && versionState === null && <p role="status">Reading the versions of {chosenRun}.</p>}
            {chosenRun && versionState?.kind === "problem" && (
              <>
                <p className={`${css.message} ${css.warn}`} role="alert">{versionState.reason}</p>
                <div className={css.row}><button type="button" className={css.button} onClick={() => setVersionAttempt((n) => n + 1)}>Read again</button></div>
              </>
            )}
            {chosenRun && versions.length > 0 && (
              <fieldset data-testid="personal-report-versions">
                <legend className={css.muted}>Version of {chosenRun}</legend>
                {versions.map((row) => (
                  <label key={row.recordId} className={css.check}>
                    <input type="radio" name="personal-report-version" checked={chosenVersion?.recordId === row.recordId} onChange={() => choose({ runId: chosenRun, version: row.version })} />
                    <span>
                      <b>v{row.version}</b> · saved {savedAtText(row.savedAt)} · runway {runwayText(row.summary.runwayMonths)} · cash, end of Dec 2028 <span className={css.whole}>{usdAmount(row.summary.closingCash)}</span>
                      {!row.reproduced && <> · <b>does not reproduce</b></>}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {chosenRun && versions.length > 0 && !pick && fromAddress && fromAddress.version !== null && !chosenVersion && (
              <p className={`${css.message} ${css.warn}`} data-testid="personal-report-address-version">The address names a version that {chosenRun} does not have, so no version is preselected. Choose from the list.</p>
            )}
            {chosenVersion && <div className={css.row}><Link className={css.link} href={runHref(chosenVersion.displayId, chosenVersion.version)}>Open {chosenVersion.displayId} v{chosenVersion.version}</Link></div>}

            <h3 className={css.h3}>2. Audience</h3>
            <fieldset data-testid="personal-report-audience">
              <legend className={css.muted}>Who this report is for</legend>
              <label className={css.check}>
                <input type="radio" name="personal-report-audience" checked readOnly />
                <span><b>{REPORT_AUDIENCE}</b> · a file on your own device</span>
              </label>
              <label className={css.check}>
                <input type="radio" name="personal-report-audience" disabled aria-describedby="personal-report-project-reason" />
                <span>{PROJECT_AUDIENCE_LABEL} · not available<br /><span id="personal-report-project-reason" className={css.muted}>{PROJECT_AUDIENCE_REASON}</span></span>
              </label>
            </fieldset>

            <h3 className={css.h3}>3. Contents</h3>
            <fieldset data-testid="personal-report-contents">
              <legend className={css.muted}>Parts of the report. There is no free text.</legend>
              {CONTENT_CHOICES.map((choice) => {
                const unavailable = choice.id === "difference" && noEarlier;
                return (
                  <label key={choice.id} className={css.check}>
                    <input type="checkbox" checked={choice.required || (contents.includes(choice.id) && !unavailable)} disabled={choice.required || unavailable}
                      onChange={(event) => { setNote(null); setPreview(superseded); setTicked([]); setContents((before) => normalContents(event.target.checked ? [...before, choice.id] : before.filter((id) => id !== choice.id))); }} />
                    <span><b>{choice.name}</b>{choice.required ? " · always included" : ""}{unavailable ? " · version 1 has no version before it" : ""}<br /><span className={css.muted}>{choice.detail}</span></span>
                  </label>
                );
              })}
            </fieldset>

            <div className={css.row}>
              <button type="button" className={`${css.button} ${css.primary}`} onClick={makePreview} aria-disabled={busy || !selection} data-testid="personal-report-preview-button">
                {busy ? "Reading the saved run…" : preview ? "Preview again" : "Preview for review"}
              </button>
              {!selection && <span className={css.muted}>Choose a run and a version first.</span>}
            </div>
            {blockedNow && <p className={`${css.message} ${css.bad}`} role="alert" data-testid="personal-report-blocked"><b>No report was made.</b> {blockedNow}</p>}
            {stale && <p className={`${css.message} ${css.warn}`} role="alert" data-testid="personal-report-stale">{gate.reason}</p>}
          </>
        )}
      </section>

      <StoredDraftsPanel drafts={drafts} selection={selection} runs={runs} unchecked={gate.allowed ? null : gate.reason}
        onSelect={(choices) => { choose({ runId: choices.runId, version: choices.version }); setContents(choices.contents); }} />

      {shown && (
        <section className={css.panel} aria-labelledby="personal-report-review" data-testid="personal-report-preview" data-report-print>
          <h2 id="personal-report-review" className={css.h2} tabIndex={-1} ref={reviewHeading}>4. Review before export</h2>
          <p className={css.muted} data-no-print>Compare each figure with the record named beside it, then tick the checks. Nothing can be downloaded or printed before that.</p>
          <ReportBody report={shown.report} />
          <h4 className={css.h3}>Checks by the owner</h4>
          <fieldset data-testid="personal-report-checks">
            <legend className={css.muted}>These are your own checks. They are not an independent review.</legend>
            {SELF_CHECKS.map((check) => (
              <label key={check.id} className={css.check}>
                <input type="checkbox" checked={ticked.includes(check.id)}
                  onChange={(event) => { setNote(null); setTicked((before) => (event.target.checked ? [...before.filter((id) => id !== check.id), check.id] : before.filter((id) => id !== check.id))); }} />
                <span>{check.text}</span>
              </label>
            ))}
          </fieldset>
        </section>
      )}

      {runs.length > 0 && (
        <section className={css.panel} aria-labelledby="personal-report-export" data-testid="personal-report-export">
          <h2 id="personal-report-export" className={css.h2}>5. Download or print</h2>
          <p className={css.muted}>The download is a JSON file made in this browser. Printing uses this browser&rsquo;s print window. Neither sends the report anywhere or stores it on the server.</p>
          <div className={css.row}>
            <button type="button" className={`${css.button} ${css.primary}`} onClick={download} aria-disabled={!gate.allowed} data-testid="personal-report-download">Download JSON</button>
            <button type="button" className={css.button} onClick={print} aria-disabled={!gate.allowed} data-testid="personal-report-print">Print</button>
          </div>
          {!gate.allowed && <p className={css.muted} data-testid="personal-report-gate">{gate.reason}</p>}
          {note && <p className={`${css.message} ${note.bad ? css.bad : css.ok}`} role={note.bad ? "alert" : "status"} data-testid="personal-report-note">{note.text}</p>}
        </section>
      )}
    </>
  );
}
