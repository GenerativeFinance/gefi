import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./g10-reference.module.css";
import { rowAction, screenHref, type G10Card, type G10Cell, type G10Table, type G10Tone } from "@/lib/m8/g10-components";

/** G10 (#96) building blocks shared by the reference pages: scoped tiles, method cards and captioned tables. */

const CHIP: Record<G10Tone, string> = { info: "chip inf", warn: "chip wa", bad: "chip bad", ok: "chip ok", wait: "chip ol", off: "chip ol" };
export const toneChip = (tone: G10Tone) => CHIP[tone] ?? "chip";

export function Tiles({ kv, label }: { kv: [string, string][]; label: string }) {
  return <dl className={styles.tiles} aria-label={label} data-g10-tiles>
    {kv.map(([term, value]) => <div key={term} className={styles.tile}><dt>{term}</dt><dd>{value}</dd></div>)}
  </dl>;
}

export function CardGrid({ title, cards }: { title: string; cards: G10Card[] }) {
  return <section aria-labelledby="g10-cards" className="col" style={{ gap: "10px" }}>
    <h2 id="g10-cards" style={{ fontSize: "16px" }}>{title}</h2>
    <div className={styles.cards}>
      {cards.map((card) => <section key={card.title} className={styles.card} role="group" aria-label={`${card.title}, ${card.tag}`} data-g10-card={card.title}>
        <h3>{card.title}</h3>
        <span><span className={toneChip(card.tone)}>{card.tag}</span></span>
        <dl>{card.rows.map(([term, value]) => <div key={term} style={{ display: "contents" }}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
        {card.act && card.to ? <Link className={`btn wrap ${styles.target}`} href={screenHref(card.to, card.st)}>{card.act}</Link>
          : card.off ? <p className="sm mu" data-g10-reason>{card.off}</p> : null}
      </section>)}
    </div>
  </section>;
}

const NUMERIC = /^[+\u2212-]?[\d,]+( USD)?$/;

export function Cell({ cell, col, first }: { cell: string; col: string; first: boolean }) {
  if (first) return <th scope="row">{cell}</th>;
  return <td data-label={col} className={NUMERIC.test(cell) ? styles.num : undefined}>{cell}</td>;
}

export function RowsTable({ label, cols, rows, actionCell }: {
  label: string; cols: string[]; rows: G10Cell[][];
  actionCell?: (row: G10Cell[]) => ReactNode;
}) {
  const hasAction = rows.some((row) => rowAction(row)?.act);
  return <div className={styles.region} role="region" tabIndex={0} aria-label={`${label}, scrolls if needed`}>
    <table className={`${styles.wide} ${styles.stack}`} data-g10-table={label}>
      <caption>{label}</caption>
      <thead><tr>{cols.map((col) => <th key={col} scope="col">{col}</th>)}{hasAction && <th scope="col">Action</th>}</tr></thead>
      <tbody>
        {rows.map((row) => {
          const text = row.filter((c): c is string => typeof c === "string");
          const action = rowAction(row);
          return <tr key={text.join("|")}>
            {text.map((cell, index) => <Cell key={`${index}-${cell}`} cell={cell} col={cols[index] ?? ""} first={index === 0} />)}
            {hasAction && <td data-label="Action">{action?.act ? (actionCell ? actionCell(row) : <RowLink row={row} />) : null}</td>}
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}

/** One named main action per row: “Open Custom 3% growth”, never three bare “Open”s. */
export function RowLink({ row }: { row: G10Cell[] }) {
  const action = rowAction(row)!;
  const name = String(row[0]);
  const label = action.act === "Open" ? `Open ${name}` : action.act!;
  return <Link className={`btn s wrap ${styles.target}`} href={screenHref(action.to, action.st)} aria-label={label}>{action.act}</Link>;
}

export function ExtraTable({ table }: { table: G10Table }) {
  return <RowsTable label={table.title} cols={table.cols} rows={table.rows} />;
}

export function Definitions({ defs }: { defs: [string, string, string][] }) {
  return <details>
    <summary>Definitions ({defs.length})</summary>
    <div className={styles.region} role="region" tabIndex={0} aria-label="Definitions, scrolls if needed">
      <table className={`${styles.wide} ${styles.stack}`}>
        <caption>Terms, definitions and units</caption>
        <thead><tr><th scope="col">Term</th><th scope="col">Definition</th><th scope="col">Unit / example</th></tr></thead>
        <tbody>{defs.map(([term, definition, unit]) => <tr key={term}><th scope="row">{term}</th><td data-label="Definition">{definition}</td><td data-label="Unit / example">{unit}</td></tr>)}</tbody>
      </table>
    </div>
  </details>;
}

