"use client";

import { useEffect, useRef, useState } from "react";
import { usd } from "@/lib/m8/fixtures";
import {
  draftFile,
  draftIssues,
  EXPORT_LABEL,
  exportState,
  PEOPLE,
  RISK_FIGURES,
  riskGroups,
  SOURCE_CHANGE,
  SOURCES,
  startDraft,
  TEMPLATES,
  totalRefusal,
  VISIBILITY,
  type Change,
  type Draft,
  type Preview,
  type SourceId,
  type TemplateId,
} from "@/lib/m8/report-builder";

const TONE = { blocked: "bad", not_generated: "", stale: "wa", ready: "ok" } as const;

/**
 * Report builder (#108). Audience, sources at pinned versions, period and methodology come first;
 * the preview and its download follow from them. Local to this tab: nothing is sent or published.
 */
export function ReportBuilder() {
  const [draft, setDraft] = useState<Draft>(() => startDraft("model_evidence"));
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

  const template = TEMPLATES[draft.template];
  const issues = draftIssues(draft);
  const shown = attempted ? issues : [];
  const invalid = (field: string) => shown.some((i) => i.field === field);
  const state = exportState(draft, preview, changes);
  const lastChange = [...changes].reverse().find((c) => c.template === draft.template);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggle = <T,>(list: readonly T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));
  const recipientSources = state === "ready" || state === "stale" ? preview?.draft.sources : undefined;

  function chooseTemplate(id: TemplateId) {
    setDraft(startDraft(id));
    setPreview(null);
    setAttempted(false);
    setNote("");
  }
  function generate() {
    setAttempted(true);
    if (issues.length) {
      setNote("");
      moveFocus("issues");
      return;
    }
    setPreview({ draft, generatedAt: Date.now(), changesSeen: changes.length });
    setNote("Preview generated in this tab. Nothing was sent or published.");
    moveFocus("preview");
  }
  function simulateChange() {
    const change = { seq: changes.length + 1, ...SOURCE_CHANGE[draft.template] };
    setChanges((c) => [...c, change]);
    setNote(`Source changed: ${change.message}`);
    moveFocus("note");
  }
  function download() {
    if (!preview || state !== "ready") return;
    const blob = new Blob([JSON.stringify(draftFile(draft, preview), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: `${draft.template}-report-preview.json` });
    a.click();
    URL.revokeObjectURL(url);
  }

  const shownPreview = preview && state !== "not_generated" && state !== "blocked" ? preview.draft : null;

  return (
    <section className="card col" aria-labelledby="rb-h" data-testid="report-builder" style={{ gap: 14 }}>
      <div className="ch">
        <h2 id="rb-h" className="b" style={{ fontSize: 16 }}>Build a report</h2>
        <span className="chip sim">Local preview in this tab</span>
      </div>
      <p className="sm mu">
        Start from who the report is for and what it may cite. Sources are pinned to the versions shown. Nothing is sent,
        scheduled or published; figures are demo fixture records.
      </p>

      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
        <legend className="sec" style={{ marginBottom: 6 }}>1 · Report type</legend>
        {Object.values(TEMPLATES).map((t) => (
          <label key={t.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input type="radio" name="rb-template" checked={draft.template === t.id} onChange={() => chooseTemplate(t.id)} style={{ marginTop: 3, flexShrink: 0 }} />
            <span><b>{t.label}</b><span className="xs mu" style={{ display: "block" }}>{t.sources.join(", ")} · starts a new draft</span></span>
          </label>
        ))}
      </fieldset>

      <div className="col" style={{ gap: 10 }}>
        <h3 className="sec">2 · Audience</h3>
        <label className="col sm" style={{ gap: 4 }}>
          <span className="b">Title</span>
          <input className="btn" style={{ textAlign: "left" }} value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} aria-invalid={invalid("title") || undefined} />
        </label>
        <label className="col sm" style={{ gap: 4 }}>
          <span className="b">Purpose (required)</span>
          <input className="btn" style={{ textAlign: "left" }} value={draft.purpose} maxLength={200} placeholder="For example: brief the credit committee on readiness" onChange={(e) => set({ purpose: e.target.value })} aria-invalid={invalid("purpose") || undefined} />
        </label>
        <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} aria-invalid={invalid("visibility") || undefined}>
          <legend className="sm b" style={{ marginBottom: 4 }}>Intended visibility</legend>
          {VISIBILITY.map((v) => (
            <label key={v.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="radio" name="rb-visibility" value={v.id} checked={draft.visibility === v.id} onChange={() => set({ visibility: v.id })} style={{ marginTop: 3, flexShrink: 0 }} />
              <span>{v.label}{!v.supported && <span className="chip" style={{ marginLeft: 6 }}>Not available</span>}<span className="xs mu" style={{ display: "block" }}>{v.id === "named" ? "Record who the local preview is intended for." : v.detail}</span></span>
            </label>
          ))}
        </fieldset>
        {draft.visibility === "named" && (
          <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 4 }} aria-invalid={invalid("recipients") || undefined}>
            <legend className="sm b" style={{ marginBottom: 4 }}>Named recipients</legend>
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
                    {recipientSources.map((id) => <li key={id}>{id} · {SOURCES[id].version}</li>)}
                  </ul>
                </>
              ) : "No preview for the current draft"}</dd>
              <dt>Authorized report version</dt><dd>Unavailable in this local builder</dd>
              <dt>Delivery</dt><dd>Unavailable · local preview or JSON download only</dd>
            </dl>
          </section>
        )}
      </div>

      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} data-testid="rb-sources">
        <legend className="sec" style={{ marginBottom: 6 }}>3 · Sources, pinned versions</legend>
        {template.sources.map((id: SourceId) => {
          const s = SOURCES[id];
          return (
            <label key={id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }} data-source={id} data-exists={s.exists}>
              <input type="checkbox" checked={draft.sources.includes(id)} onChange={(e) => set({ sources: toggle(draft.sources, id, e.target.checked) })} style={{ marginTop: 3, flexShrink: 0 }} />
              <span>
                <b className="mono">{s.id}</b> · {s.kind} · {s.label}{" "}
                {s.exists ? <span className="xs mu">({s.version})</span> : <span className="chip bad">Missing</span>}
                <span className="xs mu" style={{ display: "block" }}>{s.note}</span>
              </span>
            </label>
          );
        })}
        <dl className="kvs sm" style={{ marginTop: 6 }}>
          <dt>Reporting period</dt><dd>{template.period}</dd>
          <dt>Methodology</dt><dd>{template.methodology}</dd>
        </dl>
      </fieldset>

      {draft.template === "portfolio_scenario" && (
        <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} data-testid="rb-risk">
          <legend className="sec" style={{ marginBottom: 6 }}>4 · Risk figures for PF-01 @ Nov 30, 2026</legend>
          {RISK_FIGURES.map((f) => (
            <label key={f.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
              <input type="checkbox" checked={draft.risk.includes(f.id)} onChange={(e) => set({ risk: toggle(draft.risk, f.id, e.target.checked) })} style={{ marginTop: 3, flexShrink: 0 }} data-figure={f.id} />
              <span>{f.label}: <span className="mono">USD {usd(f.value)}</span><span className="xs mu" style={{ display: "block" }}>{f.scope} · {f.method} · demo fixture record</span></span>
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
          <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>{shown.map((i) => <li key={i.message}>{i.message}</li>)}</ul>
        </div>
      )}

      <div className="acts" role="group" aria-label="Report actions">
        <button type="button" className="btn p" onClick={generate}>{preview ? "Generate preview again" : "Generate preview"}</button>
        <button type="button" className="btn" onClick={simulateChange}>Simulate a source change</button>
        {state === "ready" && <button type="button" className="btn" onClick={download}>Download preview (JSON)</button>}
      </div>
      <p className="sm" data-testid="rb-export" data-state={state}>
        <b>File:</b> <span className={`chip ${TONE[state]}`}>{EXPORT_LABEL[state]}</span>
        {state !== "ready" && " · no download is offered."}
      </p>
      <p ref={noteRef} tabIndex={-1} role="status" className="sm" data-testid="rb-note">{note}</p>

      {shownPreview && (
        <article className="card col" style={{ background: "#0B0E1A", gap: 8 }} data-testid="rb-preview" data-stale={state === "stale"} aria-labelledby="rb-preview-h">
          {state === "stale" && lastChange && (
            <p className="call wa sm" data-testid="rb-stale">
              <span><b>Stale.</b> {lastChange.message} Figures below are kept readable and marked superseded. Generate the preview again before downloading.</span>
            </p>
          )}
          <h3 id="rb-preview-h" ref={previewRef} tabIndex={-1} className="b">{shownPreview.title}{state === "stale" ? " · superseded" : ""}</h3>
          <dl className="kvs sm">
            <dt>Purpose</dt><dd>{shownPreview.purpose}</dd>
            <dt>Who can open it</dt>
            <dd>{VISIBILITY.find((v) => v.id === shownPreview.visibility)!.label}{shownPreview.visibility === "named" ? `: ${shownPreview.recipients.join(", ")}` : ""} · not sent</dd>
            <dt>Period</dt><dd>{TEMPLATES[shownPreview.template].period}</dd>
            <dt>Methodology</dt><dd>{TEMPLATES[shownPreview.template].methodology}</dd>
            <dt>Sources</dt>
            <dd><ul style={{ margin: 0, paddingLeft: 18 }}>{shownPreview.sources.map((id) => <li key={id}><span className="mono">{id}</span> · {SOURCES[id].kind} · {SOURCES[id].version}</li>)}</ul></dd>
            <dt>Labels</dt><dd>Demo fixture data · simulated compute · not reviewed · no proof</dd>
          </dl>
          {riskGroups(shownPreview.risk).map((g) => (
            <div key={g.basis} className="col" style={{ gap: 4 }}>
              <p className="xs mu" style={{ margin: 0 }}>{g.basis} · historical, 250 days · each figure stands alone, no total</p>
              <div className="tw" role="region" aria-label={`Risk figures, ${g.basis}`} tabIndex={0}>
              <table className="tbl fit sm" data-basis={g.basis}>
                <thead><tr><th scope="col">Figure · scope</th><th scope="col" className="r">USD</th></tr></thead>
                <tbody>{g.figures.map((f) => <tr key={f.id}><th scope="row" style={{ whiteSpace: "normal" }}>{f.label}<span className="xs mu" style={{ display: "block" }}>{f.scope}</span></th><td className="r mono">{usd(f.value)}</td></tr>)}</tbody>
              </table>
              </div>
            </div>
          ))}
          <p className="xs mu">Redaction: no borrower-level or account-level personal data included.</p>
        </article>
      )}
    </section>
  );
}
