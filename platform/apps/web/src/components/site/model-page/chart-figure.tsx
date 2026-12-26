import { fractionNote, listText, outcomeMeans, selectRows, tableOf, type ChartView } from "@/lib/site/model-chart";
import { measureSourceHref, outcomeLabel } from "@/lib/site/model-measure";
import { plainText } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { LongValues, Outcome, RecordedValue, SourceLink } from "./pieces";

/** One view of recorded rows: what it shows, its unit, its test with the outcome, its sources, and every row as a table. */
export function ChartFigure({ view, open = false }: { view: ChartView; open?: boolean }) {
  const { test, data, levels, lists, order, sources, unit } = view;
  const { head, rows } = tableOf(selectRows(view, { series: view.series.map(({ id }) => id) }));
  const heading = `view-${view.id}`;
  const notes = [order.repeats, view.missing, fractionNote(view)].filter((note) => note !== null);
  return <section aria-labelledby={heading} className={styles.view} data-view={view.id}>
    <h3 id={heading}>{view.title}</h3>
    <p>{view.shows} {view.doesNotShow}</p>
    <p><Outcome tone={test.outcome ?? "absent"}>{outcomeLabel(test.outcome)}</Outcome> {test.name}</p>
    <p className={styles.small}>{outcomeMeans(view)}</p>
    <dl className={styles.facts}>
      <dt>Unit</dt><dd>{unit === null ? "Each column of the table names its unit." : unit}</dd>
      <dt>Data</dt><dd>{data.label}</dd>
      {levels.map(({ id, label, value, unit: counted }) => <div key={id} className={styles.pair}><dt>{label}</dt><dd>{value} {counted}</dd></div>)}
      <dt>Rows</dt><dd>{[...new Set(lists.map(listText))].join(" ")}</dd>
      <dt>Source</dt>
      <dd>{sources.map(({ id, path }, index) => <span key={id}>{index > 0 && ", "}<SourceLink className={sources.length === 1 ? styles.alone : undefined} href={measureSourceHref({ path })}>{sources.length === 1 ? "Read the file" : `Read file ${index + 1}`}</SourceLink></span>)}</dd>
    </dl>
    <details className={styles.more} open={open}>
      <summary>Every row as a table ({rows.length})</summary>
      <LongValues texts={rows.flat()}>
        <div className={styles.scroll} role="region" aria-label={`Table: ${view.title}`} tabIndex={0}>
          <table className={styles.table}>
            <caption>{view.title}</caption>
            <thead><tr>{head.map((column) => <th key={column.id} scope="col">{column.label}{column.unit !== null && <span className={styles.unit}>{column.unit}</span>}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>
              <th scope="row">{plainText({ text: row[0] })}</th>{row.slice(1).map((text, column) => <td key={column} className={styles.value}><RecordedValue text={plainText({ text })} /></td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </LongValues>
      {notes.map((note) => <p key={note} className={styles.small}>{note}</p>)}
    </details>
  </section>;
}
