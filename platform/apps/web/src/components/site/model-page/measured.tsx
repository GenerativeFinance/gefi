import { asSentence, withoutReferences } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import {
  NOT_A_SERVICE_TIME, measureSourceHref, outcomeLabel, outcomeWord, type Fact, type Measure, type MeasureKind, type MeasureSet, type Part,
} from "@/lib/site/model-measure";
import { plainText } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { LongValues, Outcome, RecordedValue, SourceLink } from "./pieces";

const KINDS: Readonly<Record<MeasureKind, string>> = { accuracy: "Data accuracy", portfolio: "Portfolio possibilities", speed: "Speed" };

const factText = (fact: Fact): string => `${fact.label}: ${withoutReferences(plainText(fact))}`;
/** The formula of a case, in the words of the test plan. It stands with the details of the measurement, not beside the case. */
const isFormula = ({ label }: Fact): boolean => label === "How it was counted";
const besideCase = (facts: readonly Fact[]): string => facts.filter((fact) => !isFormula(fact)).map(factText).join(". ");
/** A recorded part of a measure, such as its baseline: the sentence, then the recorded facts. A line of a script proves its sentence and stays in its file. */
const partText = (part: Part): string => part.state === "absent" ? part.sentence
  : [part.text, ...part.facts.filter(({ label }) => label !== "In the script").map((fact) => asSentence(factText(fact)))].filter((text) => text !== null).join(" ");

function MeasureBlock({ measure }: { measure: Measure }) {
  const { test, data, rows } = measure, outcome = outcomeWord(test.outcome?.text);
  const about: [string, string][] = [
    ["Data", data.label], ["Compared with", partText(measure.baseline)], ["Counted", partText(measure.sample)], ["Range", partText(measure.range)], ["Date", partText(measure.tested)],
    ...(measure.kind === "speed" ? [["The clock covered", measure.covers.text], ["Computer", partText(measure.machine)], ["Runs", partText(measure.runs)]] as [string, string][] : []),
    ...(measure.kind === "portfolio" ? [["Costs", partText(measure.costs)], ["Period", partText(measure.period)]] as [string, string][] : []),
    ...rows.flatMap((row) => row.about.filter(isFormula).map((fact): [string, string] => [row.label, asSentence(factText(fact))])),
  ];
  const notes = [measure.kind === "speed" ? NOT_A_SERVICE_TIME : null, measure.kind === "portfolio" ? measure.notice : null, ...measure.notes].filter((note) => note !== null);
  return <div className={styles.view} data-measure={measure.id}>
    <h4>{measure.title}</h4>
    <p>{measure.meaning} {measure.better.because}</p>
    <p><Outcome tone={outcome ?? "absent"}>{outcomeLabel(outcome)}</Outcome> {test.name}</p>
    {test.note && <p className={styles.small}>{test.note}</p>}
    <LongValues texts={rows.flatMap(({ figures }) => figures.flatMap(({ value, range }) => [value, range?.low ?? null, range?.high ?? null]))}>
      <div className={styles.scroll} role="region" aria-label={`Figures: ${measure.title}`} tabIndex={0}>
        <table className={`${styles.table} ${styles.stack}`}>
          <caption>{measure.title}</caption>
          <thead><tr><th scope="col">Case</th><th scope="col">Figure</th><th scope="col">Value</th><th scope="col">Unit</th></tr></thead>
          {rows.map((row, place) => <tbody key={place}>{row.figures.map((figure, index) => <tr key={index}>
            {index === 0 && <th scope="rowgroup" rowSpan={row.figures.length}>
              {row.label}
              {besideCase(row.about) && <span className={styles.unit}>{besideCase(row.about)}</span>}
              {row.outcome && <span className={styles.unit}>Outcome of this case: {row.outcome.text}</span>}
              {row.note && <span className={styles.unit}>{row.note}</span>}
            </th>}
            <td>{figure.label}</td>
            <td className={styles.value}>
              {figure.value === null ? "missing" : <RecordedValue text={figure.value} />}
              {figure.missing && <span className={styles.unit}>{figure.missing}</span>}
              {figure.range && <span className={styles.unit}>Range: <RecordedValue text={figure.range.low} /> to <RecordedValue text={figure.range.high} /></span>}
            </td>
            <td>{figure.unit}</td>
          </tr>)}</tbody>)}
        </table>
      </div>
    </LongValues>
    {notes.map((note) => <p key={note}>{note}</p>)}
    <details className={styles.more}>
      <summary>How this was measured, and its limits</summary>
      <div className={styles.moreBody}>
        <dl className={styles.facts}>{about.map(([label, text]) => <div key={label} className={styles.pair}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
        {measure.limits.length > 0 && <><p>Limits in the words of the record:</p><ul className={styles.list}>{measure.limits.map(({ text }, index) => <li key={index}>{withoutReferences(text)}</li>)}</ul></>}
        {measure.notMeasured.length > 0 && <p>The record names these as not measured: {asSentence(measure.notMeasured.map(({ text }) => text).join(", "))}</p>}
      </div>
    </details>
  </div>;
}

function MeasureGroup({ set }: { set: MeasureSet }) {
  return <section aria-labelledby={`measured-${set.kind}`} className={styles.view} data-measured={set.state}>
    <h3 id={`measured-${set.kind}`}>{KINDS[set.kind]}</h3>
    {set.absence && <p><b>{set.absence.sentence}</b> {set.absence.reason}</p>}
    {set.absence?.recorded && <p className={styles.small}>In the record: “{withoutReferences(set.absence.recorded.text)}” <SourceLink href={measureSourceHref(set.absence.recorded)}>Read the file</SourceLink></p>}
    {set.measures.map((measure) => <MeasureBlock key={measure.id} measure={measure} />)}
  </section>;
}

/** "What was measured": accuracy, portfolio results and the time of one calculation, each with its test, or the reason why there is none. */
export function Measured({ measured }: { measured: ModelPageView["measured"] }) {
  const { accuracy, portfolio, speed, leftOut } = measured;
  return <>
    {[accuracy, portfolio, speed].map((set) => <MeasureGroup key={set.kind} set={set} />)}
    {leftOut.length > 0 && <div><h3>Left out on purpose</h3><ul className={styles.list}>{leftOut.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
  </>;
}
