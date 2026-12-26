"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { usd } from "@/lib/m8/fixtures";
import { roundingNote } from "@/lib/m8/model-workspace";
import { runName, withRunNames } from "@/lib/m8/run-name";
import {
  draftFile,
  draftIssues,
  EXPORT_LABEL,
  exportState,
  PEOPLE,
  reportingMethodology,
  reportingPeriod,
  RISK_FIGURES,
  selectionMoved,
  selectionMovedMessage,
  SOURCE_CHANGE,
  sourceCatalog,
  sourceChanged,
  startDraft,
  stillNeeded,
  TEMPLATES,
  totalRefusal,
  VISIBILITY,
  type Change,
  type Draft,
  type Issue,
  type Preview,
  type ScenarioContext,
  type SourceId,
  type TemplateId,
} from "@/lib/m8/report-builder";
import { useWorkspace } from "./workspace-provider";

import stack from "./comparison-report.module.css";
import styles from "./report-builder.module.css";

const TONE = { blocked: "bad", not_generated: "", stale: "wa", ready: "ok" } as const;

/** What each compared run returned, in the preview's table. */
type CitedRun = NonNullable<ReturnType<typeof draftFile>["comparison"]>["runs"][number];
const RESULTS: readonly (readonly [label: string, value: (run: CitedRun) => string])[] = [
  ["Closing cash, Dec 2028 (USD)", (run) => usd(run.closingUsd)],
  ["Runway (full months)", (run) => run.runwayMonths],
  ["First month below zero", (run) => run.firstMonthBelowZero ?? "None through Dec 2028"],
];

const fieldId = (field: Issue["field"]) => `rb-field-${field}`;
const errorId = (field: Issue["field"]) => `rb-error-${field}`;

/** An issue as it is shown: a run calculated in this tab goes by its name instead of its ID. */
type ShownIssue = Issue & { text: string };

/** The corrections for one field, beside it. The summary is the alert, so these are not announced a second time. */
function FieldErrors({ field, issues }: { field: Issue["field"]; issues: readonly ShownIssue[] }) {
  const own = issues.filter((i) => i.field === field);
  if (!own.length) return null;
  return (
    <div id={errorId(field)} className="col sm" style={{ gap: 4, color: "var(--bad)", overflowWrap: "anywhere" }}>
      {own.map((i) => <p key={i.message} style={{ margin: 0 }}>{i.text}</p>)}
    </div>
  );
}

/**
 * Report builder (#108). Audience, sources at pinned versions, period and methodology come first;
 * the preview and its download follow from them. Local to this tab: nothing is sent or published.
 */
export function ReportBuilder({ runId = "RUN-2291", compareId }: { runId?: string; compareId?: string } = {}) {
  const { runs } = useWorkspace();
  // The same default pair the financial journey above selects (#108 scenario comparison).
  const scenario: ScenarioContext = { base: runId, comparison: compareId ?? (runId === "RUN-2292" ? "RUN-2291" : "RUN-2292"), runs };
  const [stored, setDraft] = useState<Draft>(() => startDraft("scenario_comparison", scenario));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [note, setNote] = useState("");
  const [focus, setFocus] = useState<{ target: "issues" | "preview" | "note"; tick: number } | null>(null);
  const issuesRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLHeadingElement>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!focus) return;
    ({ issues: issuesRef, preview: previewRef, note: noteRef })[focus.target].current?.focus();
  }, [focus]);
  const moveFocus = (target: "issues" | "preview" | "note") => setFocus((f) => ({ target, tick: (f?.tick ?? 0) + 1 }));

  const isScenario = stored.template === "scenario_comparison";
  // Until a preview exists there is nothing to supersede, so the comparison follows the runs selected on the page.
  const draft: Draft = isScenario && !preview ? { ...stored, sources: [scenario.base, scenario.comparison] } : stored;
  const template = TEMPLATES[draft.template];
  const catalog = sourceCatalog(scenario, draft.sources);
  const runOf = (id: SourceId) => runs.find((run) => run.id === id);
  const nameOf = (id: SourceId) => { const run = runOf(id); return run ? runName(run) : id; };
  const templateSources: readonly SourceId[] = isScenario ? draft.sources : template.sources;
  const issues = draftIssues(draft, scenario);
  const shown: ShownIssue[] = attempted ? issues.map((issue) => ({ ...issue, text: withRunNames(issue.message, runs) })) : [];
  const invalid = (field: string) => shown.some((i) => i.field === field);
  const described = (field: Issue["field"]) => ({ "aria-invalid": invalid(field) || undefined, "aria-describedby": invalid(field) ? errorId(field) : undefined });
  const state = exportState(draft, preview, changes, scenario);
  const moved = selectionMoved(draft, scenario);
  const lastChange = changes.findLast((c) => sourceChanged(draft, c));
  const file = preview ? draftFile(preview, changes, scenario) : null;
  const shownFile = state === "ready" || state === "stale" ? file : null;
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggle = <T,>(list: readonly T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));
  const recipientSources = state === "ready" || state === "stale" ? preview?.draft.sources : undefined;
  const [baseRun, comparisonRun] = shownFile?.comparison ? [runOf(shownFile.comparison.base), runOf(shownFile.comparison.comparison)] : [];
  const rounding = baseRun && comparisonRun ? roundingNote(baseRun, comparisonRun) : null;
  // Nothing is blocked before the first attempt: the draft is unfinished, and the line says what is missing.
  const untried = state === "blocked" && !attempted;

  function chooseTemplate(id: TemplateId) {
    setDraft(startDraft(id, scenario));
    setPreview(null);
    setAttempted(false);
    setNote("");
  }
  /** From the summary to the control that fixes the issue: the source it says is missing, the current choice, or the first control. */
  function openField(event: MouseEvent<HTMLAnchorElement>, issue: Issue) {
    event.preventDefault();
    const field = document.getElementById(fieldId(issue.field));
    if (!(field instanceof HTMLFieldSetElement)) {
      field?.focus();
      return;
    }
    // A cited source that no longer exists starts the message; a required one that is not cited is named inside it.
    const source = draft.sources.find((id) => issue.message.startsWith(`${id} `))
      ?? template.sources.find((id) => !draft.sources.includes(id) && issue.message.includes(id));
    const control = (source && field.querySelector<HTMLElement>(`[data-source="${CSS.escape(source)}"] input:enabled`))
      || field.querySelector<HTMLElement>('input[type="radio"]:checked:enabled')
      || field.querySelector<HTMLElement>("input:enabled, button:enabled");
    (control || field).focus();
  }
  function generate() {
    setAttempted(true);
    if (issues.length) {
      setNote("");
      moveFocus("issues");
      return;
    }
    setDraft(draft);
    setPreview({ draft, generatedAt: Date.now(), changesSeen: changes.length });
    setNote("Preview generated in this tab. Nothing was sent or published.");
    moveFocus("preview");
  }
  function simulateChange() {
    if (draft.template === "scenario_comparison") return;
    const change = { seq: changes.length + 1, ...SOURCE_CHANGE[draft.template] };
    setChanges((c) => [...c, change]);
    setNote(`Source changed: ${change.message}`);
    moveFocus("note");
  }
  function download() {
    if (!file || state !== "ready") return;
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: `${draft.template}-report-preview.json` });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section id="report-builder" tabIndex={-1} className="card col" aria-labelledby="rb-h" data-testid="report-builder" style={{ gap: 14 }}>
      <div className="ch">
        <h2 id="rb-h" className="b" style={{ fontSize: 16 }}>Build a report</h2>
        <span className="chip sim">Local preview in this tab</span>
      </div>
      <p className="sm mu">
        Start from who the report is for and what it may cite. Sources are pinned to the versions shown. Nothing is sent,
        scheduled or published. This builder has no saved report to retrieve from GeFi. Its JSON is a local file. The sample runs hold synthetic demo data; figures you entered are not verified.
      </p>
      {runOf(runId) && <p className="sm">
        For one run with its six inputs, monthly figures and chart, print <Link href="#local-report-h">the report of {nameOf(runId)}</Link> instead.
      </p>}

      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
        <legend className="sec" style={{ fontSize: 12, marginBottom: 6 }}>1 · Report type</legend>
        {Object.values(TEMPLATES).map((t) => (
          <label key={t.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input type="radio" name="rb-template" checked={draft.template === t.id} onChange={() => chooseTemplate(t.id)} style={{ marginTop: 3, flexShrink: 0 }} />
            <span><b>{t.label}</b><span className="sm mu" style={{ display: "block" }}>{t.id === "scenario_comparison" ? `${nameOf(scenario.base)} against ${nameOf(scenario.comparison)}, the runs selected above` : t.sources.join(", ")} · starts a new draft</span></span>
          </label>
        ))}
      </fieldset>

      <div className="col" style={{ gap: 10 }}>
        <h3 className="sec" style={{ fontSize: 12 }}>2 · Audience</h3>
        <div className="col" style={{ gap: 4 }}>
          <label className="col sm" style={{ gap: 4 }}>
            <span className="b">Title</span>
            <input id={fieldId("title")} className="btn" style={{ textAlign: "left" }} value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} {...described("title")} />
          </label>
          <FieldErrors field="title" issues={shown} />
        </div>
        <div className="col" style={{ gap: 4 }}>
          <label className="col sm" style={{ gap: 4 }}>
            <span className="b">Purpose (required)</span>
            <input id={fieldId("purpose")} className="btn" style={{ textAlign: "left" }} value={draft.purpose} maxLength={200} placeholder={isScenario ? "For example: brief the board on cash runway" : "For example: brief the credit committee on readiness"} onChange={(e) => set({ purpose: e.target.value })} {...described("purpose")} aria-describedby={invalid("purpose") ? errorId("purpose") : "rb-hint-purpose"} />
          </label>
          {!invalid("purpose") && <p id="rb-hint-purpose" className="sm mu">Needed before a preview can be made. It is printed on the report.</p>}
          <FieldErrors field="purpose" issues={shown} />
        </div>
        <fieldset id={fieldId("visibility")} tabIndex={-1} className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} {...described("visibility")}>
          <legend className="sm b" style={{ marginBottom: 4 }}>Intended visibility</legend>
          <FieldErrors field="visibility" issues={shown} />
          {VISIBILITY.map((v) => (
            <label key={v.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="radio" name="rb-visibility" value={v.id} checked={draft.visibility === v.id} onChange={() => set({ visibility: v.id })} style={{ marginTop: 3, flexShrink: 0 }} />
              <span>{v.label}{!v.supported && <span className="chip" style={{ marginLeft: 6 }}>Not available</span>}<span className="sm mu" style={{ display: "block" }}>{v.id === "named" ? "Record who the local preview is intended for." : v.detail}</span></span>
            </label>
          ))}
        </fieldset>
        {draft.visibility === "named" && (
          <fieldset id={fieldId("recipients")} tabIndex={-1} className="col" style={{ border: 0, padding: 0, margin: 0, gap: 4 }} {...described("recipients")}>
            <legend className="sm b" style={{ marginBottom: 4 }}>Named recipients</legend>
            <FieldErrors field="recipients" issues={shown} />
            {PEOPLE.map((p) => (
              <label key={p} className="row sm" style={{ gap: 8 }}>
                <input type="checkbox" checked={draft.recipients.includes(p)} onChange={(e) => set({ recipients: toggle(draft.recipients, p, e.target.checked) })} style={{ flexShrink: 0 }} />
                {p}
              </label>
            ))}
          </fieldset>
        )}
        {draft.visibility === "named" && (
          <section className="call col" aria-labelledby="rb-handoff-h" style={{ gap: 6 }}>
            <h4 id="rb-handoff-h" className="sm b">Named-recipient handoff</h4>
            <dl className="kvs sm">
              <dt>Intended recipients</dt>
              <dd>{draft.recipients.length ? draft.recipients.join(", ") : "None selected"}</dd>
              <dt>Preview source versions</dt>
              <dd>{recipientSources ? (
                <>
                  {state === "stale" ? <span>Superseded preview</span> : null}
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {recipientSources.map((id) => <li key={id}>{nameOf(id)} · {catalog[id]?.version ?? "not in this tab"}</li>)}
                  </ul>
                </>
              ) : "No preview for the current draft"}</dd>
              <dt>Authorized report version</dt><dd>Unavailable in this local builder</dd>
              <dt>Delivery</dt><dd>Unavailable · local preview or JSON download only</dd>
            </dl>
          </section>
        )}
      </div>

      <fieldset id={fieldId("sources")} tabIndex={-1} className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} data-testid="rb-sources" {...described("sources")}>
        <legend className="sec" style={{ fontSize: 12, marginBottom: 6 }}>3 · Sources, pinned versions</legend>
        <FieldErrors field="sources" issues={shown} />
        {isScenario && <p className="sm mu" style={{ margin: 0 }}>Cited in order: base, then comparison, as selected above. Changing that selection after a preview marks the preview as superseded.</p>}
        {templateSources.map((id: SourceId, index) => {
          const s = catalog[id];
          return (
            <label key={id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }} data-source={id} data-exists={s.exists}>
              {isScenario
                ? <span className="chip" style={{ flexShrink: 0 }}>{index === 0 ? "Base" : "Comparison"}</span>
                : <input type="checkbox" checked={draft.sources.includes(id)} onChange={(e) => set({ sources: toggle(draft.sources, id, e.target.checked) })} style={{ marginTop: 3, flexShrink: 0 }} />}
              <span>
                <b className={runOf(id)?.origin === "local_session" ? undefined : "mono"}>{nameOf(id)}</b> · {s.kind} · {s.label}{" "}
                {s.exists ? <span className="sm mu">({s.version})</span> : <span className="chip bad">Missing</span>}
                <span className="sm mu" style={{ display: "block" }}>{s.note}</span>
              </span>
            </label>
          );
        })}
        <dl className="kvs sm" style={{ marginTop: 6 }}>
          <dt>Reporting period</dt><dd>{reportingPeriod(draft, scenario)}</dd>
          <dt>Methodology</dt><dd>{reportingMethodology(draft)}</dd>
        </dl>
        {moved && (
          <div className="call wa sm col" role="alert" aria-labelledby="rb-moved-h" data-testid="rb-selection-moved" style={{ gap: 6 }}>
            <h3 id="rb-moved-h" className="b sm">A cited run changed: restart this draft</h3>
            <span><b>Selection changed.</b> {withRunNames(selectionMovedMessage(draft, scenario), runs)} The earlier preview is not silently refreshed.</span>
            <span><button type="button" className="btn s" onClick={() => chooseTemplate("scenario_comparison")}>Start a comparison of {nameOf(scenario.base)} against {nameOf(scenario.comparison)}</button></span>
          </div>
        )}
      </fieldset>

      {draft.template === "portfolio_scenario" && (
        <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} data-testid="rb-risk">
          <legend className="sec" style={{ fontSize: 12, marginBottom: 6 }}>4 · Risk figures for PF-01 @ Nov 30, 2026</legend>
          {RISK_FIGURES.map((f) => (
            <label key={f.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="checkbox" checked={draft.risk.includes(f.id)} onChange={(e) => set({ risk: toggle(draft.risk, f.id, e.target.checked) })} style={{ marginTop: 3, flexShrink: 0 }} data-figure={f.id} />
              <span>{f.label}: <span className="mono">USD {usd(f.value)}</span><span className="sm mu" style={{ display: "block" }}>{f.scope} · {f.method} · demo fixture record</span></span>
            </label>
          ))}
          <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
            <button type="button" className="btn s" onClick={() => setNote(totalRefusal(draft.risk))}>Add a total of the selected figures</button>
          </div>
        </fieldset>
      )}

      {shown.length > 0 && (
        <div ref={issuesRef} tabIndex={-1} className="call bad col" role="alert" data-testid="rb-issues" style={{ gap: 4 }}>
          <b className="sm">The preview was not generated. {shown.length === 1 ? "One item needs" : `${shown.length} items need`} attention:</b>
          <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>{shown.map((i) => (
            <li key={i.message}>
              <a href={`#${fieldId(i.field)}`} onClick={(event) => openField(event, i)} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, textDecoration: "underline", overflowWrap: "anywhere" }}>{i.text}</a>
            </li>
          ))}</ul>
        </div>
      )}

      <div className="acts" role="group" aria-label="Report actions">
        <button type="button" className="btn p" onClick={generate}>{lastChange ? "Generate historical preview" : preview ? "Generate preview again" : "Generate preview"}</button>
        {!isScenario && <button type="button" className="btn" onClick={simulateChange}>Simulate a source change</button>}
        {state === "ready" && (
          <>
            <button type="button" className="btn" onClick={download}>Download preview (JSON)</button>
            <button type="button" className="btn" onClick={() => window.print()}>Print local preview</button>
          </>
        )}
      </div>
      {!isScenario && <p className="sm mu">“Simulate a source change” shows how a preview is marked superseded when a record it cites moves on. No record is changed.</p>}
      <p className="sm" data-testid="rb-export" data-state={state}>
        <b>File:</b> <span className={`chip ${untried ? "" : TONE[state]}`}>{EXPORT_LABEL[untried ? "not_generated" : state]}</span>
        {state === "ready" && file?.sourceStatus === "historical" && " · historical sources"}
        {untried ? ` · Still needed: ${stillNeeded(issues)}.` : state !== "ready" && " · no download is offered."}
      </p>
      <p ref={noteRef} tabIndex={-1} role="status" className="sm" data-testid="rb-note">{note}</p>

      {shownFile && (
        <article className={`card ${styles.preview}`} data-testid="rb-preview" data-stale={state === "stale"} aria-labelledby="rb-preview-h">
          {/* The stale notice stays outside the repeated print header so that header still fits on every printed page
              and each page keeps the " · superseded" title (#108 / #951). Chromium stops repeating that header on short
              sheets, so a stale preview also labels every printed page in the page margin. Fixed text only. */}
          {state === "stale" && (
            <style>{'@media print { @page { @top-left { content: "Superseded report preview \\00B7  not current"; font-size: 8pt; } } }'}</style>
          )}
          {state === "stale" && moved && (
            <p className="call wa sm" data-testid="rb-stale">
              <span><b>Stale.</b> {withRunNames(selectionMovedMessage(draft, scenario), runs)} Figures below are kept readable and marked superseded; no download is offered.</span>
            </p>
          )}
          {state === "stale" && !moved && lastChange && (
            <p className="call wa sm" data-testid="rb-stale">
              <span><b>Stale.</b> {lastChange.message} Figures below are kept readable and marked superseded. Generate a historical preview to download the original pinned versions with this warning.</span>
            </p>
          )}
          <header className={styles.identity}>
            <h3 id="rb-preview-h" ref={previewRef} tabIndex={-1} className="b">{shownFile.title}{state === "stale" ? " · superseded" : shownFile.sourceStatus === "historical" ? " · historical sources" : ""}</h3>
            <dl className={styles.facts}>
              <dt>Period</dt><dd>{shownFile.period}</dd>
              <dt>Intended visibility</dt>
              <dd>{VISIBILITY.find((v) => v.id === shownFile.audience.visibility)!.label}{shownFile.audience.visibility === "named" ? `: ${shownFile.audience.recipients.join(", ")}` : ""} · not sent</dd>
            </dl>
          </header>
          <div className={styles.reportBody}>
            {shownFile.sourceWarnings.map((warning) => <p className="sm" key={warning}>{warning}</p>)}
            {shownFile.comparison && (
              <>
                <div className={styles.riskGroup}>
                  <div className="tw" role="region" aria-label="Result of each run" tabIndex={0}>
                    <table className={`tbl fit sm ${stack.stack}`} data-testid="rb-results">
                      <thead><tr><th scope="col">Result</th>{shownFile.comparison.runs.map((run) => <th key={run.role} scope="col" className="r">{run.role} · {nameOf(run.runId)}</th>)}</tr></thead>
                      <tbody>
                        {RESULTS.map(([label, value]) => (
                          <tr key={label}>
                            <th scope="row" style={{ whiteSpace: "normal" }}>{label}</th>
                            {shownFile.comparison!.runs.map((run) => <td key={run.role} className="r num" data-label={`${run.role} · ${nameOf(run.runId)}`}>{value(run)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div data-testid="rb-comparison">
                  <p className="sm b">{withRunNames(shownFile.comparison.headline, runs)}</p>
                  <dl className={styles.facts}>
                    <dt>Closing-cash difference</dt><dd className="mono">USD {usd(shownFile.comparison.closingDifferenceUsd)}</dd>
                    <dt>Convention</dt><dd>{shownFile.comparison.convention}</dd>
                    <dt>Changed inputs</dt><dd>{shownFile.comparison.changedInputs.length ? shownFile.comparison.changedInputs.map((c) => `${c.name}: Base ${c.base} · Comparison ${c.comparison}`).join("; ") : "None"}</dd>
                  </dl>
                </div>
                {rounding && <p className="sm mu">{rounding}</p>}
              </>
            )}
            <dl className={styles.facts}>
              <dt>Sources</dt>
              <dd>
                <ul>
                  {shownFile.sources.map((source, index) => (
                    <li key={source.id}>
                      {preview?.draft.template === "scenario_comparison" && <b>{index === 0 ? "Base" : "Comparison"} </b>}
                      {runOf(source.id)?.origin === "local_session" && <b>{nameOf(source.id)} · </b>}
                      <span className="mono">{source.id}</span> · {source.kind} · {source.version}
                      <span className={styles.sourceLabel}>{source.label}</span>
                    </li>
                  ))}
                </ul>
              </dd>
              <dt>Purpose</dt><dd>{shownFile.purpose}</dd>
              <dt>Methodology</dt><dd>{shownFile.methodology}</dd>
              <dt>Labels</dt><dd>{shownFile.labels.join(" · ")}</dd>
              <dt>Authorized report version</dt><dd>Unavailable in this local builder</dd>
            </dl>
            {shownFile.riskFigures.map((g) => (
              <div key={g.basis} className={styles.riskGroup}>
                <p className="sm mu">{g.basis} · each figure stands alone, no total</p>
                <div className="tw" role="region" aria-label={`Risk figures, ${g.basis}`} tabIndex={0}>
                  <table className="tbl fit sm" data-basis={g.basis}>
                    <thead><tr><th scope="col">Figure · scope</th><th scope="col" className="r">USD</th></tr></thead>
                    <tbody>{g.figures.map((f) => <tr key={f.id}><th scope="row" style={{ whiteSpace: "normal" }}>{f.label}<span className="sm mu" style={{ display: "block" }}>{f.scope} · {f.method}</span></th><td className="r mono">{usd(f.valueUsd)}</td></tr>)}</tbody>
                  </table>
                </div>
              </div>
            ))}
            <p className="sm mu">Redaction: {shownFile.redaction}</p>
          </div>
        </article>
      )}
    </section>
  );
}
