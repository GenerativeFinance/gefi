"use client";

// G06 · Regulator and reviewer workflow: one renderer for the 14 board screens.
// Records are fictional demo fixtures; non-default states are design examples chosen with ?state=, not service answers.
// Nothing here records, sends, grants or files: write actions are aria-disabled with a visible reason.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import {
  EXPORT_UNAVAILABLE, G06_AUDITS, G06_FLOW, G06_ISSUES, G06_SCREENS, G06_TODAY, auditPack, exportDecision, fieldDefaults, figuresCsv, filterRows, formButtons, formCheckedMessage,
  formatChartValue, g06Href, heldReason, invalidFields, resolveView, reviewFigures, rowCells, rowMeta, searchCount,
  type Card, type Chart, type FieldValues, type ScreenKey, type Tone,
} from "@/lib/m8/g06-regulator";

const CHIP: Record<Tone, string> = { ok: "chip ok", warn: "chip wa", bad: "chip bad", info: "chip inf", wait: "chip", off: "chip" };
const TONE_WORD: Record<Tone, string> = { ok: "OK", warn: "Attention", bad: "Problem", info: "Information", wait: "Waiting", off: "Held" };
const ST: Record<Tone, string> = { ok: "st", warn: "st warn", bad: "st err", info: "st", wait: "st", off: "st" };

function download(name: string, type: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function G06Screen({ screenKey, initialState, embedded = false }: { screenKey: ScreenKey; initialState: string; embedded?: boolean }) {
  const screen = G06_SCREENS[screenKey];
  const [stKey, setStKey] = useState(initialState);
  const state = screen.states.find((s) => s.key === stKey) ?? screen.states[0];
  const view = resolveView(screen, state);
  const [q, setQ] = useState("");
  const [values, setValues] = useState<FieldValues>(() => fieldDefaults(screen.fields ?? []));
  const [formStatus, setFormStatus] = useState<"idle" | "invalid" | "checked">("idle");
  const [chartView, setChartView] = useState<"chart" | "table">("chart");
  const stateHeading = useRef<HTMLHeadingElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const tableCaption = useRef<HTMLTableCaptionElement>(null);
  const heldReasonRef = useRef<HTMLParagraphElement>(null);
  const gateReason = useRef<HTMLParagraphElement>(null);
  const exportReason = useRef<HTMLSpanElement>(null);
  const recordReason = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<"state" | "caption" | null>(null);
  const uid = useId().replace(/:/g, "");

  useEffect(() => {
    if (focusNext.current === "state") stateHeading.current?.focus();
    if (focusNext.current === "caption") tableCaption.current?.focus();
    focusNext.current = null;
  });

  const showState = (key: string) => {
    // Already shown: nothing renders, so a focus request would wait and take the focus away at the next keystroke.
    if (key === state.key) return stateHeading.current?.focus();
    setStKey(key);
    focusNext.current = "state";
    const url = new URL(window.location.href);
    if (key === screen.states[0].key) url.searchParams.delete("state"); else url.searchParams.set("state", key);
    window.history.replaceState(window.history.state, "", url.toString());
  };

  const rows = screen.search ? filterRows(view.rows, q) : view.rows;
  const unit = screen.unit ?? "items";
  const held = heldReason(screenKey, state.key);
  const flowIndex = G06_FLOW.findIndex(([, k]) => k === screenKey);
  const H = embedded ? "h3" : "h2";
  const CardHeading = embedded ? "h4" : "h3";

  const figures = (key: string) => reviewFigures(G06_AUDITS, G06_ISSUES, key === "nodata" || key === "exportnodata" ? { start: "2026-06-01", end: "2026-08-31" } : { start: "2026-09-01", end: "2026-12-10" }, G06_TODAY);
  // The unavailable state shows no figures, so nothing may be exported from it (the fixture figures would be invented).
  const figuresShown = state.key !== "unavailable";
  const exportFigures = () => {
    const external = Boolean(view.identity.includes("external reviewer"));
    const decision = exportDecision(external ? "external" : "internal", figuresShown ? figures(state.key) : null);
    if (decision === "unavailable") { exportReason.current?.focus(); return; }
    if (decision === "export") {
      download("review-figures-2026-09-01-to-2026-12-10-draft.csv", "text/csv;charset=utf-8", figuresCsv("1 Sep – 10 Dec 2026", screen.kv ?? [], screen.cols ?? [], screen.rows ?? [], screen.defs ?? []));
    }
    showState(decision);
  };
  const exportPack = () => {
    download("audit-pack-AUD-0061-draft.json", "application/json", JSON.stringify(auditPack(G06_SCREENS.modelaudit), null, 2) + "\n");
    showState("local");
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const bad = invalidFields(screen.fields ?? [], values);
    if (bad.length) { setFormStatus("invalid"); setTimeout(() => errorSummary.current?.focus(), 0); return; }
    setFormStatus("checked");
    if (screen.savedState === "review") showState("review");
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Escape") setQ(""); };
  const clearFilter = () => { setQ(""); searchBox.current?.focus(); };

  const cardAction = (c: Card) => c.to === screenKey && c.st
    ? <button type="button" className="btn s" onClick={() => showState(c.st as string)}>{c.act}</button>
    : <Link className="btn s" href={g06Href(c.to as string, c.st)}>{c.act}</Link>;

  const buttons = formButtons(screen);
  const badFields = formStatus === "invalid" ? invalidFields(screen.fields ?? [], values) : [];

  return (
    <div className="col" data-g06-screen={screen.id}>
      {embedded ? null : (
        <div className="ph"><div><h1 tabIndex={-1}>{screen.h1}</h1><p>{screen.lede}</p></div></div>
      )}
      {embedded ? <p>{screen.lede}</p> : null}

      <p className="call inf" aria-label="Context">
        <span className="col" style={{ gap: 4, minWidth: 0 }}>
          <span className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <span className="chip sim">Demo fixture · fictional records</span>
            <span className="chip">{view.chip}</span>
          </span>
          <span className="xs mu">{view.identity}</span>
          <span className="sm" style={{ overflowWrap: "anywhere" }}>{view.ctx}</span>
        </span>
      </p>

      {flowIndex >= 0 ? (
        <nav aria-label="Reviewer journey" className="row xs" style={{ flexWrap: "wrap", gap: 8 }}>
          <span className="mu">Step {flowIndex + 1} of {G06_FLOW.length}: {G06_FLOW[flowIndex][0]}</span>
          {flowIndex > 0 ? <Link href={g06Href(G06_FLOW[flowIndex - 1][1])}>Previous: {G06_FLOW[flowIndex - 1][0]}</Link> : null}
          {flowIndex < G06_FLOW.length - 1 ? <Link href={g06Href(G06_FLOW[flowIndex + 1][1])}>Next: {G06_FLOW[flowIndex + 1][0]}</Link> : null}
        </nav>
      ) : null}

      <section aria-labelledby={`${uid}-st`} className={ST[state.tone]} aria-live="off">
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <span className={CHIP[state.tone]}>{TONE_WORD[state.tone]} · {state.label}</span>
          {view.isDefault ? null : <span className="chip sim">Demo state · design example, no service answered</span>}
        </div>
        <H id={`${uid}-st`} ref={stateHeading} tabIndex={-1} style={{ fontSize: 15 }}>{state.title}</H>
        <p>{state.text}</p>
        <p className="sm"><b>What you can do:</b> {state.task}</p>
        {state.cta ? (held ? (
          <div className="col" style={{ gap: 6 }}>
            <button type="button" className="btn p" aria-disabled="true" aria-describedby={`${uid}-held`} onClick={() => heldReasonRef.current?.focus()}>{state.cta}</button>
            <p id={`${uid}-held`} ref={heldReasonRef} tabIndex={-1} className="xs">{held}</p>
            {state.next ? <button type="button" className="btn s" onClick={() => showState(state.next as string)}>Demo: show the design&apos;s next state ({screen.states.find((s) => s.key === state.next)?.label})</button> : null}
          </div>
        ) : state.to ? (
          <Link className="btn p" href={g06Href(state.to, state.toSt)}>{state.cta}</Link>
        ) : state.next ? (
          <button type="button" className="btn p" onClick={() => showState(state.next as string)}>{state.cta}</button>
        ) : null) : null}
      </section>

      <details className="card">
        <summary>Demo states from the design ({screen.states.length}) · examples only, no service</summary>
        <div className="row" role="group" aria-label={`Demo states for ${screen.h1}`} style={{ flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {screen.states.map((s) => (
            <button key={s.key} type="button" className="btn s" aria-pressed={s.key === state.key} onClick={() => showState(s.key)}>{s.label}</button>
          ))}
        </div>
      </details>

      {view.kv ? (
        <ul className="g4" aria-label="Summary" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {view.kv.map(([k, v]) => (
            <li key={k} className="kpi"><div className="kl">{k}</div><div className="kv" style={{ fontSize: 16, overflowWrap: "anywhere" }}>{v}</div></li>
          ))}
        </ul>
      ) : null}

      {view.chart ? <ChartBlock chart={view.chart} view={chartView} setView={(v) => { setChartView(v); if (v === "table") focusNext.current = "caption"; }} caption={tableCaption} H={H} /> : null}

      {view.cards ? (
        <section aria-label={screen.cardsTitle || "Records"} className="col">
          {screen.cardsTitle ? <H className="b" style={{ fontSize: 15 }}>{screen.cardsTitle}</H> : null}
          <div className="g3">
            {view.cards.map((c) => (
              <article key={c.title} className="card col" style={{ borderLeft: c.tone && c.tone !== "off" ? undefined : "3px dashed var(--ln2)", minWidth: 0 }}>
                <div className="ch"><CardHeading style={{ fontSize: 14, overflowWrap: "anywhere" }}>{c.title}</CardHeading></div>
                {c.tag ? <span className={CHIP[c.tone ?? "off"]}>{c.tag}</span> : null}
                {c.rows?.length ? <dl className="kvs sm">{c.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
                {c.act && c.to ? cardAction(c) : null}
                {c.off ? <p className="xs mu">{c.off}</p> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {screen.search && view.rows.length > 0 ? (
        <div className="col" style={{ gap: 4 }}>
          <label htmlFor={`${uid}-q`} className="sm b">{screen.search}</label>
          <input id={`${uid}-q`} ref={searchBox} type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} style={{ minHeight: 44, maxWidth: 420, width: "100%" }} />
          <p role="status" aria-live="polite" className="xs mu">{searchCount(rows.length, view.rows.length, unit, q)}</p>
        </div>
      ) : null}

      {screen.cols && rows.length > 0 ? (
        <div className="tw" role="region" tabIndex={0} aria-label={`${screen.tableLabel ?? "Records"}, scroll horizontally`}>
          <table className="tbl" style={{ minWidth: screen.minW ?? "640px" }}>
            <caption className="xs mu" style={{ textAlign: "left" }}>{screen.tableLabel ?? "Records"} · demo fixture</caption>
            <thead><tr>{screen.cols.map((c) => <th key={c} scope="col">{c}</th>)}{rows.some((r) => rowMeta(r).act) ? <th scope="col">Action</th> : null}</tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const cells = rowCells(r), m = rowMeta(r);
                return (
                  <tr key={cells[0] + i}>
                    <th scope="row" className="b">{cells[0]}</th>
                    {cells.slice(1).map((c, j) => <td key={j} className="sm">{c}</td>)}
                    {rows.some((x) => rowMeta(x).act) ? (
                      <td>{m.act && m.to ? (m.to === screenKey && m.st
                        ? <button type="button" className="btn s" onClick={() => showState(m.st as string)}>{m.act} {cells[0]}</button>
                        : <Link className="btn s" href={g06Href(m.to, m.st)}>{m.act} {cells[0]}</Link>) : null}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {screen.search && view.rows.length > 0 && rows.length === 0 ? (
        <div className="st"><p>No {unit} match “{q.trim()}”.</p><button type="button" className="btn s" onClick={clearFilter}>Clear filter</button></div>
      ) : null}

      {(screen.tables ?? []).map((t) => (
        <div key={t.title} className="tw" role="region" tabIndex={0} aria-label={`${t.title}, scroll horizontally`}>
          <table className="tbl" style={{ minWidth: t.minW ?? "640px" }}>
            <caption className="xs mu" style={{ textAlign: "left" }}>{t.title}</caption>
            <thead><tr>{t.cols.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{t.rows.map((r) => <tr key={r[0]}><th scope="row">{r[0]}</th>{r.slice(1).map((c, j) => <td key={j} className="sm">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ))}

      {screen.gate ? (
        <section className="card col" aria-labelledby={`${uid}-gate`}>
          <span className="chip bad">Held · needs an owner decision</span>
          <H id={`${uid}-gate`} style={{ fontSize: 15 }}>{screen.gate.title}</H>
          <p className="sm">{screen.gate.text}</p>
          <dl className="kvs sm"><dt>Decision owner</dt><dd>{screen.gate.owner}</dd><dt>Needed first</dt><dd>{screen.gate.needs}</dd><dt>Until then</dt><dd>{screen.gate.until}</dd></dl>
          <ol className="sm">{screen.gate.options.map((o) => <li key={o}>{o}</li>)}</ol>
          <button type="button" className="btn p" aria-disabled="true" aria-describedby={`${uid}-gate-why`} onClick={() => gateReason.current?.focus()}>{screen.gate.cta}</button>
          <p id={`${uid}-gate-why`} ref={gateReason} tabIndex={-1} className="xs">Unavailable: no agreement with any authority, no grant service and no delivery receipt exist. Nothing is granted, sent or filed.</p>
          <button type="button" className="btn s" onClick={exportPack}>Download a local audit pack (draft, not filed)</button>
        </section>
      ) : null}

      {screen.fields ? (
        <form className="card col" onSubmit={onSubmit} noValidate aria-labelledby={`${uid}-form`}>
          <H id={`${uid}-form`} style={{ fontSize: 15 }}>{screenKey === "triage" ? "Triage ISS-0034" : screen.submit ?? "Draft"}</H>
          <p className="xs mu">{screen.formHint} Drafts stay in this page only and are cleared when you leave it.</p>
          {badFields.length ? (
            <div ref={errorSummary} tabIndex={-1} role="alert" className="call bad">
              <span>Fix {badFields.length === 1 ? "this field" : `these ${badFields.length} fields`}. Nothing was saved: {badFields.map((id) => screen.fields?.find((f) => f[0] === id)?.[1]).join(", ")}.</span>
            </div>
          ) : null}
          <div className="g3">
            {screen.fields.map(([id, label, hint, , , opts]) => {
              const bad = badFields.includes(id);
              const common = { id: `${uid}-${id}`, "aria-describedby": `${uid}-${id}-hint`, "aria-invalid": bad, value: values[id] ?? "", onChange: (e: { target: { value: string } }) => { setValues((v) => ({ ...v, [id]: e.target.value })); setFormStatus("idle"); }, style: { minHeight: 44, width: "100%" } };
              return (
                <div key={id} className="col" style={{ gap: 4, minWidth: 0 }}>
                  <label htmlFor={`${uid}-${id}`} className="sm b">{label}</label>
                  {opts ? <select {...common}>{opts.map((o) => <option key={o}>{o}</option>)}</select> : <input type="text" {...common} />}
                  <span id={`${uid}-${id}-hint`} className={bad ? "xs bad-t" : "xs mu"}>{bad ? "Problem: " : ""}{hint}</span>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <button type="submit" className="btn p">{buttons.check}</button>
            {buttons.held ? <button type="button" className="btn" aria-disabled="true" aria-describedby={`${uid}-record-why`} onClick={() => recordReason.current?.focus()}>{buttons.held.label}</button> : null}
          </div>
          {buttons.held ? <p id={`${uid}-record-why`} ref={recordReason} tabIndex={-1} className="xs">{buttons.held.reason}</p> : null}
          <p role="status" aria-live="polite" className="xs">{formStatus === "checked" ? formCheckedMessage(screen) : ""}</p>
        </form>
      ) : null}

      {screen.actions?.length ? (
        <nav aria-label={`Next steps from ${screen.h1}`} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {screen.actions.map(([label, to, , st]) => (
            to === "analytics" && st === "export"
              ? (figuresShown
                ? <button key={label} type="button" className="btn" onClick={exportFigures}>{label}</button>
                : <span key={label} className="col" style={{ gap: 4 }}>
                    <button type="button" className="btn" aria-disabled="true" aria-describedby={`${uid}-export-why`} onClick={exportFigures}>{label}</button>
                    <span id={`${uid}-export-why`} ref={exportReason} tabIndex={-1} className="xs">{EXPORT_UNAVAILABLE}</span>
                  </span>)
              : to === screenKey && st ? <button key={label} type="button" className="btn" onClick={() => showState(st)}>{label}</button>
              : <Link key={label} className="btn" href={g06Href(to, st)}>{label}</Link>
          ))}
        </nav>
      ) : null}

      {screen.defs?.length ? (
        <details className="card">
          <summary>Definitions ({screen.defs.length})</summary>
          <dl className="kvs sm">{screen.defs.map(([k, v, u]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v} <span className="xs mu">· {u}</span></dd></div>)}</dl>
        </details>
      ) : null}
    </div>
  );
}

function ChartBlock({ chart, view, setView, caption, H }: { chart: Chart; view: "chart" | "table"; setView: (v: "chart" | "table") => void; caption: RefObject<HTMLTableCaptionElement | null>; H: "h2" | "h3" }) {
  const all = chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const maxUp = Math.max(0, ...all), maxDown = Math.max(0, ...all.map((v) => -v)), total = maxUp + maxDown || 1;
  const downShare = maxDown ? (maxUp ? (maxDown / total) * 100 : 100) : 0;
  const colors = ["#818CF8", "#22D3EE", "#C084FC"];
  const unit = chart.unit ? ` (${chart.unit})` : "";
  const alt = `${chart.title}. ${chart.series.map((s) => `${s.name}: ${s.values.map((v, i) => `${chart.labels[i]} ${formatChartValue(chart, v)}`).join(", ")}`).join(". ")}. Use the exact values table for every figure.`;
  return (
    <section className="card col" aria-label={chart.title}>
      <H style={{ fontSize: 15 }}>{chart.title}</H>
      <div className="row" role="group" aria-label="Chart view" style={{ gap: 6 }}>
        <button type="button" className="btn s" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
        <button type="button" className="btn s" aria-pressed={view === "table"} onClick={() => setView("table")}>Exact values table</button>
      </div>
      {view === "chart" ? (
        <div role="img" aria-label={alt} style={{ display: "flex", gap: 4, height: 180, alignItems: "stretch", minWidth: 0 }}>
          {chart.labels.map((l, i) => (
            <div key={l} style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }} title={l}>
              <div style={{ height: `${100 - downShare}%`, display: "flex", alignItems: "flex-end", gap: 1 }}>
                {chart.series.map((s, k) => { const v = s.values[i]; return <div key={k} style={{ flex: 1, background: colors[k % 3], height: v !== null && v > 0 ? `${Math.max(1, (v / (maxUp || 1)) * 100)}%` : 0, outline: chart.mark === i && k === 0 ? "2px solid currentColor" : undefined }} />; })}
              </div>
              <div style={{ height: `${downShare}%`, display: "flex", alignItems: "flex-start", gap: 1, borderTop: "1px solid var(--ln2)" }}>
                {chart.series.map((s, k) => { const v = s.values[i]; return <div key={k} style={{ flex: 1, height: v !== null && v < 0 ? `${Math.max(2, (-v / (maxDown || 1)) * 100)}%` : 0, background: `repeating-linear-gradient(45deg, ${colors[k % 3]} 0 3px, transparent 3px 6px)` }} />; })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="tw" role="region" tabIndex={0} aria-label={`${chart.title}, exact values, scrollable`}>
          <table className="tbl fit">
            <caption ref={caption} tabIndex={-1} className="xs mu" style={{ textAlign: "left" }}>{chart.title} · exact values · demo fixture</caption>
            <thead><tr><th scope="col">{chart.period ?? "Period"}</th>{chart.series.map((s) => <th key={s.name} scope="col">{s.name}{unit}</th>)}</tr></thead>
            <tbody>{chart.labels.map((l, i) => <tr key={l}><th scope="row">{l}</th>{chart.series.map((s) => <td key={s.name} className="mono">{formatChartValue(chart, s.values[i])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="xs mu">{chart.series.map((s, k) => `${["1st", "2nd", "3rd"][k]} bar: ${s.name}`).join(" · ")} · solid ≥ 0 · hatched &lt; 0 · one shared scale. {chart.labels[0]} to {chart.labels[chart.labels.length - 1]}.</p>
      {chart.note ? <p className="sm">{chart.note}</p> : null}
    </section>
  );
}
