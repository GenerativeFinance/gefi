"use client";
import { useId, useRef, useState } from "react";
import { periodsOf } from "@/lib/site/model-chart";
import { REQUEST_LENGTH, askForChart, proposeView, type ChartAnswer, type ChartProposal } from "@/lib/site/model-chart-request";
import styles from "./ask.module.css";
import { wordsWith, type ChartEntry } from "./chart-figure";
import page from "./model-page.module.css";
import { Outcome } from "./pieces";

/**
 * "Ask for a chart": fixed word rules match a typed request to a recorded view. The page shows the proposal in the words
 * of the chart controls and draws only after "Draw this chart". A refusal leaves the chart as it is. What is typed stays
 * in this part: it is not sent, not stored and not put into the address.
 */
export function ChartRequest({ entries, examples, onDraw }: {
  entries: readonly ChartEntry[]; examples: readonly string[]; onDraw: (proposal: ChartProposal) => void;
}) {
  const field = useId(), help = useId(), panel = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<ChartAnswer | null>(null);
  const ask = (request: string) => setAnswer(askForChart(request, entries.map(({ view }) => view)));
  return <section className={styles.request} aria-labelledby={`${panel}-title`} data-ask-chart data-open={open || undefined}>
    <h3 id={`${panel}-title`}>
      <span className={styles.wide}>Ask for a chart</span>
      <button type="button" className={styles.opener} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>Ask for a chart in your own words</button>
    </h3>
    <div id={panel} className={styles.panel}>
      <p id={help} className={page.small}>This is a word matcher, not an AI. It finds rows that are already on this page and shows you its proposal before it draws. What you type is not sent or stored.</p>
      <label htmlFor={field}>What do you want to see?</label>
      <div className={styles.ask}>
        {/* No form and no name: a page without its scripts could otherwise send the text. */}
        <input ref={input} id={field} type="text" value={text} maxLength={REQUEST_LENGTH} autoComplete="off" spellCheck={false} aria-describedby={help}
          onChange={({ target }) => { setText(target.value); setAnswer(null); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) ask(text); }} />
        <button type="button" onClick={() => ask(text)}>Ask</button>
      </div>
      <p id={`${panel}-examples`} className={page.small}>These requests work here:</p>
      <ul className={styles.examples} aria-labelledby={`${panel}-examples`}>{examples.map((example) => <li key={example}>
        <button type="button" onClick={() => { setText(example); ask(example); input.current!.focus(); }}>{example}</button>
      </li>)}</ul>
      <div role="status" className={styles.answer} data-answer-state={answer === null ? "none" : answer.ok ? "proposed" : "refused"}>
        {answer?.ok && <Proposal answer={answer} entry={entries.find(({ view }) => view === answer.view)!} />}
        {answer && !answer.ok && <>
          <p><b>Nothing was drawn.</b> {answer.reason}</p>
          {answer.offers.length === 0 && <p>{answer.holds}</p>}
        </>}
      </div>
      {answer?.ok && <button type="button" className={styles.draw} onClick={() => { onDraw(answer); setAnswer(null); }}>{answer.show === "table" ? "Show this table" : "Draw this chart"}</button>}
      {answer && !answer.ok && answer.offers.length > 0 && <ul className={styles.examples} aria-label="Views that match">{answer.offers.map((view) => <li key={view.id}>
        <button type="button" onClick={() => setAnswer(proposeView(view))}>{view.title}</button>
      </li>)}</ul>}
    </div>
  </section>;
}

/** The proposal in the words of the chart controls, with the outcome of the test behind it. */
function Proposal({ answer: { view, choice, show }, entry }: { answer: ChartProposal; entry: ChartEntry }) {
  const words = wordsWith(entry.words), periods = periodsOf(view), drawn = view.form !== "table";
  const facts: readonly (readonly [string, string])[] = [
    ["View", view.title],
    ["Shown as", show === "table" ? "Table" : view.form === "line" ? "Chart, lines" : "Chart, bars"],
    ...(view.series.length > 0 ? [["Shown here", view.series.filter(({ id }) => choice.series.includes(id)).map(({ label }) => label).join("; ")] as const] : []),
    ["Rows", words(periods.find(({ id }) => id === choice.period)!.label)],
    ...(drawn && show === "chart" ? [["Value axis", choice.scale === "fit" ? "Fitted axis" : "From zero"] as const] : []),
    ["Unit", view.unit ?? "Each column names its unit"],
  ];
  return <>
    <p><b>Proposal. Nothing is drawn yet.</b></p>
    <dl className={styles.proposal}>
      {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      <div><dt>Its test</dt><dd><Outcome tone={view.test.outcome ?? "absent"}>{entry.outcome}</Outcome></dd></div>
      <div><dt>Data</dt><dd>{view.data.label}</dd></div>
    </dl>
  </>;
}
