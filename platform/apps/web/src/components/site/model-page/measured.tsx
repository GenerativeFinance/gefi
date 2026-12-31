import { asSentence, withoutReferences, viewAnchor } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import {
  NOT_A_SERVICE_TIME, measureSourceHref, outcomeLabel, outcomeWord,
  type Fact, type Figure, type Measure, type MeasureKind, type MeasureRow, type MeasureSet, type MeasureSource, type Part,
} from "@/lib/site/model-measure";
import { plainText } from "@/lib/site/model-record";
import measureStyles from "./measure.module.css";
import styles from "./model-page.module.css";
import { LongValues, Outcome, PageLink, RecordedValue, SourceLink } from "./pieces";

export const MEASURE_TITLES: Readonly<Record<MeasureKind, string>> = { accuracy: "Data accuracy", portfolio: "Portfolio possibilities", speed: "Speed" };
/** The id of the heading of one group. "At a glance" links to it. */
export const measuredAnchor = (kind: MeasureKind): string => `measured-${kind}`;
/** The cases of a measure that stand in the open text when it has more. One more case than this needs no switch of its own. */
const FIRST_CASES = 3;

/* ---------- recorded words ---------- */

const factText = (fact: Fact): string => `${fact.label}: ${withoutReferences(plainText(fact))}`;
/** The formula of a case, in the words of the test plan. It stands with the details of the measurement, not beside the case. */
const isFormula = ({ label }: Fact): boolean => label === "How it was counted";
const besideCase = (facts: readonly Fact[]): string => facts.filter((fact) => !isFormula(fact)).map(factText).join(". ");
/** The recorded facts of a part. A line of a script proves its sentence and stays in its file. */
const factsOf = (part: Part): string => part.state === "absent" ? "" : part.facts.filter(({ label }) => label !== "In the script").map((fact) => asSentence(factText(fact))).join(" ");
/** A part in one sentence: the written one, or the recorded facts where there is none. */
const inShort = (part: Part): string => part.state === "absent" ? part.sentence : part.text ?? factsOf(part);

const several = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;
/** The cases that did not pass their own rule, by name. Null when there is none. */
function notPassed(rows: readonly MeasureRow[]): string | null {
  const named = (["failed", "inconclusive"] as const).flatMap((word) => {
    const labels = rows.filter((row) => outcomeWord(row.outcome?.text) === word).map(({ label }) => label);
    return labels.length === 0 ? [] : [`${word === "failed" ? "Failed" : "Inconclusive"}: ${labels.join(", ")}.`];
  });
  return named.length === 0 ? null : named.join(" ");
}
/** The sentence for cases that passed their own rule in a test that did not pass, or the other way round. Null when nothing disagrees. */
function casesAgainstTest({ rows, test }: Measure): string | null {
  const whole = outcomeWord(test.outcome?.text), passed = rows.filter((row) => outcomeWord(row.outcome?.text) === "passed").map(({ label }) => label);
  if (whole === "passed") { const bad = notPassed(rows); return bad && `${bad} The test as a whole passed.`; }
  if (passed.length === 0 || (whole !== "failed" && whole !== "inconclusive")) return null;
  return `Passed by ${passed.length === 1 ? "its" : "their"} own rule: ${passed.join(", ")}. The test as a whole ${whole === "failed" ? "failed" : "is inconclusive"}.`;
}

/* ---------- drawings ---------- */

/** A recorded number for a drawing only. The page prints the recorded digits beside it. */
function drawn(text: string): number {
  const [top, bottom = "1"] = text.split("/");
  return Number(top) / Number(bottom);
}
type Drawn = Readonly<{ figure: Figure; from: number; to: number; at: number }>;
/**
 * What may be drawn: bars for the model and what it is compared with, and the recorded range of their difference. Only in
 * a case where both have a value in one unit. All bars of a unit share one scale that holds zero, and so do all ranges.
 */
function drawingsOf(rows: readonly MeasureRow[]): ReadonlyMap<Figure, Drawn & Readonly<{ zero: number }>> {
  const bars: Drawn[] = [], ranges: Drawn[] = [];
  for (const { figures } of rows) for (const figure of figures) {
    const has = (roles: readonly string[]) => figures.some(({ role, unit, value }) => roles.includes(role) && unit === figure.unit && value !== null);
    if (figure.value === null || !has(["model", "other"]) || !has(["baseline"])) continue;
    const at = drawn(figure.value);
    if (["model", "baseline", "other"].includes(figure.role)) bars.push({ figure, from: Math.min(0, at), to: Math.max(0, at), at });
    else if (figure.role === "difference" && figure.range) ranges.push({ figure, from: drawn(figure.range.low), to: drawn(figure.range.high), at });
  }
  return new Map([bars, ranges].flatMap((list) => list.flatMap((item): [Figure, Drawn & { zero: number }][] => {
    const same = list.filter(({ figure }) => figure.unit === item.figure.unit);
    const low = Math.min(0, ...same.map(({ from }) => from)), high = Math.max(0, ...same.map(({ to }) => to));
    if (high === low) return [];
    const place = (value: number) => (value - low) / (high - low) * 100;
    return [[item.figure, { figure: item.figure, from: place(item.from), to: place(item.to), at: place(item.at), zero: place(0) }]];
  })));
}

function Drawing({ drawing }: { drawing: Drawn & Readonly<{ zero: number }> }) {
  const { figure, from, to, at, zero } = drawing, percent = (value: number) => `${value}%`;
  return <svg className={measureStyles.drawing} aria-hidden="true" focusable="false" data-drawing={figure.role === "difference" ? "range" : "bar"}>
    {figure.role === "difference" ? <>
      <line x1={percent(from)} x2={percent(to)} y1="6" y2="6" /><circle cx={percent(at)} cy="6" r="4" />
    </> : <rect className={figure.role === "model" ? measureStyles.own : undefined} x={percent(from)} width={percent(to - from)} y="2" height="8" />}
    <line className={measureStyles.zero} x1={percent(zero)} x2={percent(zero)} y1="0" y2="12" />
  </svg>;
}

/* ---------- the figures of one measure ---------- */

function Figures({ measure, rows, hidden = false }: { measure: Measure; rows: readonly MeasureRow[]; hidden?: boolean }) {
  const drawings = drawingsOf(measure.rows);
  const single = measure.rows.every(({ figures }) => figures.length === 1);
  const about = (row: MeasureRow) => <>
    {besideCase(row.about) && <span className={measureStyles.under}>{besideCase(row.about)}</span>}
    {row.note && <span className={measureStyles.under}>{row.note}</span>}
    {row.outcome && <span className={measureStyles.chips}><Outcome tone={outcomeWord(row.outcome.text) ?? "absent"}>Case: {row.outcome.text.replaceAll("_", " ")}</Outcome></span>}
  </>;
  const value = (figure: Figure) => <td>
    <span className={measureStyles.value}>{figure.value === null ? "missing" : <RecordedValue text={figure.value} />}</span>
    {figure.unit !== measure.units[0].label && <span className={measureStyles.under}>{figure.unit}</span>}
    {figure.missing && <span className={measureStyles.under}>{figure.missing}</span>}
  </td>;
  const range = (figure: Figure) => <>
    {drawings.has(figure) && <Drawing drawing={drawings.get(figure)!} />}
    {figure.range && <span className={measureStyles.under}>Recorded range: <RecordedValue text={figure.range.low} /> to <RecordedValue text={figure.range.high} /></span>}
  </>;
  return <table className={measureStyles.figures}>
    <caption><span className={measureStyles.hidden}>{measure.title}{hidden && ", more cases"}. </span>Unit: {measure.units[0].label}{measure.units.length > 1 && ", unless another unit stands under the value"}</caption>
    <thead><tr><th scope="col">{single ? "Case" : "Figure"}</th><th scope="col">Recorded value</th></tr></thead>
    {single ? <tbody>{rows.map((row) => <tr key={row.label}>
      <th scope="row"><b>{row.label}</b><span className={measureStyles.under}>{row.figures[0].label}</span>{about(row)}{range(row.figures[0])}</th>{value(row.figures[0])}
    </tr>)}</tbody>
      : rows.map((row) => <tbody key={row.label}>
        <tr><th scope="rowgroup" colSpan={2} className={measureStyles.case}>{row.label}{about(row)}</th></tr>
        {row.figures.map((figure) => <tr key={figure.label}><th scope="row">{figure.label}{range(figure)}</th>{value(figure)}</tr>)}
      </tbody>)}
  </table>;
}

function MeasureBody({ measure, sources }: { measure: Measure; sources: readonly MeasureSource[] }) {
  const { data, rows, better } = measure;
  const first = rows.length > FIRST_CASES + 1 ? rows.slice(0, FIRST_CASES) : rows, rest = rows.slice(first.length);
  const roles = [...drawingsOf(rows).keys()].map(({ role }) => role), filled = roles.includes("model");
  const scales = new Set([...drawingsOf(rows).keys()].filter(({ role }) => role !== "difference").map(({ unit }) => unit)).size;
  const kinds = new Set(roles.map((role) => role === "difference" ? "range" : "bar"));
  const files = [...new Set(rows.flatMap(({ figures }) => figures.map(({ source }) => source)))].map((source) => sources[source]);
  const open: [string, string][] = [
    ["Compared with", inShort(measure.baseline)], ["Counted", inShort(measure.sample)],
    ...(measure.kind === "speed" ? [["The clock covered", measure.covers.text], ["Computer", inShort(measure.machine)]] as [string, string][] : []),
    ["Range", inShort(measure.range)],
  ];
  const parts: [string, Part][] = [
    ["Compared with", measure.baseline], ["Counted", measure.sample], ["Range", measure.range], ["Date", measure.tested],
    ...(measure.kind === "speed" ? [["Computer", measure.machine], ["Runs", measure.runs]] as [string, Part][] : []),
    ...(measure.kind === "portfolio" ? [["Costs", measure.costs], ["Period", measure.period]] as [string, Part][] : []),
  ];
  // Only what the open text does not say already.
  const more: [string, string][] = [
    ...(data.stated ? [["Data", `“${withoutReferences(data.stated.text)}”`]] as [string, string][] : []),
    ...parts.flatMap(([label, part]): [string, string][] => {
      const said = open.some(([, text]) => text === inShort(part)), text = said ? part.state === "recorded" && part.text ? factsOf(part) : "" : [part.state === "absent" ? part.sentence : part.text, factsOf(part)].filter(Boolean).join(" ");
      return text ? [[label, text]] : [];
    }),
    ...rows.flatMap((row) => row.about.filter(isFormula).map((fact): [string, string] => [row.label, asSentence(factText(fact))])),
  ];
  const disagree = casesAgainstTest(measure), hiddenBad = notPassed(rest);
  return <div className={measureStyles.body}>
    <p>{measure.meaning} {better.side === "lower" ? <b>Lower is better. </b> : better.side === "higher" ? <b>Higher is better. </b> : null}{better.because}</p>
    {measure.kind === "portfolio" && measure.notice && <p className={styles.strong}>{measure.notice}</p>}
    {measure.kind === "speed" && <p className={styles.strong}>{NOT_A_SERVICE_TIME}</p>}
    <LongValues texts={rows.flatMap(({ figures }) => figures.flatMap(({ value, range }) => [value, range?.low ?? null, range?.high ?? null]))}>
      <Figures measure={measure} rows={first} />
      {rest.length > 0 && <>
        {hiddenBad && <p className={styles.small}>Among the cases below. {hiddenBad}</p>}
        <details className={styles.more}><summary>Show the other {rest.length} cases</summary><Figures measure={measure} rows={rest} hidden /></details>
      </>}
    </LongValues>
    {kinds.size > 0 && <p className={styles.small}>
      {kinds.has("bar") && `The bars start at the thin line, which is zero${scales > 1 ? ". Bars with the same unit share one scale. Do not compare bars with different units" : ", and share one scale"}. ${filled ? "The filled bar is the model. " : ""}`}
      {kinds.has("range") && "Where a dot stands on a line, the dot is the difference, the line is its recorded range, and the thin line is zero."}
    </p>}
    {disagree && <p>{disagree}</p>}
    {measure.notes.map((note) => <p key={note}>{note}</p>)}
    <dl className={styles.facts}>
      {open.map(([label, text]) => <div key={label} className={styles.pair}><dt>{label}</dt><dd>{text}</dd></div>)}
      <div className={styles.pair}><dt>Source</dt><dd className={measureStyles.chips}>{files.map(({ path }, index) =>
        <SourceLink key={path} className={styles.alone} href={measureSourceHref({ path })}>{files.length === 1 ? "Read the file" : `Read file ${index + 1}`}</SourceLink>)}</dd></div>
    </dl>
    <details className={styles.more}>
      <summary>How this was measured, and its limits</summary>
      <div className={styles.moreBody}>
        <dl className={styles.facts}>{more.map(([label, text]) => <div key={label} className={styles.pair}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
        {measure.limits.length > 0 && <><p>Limits in the words of the record:</p><ul className={styles.list}>{measure.limits.map(({ text }, index) => <li key={index}>{withoutReferences(text)}</li>)}</ul></>}
        {measure.notMeasured.length > 0 && <p>The record names these as not measured: {asSentence(measure.notMeasured.map(({ text }) => text).join(", "))}</p>}
      </div>
    </details>
  </div>;
}

/* ---------- a group ---------- */

/** The measures of a group by their test, in the recorded order. Tests that failed or gave no clear answer stand first. */
function byTest(measures: readonly Measure[]): readonly (readonly Measure[])[] {
  const place = ([{ test }]: readonly Measure[]) => ["failed", "inconclusive"].includes(outcomeWord(test.outcome?.text) ?? "") ? 0 : 1;
  return [...new Set(measures.map(({ test }) => test.id))].map((id) => measures.filter(({ test }) => test.id === id)).sort((a, b) => place(a) - place(b));
}

/** `open` shows the figures of the first measure. `before` names the group that already told of a test. */
function MeasureGroup({ set, open, before, sources, views }: {
  set: MeasureSet; open: boolean; before: ReadonlyMap<string, MeasureKind>; sources: readonly MeasureSource[]; views: ModelPageView["views"];
}) {
  const heading = measuredAnchor(set.kind), chart = views.find(({ id }) => id === set.absence?.chart);
  return <section aria-labelledby={heading} className={measureStyles.group} data-measured={set.state}>
    <h3 id={heading} tabIndex={-1}>{MEASURE_TITLES[set.kind]}</h3>
    {set.absence && <p><b>{set.absence.sentence}</b> {set.absence.reason}</p>}
    {chart && <p>See the chart <PageLink href={`#${viewAnchor(chart.id)}`}>{chart.title}</PageLink>.</p>}
    {set.absence?.recorded && <p className={styles.small}>In the record: “{withoutReferences(set.absence.recorded.text)}” <SourceLink href={measureSourceHref(set.absence.recorded)}>Read the file</SourceLink></p>}
    {byTest(set.measures).map((measures, testAt) => {
      const [{ test, data }] = measures, outcome = outcomeWord(test.outcome?.text), told = before.get(test.id);
      return <div key={test.id} className={measureStyles.test} data-measured-test={test.id}>
        <div className={measureStyles.head}>
          <p className={measureStyles.chips}><Outcome tone={outcome ?? "absent"}>{outcomeLabel(outcome)}</Outcome><b>{test.name}</b></p>
          {told ? <p className={styles.small}>This is the same test as under “{MEASURE_TITLES[told]}”.</p> : test.note && <p>{test.note}</p>}
          <p className={styles.small}>{asSentence(data.label)}</p>
        </div>
        {measures.map((measure, index) => {
          const shown = open && testAt === 0 && index === 0, bad = notPassed(measure.rows);
          return <div key={measure.id} className={measureStyles.measure} data-measure={measure.id}>
            <h4>{measure.title}</h4>
            {shown ? <MeasureBody measure={measure} sources={sources} /> : <>
              {bad && <p className={styles.small}>{bad}</p>}
              <details className={styles.more}><summary>Show the figures ({several(measure.rows.length, "case")})</summary><MeasureBody measure={measure} sources={sources} /></details>
            </>}
          </div>;
        })}
      </div>;
    })}
  </section>;
}

/** The registered experiment and the studies whose outcome differs from it, side by side, with the difference in words. */
function Disagreement({ measured }: { measured: ModelPageView["measured"] }) {
  const { tests, disagreements } = measured;
  const experiment = tests.find(({ kind }) => kind === "experiment"), studies = disagreements.flatMap(({ studyId }) => tests.find(({ id }) => id === studyId) ?? []);
  if (!experiment || studies.length === 0) return null;
  const words = (label: string) => label.toLowerCase().replace(/ in a recorded evidence check$/, "");
  const found = words(studies[0].label), verb = found === "inconclusive" ? (studies.length === 1 ? "was " : "were ") : "";
  return <div className={measureStyles.against} data-disagreement>
    <h3>Recorded results that disagree</h3>
    <p>The registered experiment {words(experiment.label)}. {studies.length === 1 ? "One study" : `${studies.length} studies`} {verb}{found}. They are separate tests, and one outcome does not correct the other.</p>
    <ul className={measureStyles.sides}>{[experiment, ...studies].map((test) => <li key={test.id}>
      <Outcome tone={test.outcome ?? "absent"}>{test.label}</Outcome><b>{test.name}</b><p className={styles.small}>{test.note ?? "The recorded checks agreed."}</p>
    </li>)}</ul>
  </div>;
}

/** "What was measured": accuracy, portfolio results and the time of one calculation, each with its test, or the reason why there is none. */
export function Measured({ page }: { page: ModelPageView }) {
  const { measured, views } = page, { accuracy, portfolio, speed, leftOut, sources } = measured;
  const sets = [accuracy, portfolio, speed], first = sets.find(({ measures }) => measures.length > 0);
  const passed = sets.some(({ measures }) => measures.some(({ test, rows }) => [test.outcome, ...rows.map(({ outcome }) => outcome)].some((outcome) => outcome?.text === "passed")));
  return <>
    {passed && <p className={styles.small}>{page.passed}</p>}
    <Disagreement measured={measured} />
    {sets.map((set, at) => <MeasureGroup key={set.kind} set={set} open={set === first} sources={sources} views={views}
      before={new Map(sets.slice(0, at).reverse().flatMap(({ kind, measures }) => measures.map(({ test }): [string, MeasureKind] => [test.id, kind])))} />)}
    {leftOut.length > 0 && <div><h3>Left out on purpose</h3><ul className={styles.list}>{leftOut.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
  </>;
}
