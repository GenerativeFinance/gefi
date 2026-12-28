/** The readable form of a frozen projection (#1552): one self-contained HTML page whose tables, notes and bars all come
 * from the projection. Printing it from a browser gives a tagged PDF. It has no script and loads nothing. */
import type { Projection, ReportSection } from "./reviewed-reports";

export function decimal(minor: string, digits: number): string {
  if (digits === 0) return minor;
  const negative = minor.startsWith("-");
  const padded = (negative ? minor.slice(1) : minor).padStart(digits + 1, "0");
  return `${negative ? "-" : ""}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}
const safe = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const grouped = (amount: string) => amount.replace(/^(-?)(\d+)/, (_, sign: string, whole: string) => `${sign ? "\u2212" : ""}${whole.replace(/\B(?=(\d{3})+$)/g, ",")}`);
const audiences = { board: "Board cash report", investment_committee: "Investment committee report", risk: "Risk review" } as const;

const style = `body{font:16px/1.5 system-ui,sans-serif;color:#1a1a1a;background:#fff;max-width:60rem;margin:2rem auto;padding:0 1rem}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 1rem}h2{font-size:1.25rem;margin:2.5rem 0 .5rem}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1.5rem;margin:0}dt{color:#555}dd{margin:0;overflow-wrap:anywhere}
.state{font-weight:600;margin:0 0 .5rem}table{border-collapse:collapse;width:100%}caption{text-align:left;color:#555;padding:.25rem 0}
th,td{text-align:left;vertical-align:top;padding:.5rem .75rem .5rem 0;border-bottom:1px solid #ddd;overflow-wrap:anywhere}thead th{border-bottom:2px solid #1a1a1a}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.note td{color:#555;font-size:.875rem;padding-top:0}.has-note>*{border-bottom:0}
.total>*{font-weight:600;border-top:2px solid #1a1a1a}.run{width:30%;font:.75rem/1.5 ui-monospace,monospace;overflow-wrap:anywhere}svg{display:block;width:100%;height:auto;margin-top:1rem}
@media print{body{margin:0;max-width:none;font-size:11pt}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}.has-note{break-after:avoid}}`;

/** More bars than this would be cut across printed pages. The table still has every amount. */
const mostBars = 24;
/** Bars drawn to the exact ratio of the amounts. The table before it is the full text alternative. */
function bars(section: ReportSection, index: number, currency: string, digits: number): string {
  const drawn = section.rows.filter(row => row.minor !== null);
  if (drawn.length < 2 || drawn.length > mostBars) return "";
  const size = (minor: string) => { const value = BigInt(minor); return value < 0n ? -value : value; };
  const largest = drawn.reduce((most, row) => (size(row.minor!) > most ? size(row.minor!) : most), 0n);
  if (largest === 0n) return "";
  const missing = section.rows.length - drawn.length + section.withheld, id = `chart-${index}`;
  const rows = drawn.map((row, i) => {
    const y = i * 28, width = Number((size(row.minor!) * 3000n) / largest) / 10, out = row.minor!.startsWith("-");
    return `<text x="0" y="${y + 16}" font-size="12">${safe([...row.label].length > 34 ? `${[...row.label].slice(0, 33).join("")}\u2026` : row.label)}</text><rect x="250" y="${y + 4}" width="${width}" height="16" ${out ? 'fill="#fff" stroke="#1f4e79" stroke-width="2"' : 'fill="#1f4e79"'}/><text x="${250 + width + 8}" y="${y + 16}" font-size="12">${grouped(decimal(row.minor!, digits))}</text>`;
  });
  return `<svg role="img" aria-labelledby="${id}-t ${id}-d" viewBox="0 0 700 ${drawn.length * 28}"><title id="${id}-t">${safe(section.title)}, relative size</title><desc id="${id}-d">${drawn.length} bars show the size of the ${currency} amounts in the table before this chart. Outlined bars are negative amounts.${missing ? ` ${missing} ${missing === 1 ? "row has" : "rows have"} no bar because ${missing === 1 ? "its amount is" : "their amounts are"} missing or withheld.` : ""}</desc>${rows.join("")}</svg>`;
}

function table(section: ReportSection, index: number, currency: string, digits: number): string {
  const amount = (minor: string | null, otherwise: string) => minor === null ? safe(otherwise) : grouped(decimal(minor, digits));
  const rows = section.rows.flatMap(row => {
    const notes = [...(row.omission === null ? [] : [`Not reported: ${row.omission}`]), ...row.caveats];
    return [`<tr${notes.length ? ' class="has-note"' : ""}><th scope="row">${safe(row.label)}</th><td class="n">${amount(row.minor, "Not reported")}</td><td>${safe(row.sourceField)}<br>${safe(row.formula)}</td><td class="run">${row.runDigest}</td></tr>`,
      ...(notes.length ? [`<tr class="note"><td colspan="4">${notes.map(safe).join("<br>")}</td></tr>`] : [])];
  });
  if (section.withheld) rows.push(`<tr><th scope="row">Withheld</th><td class="n">${section.withheld} ${section.withheld === 1 ? "row" : "rows"}</td><td colspan="2">Not shown to this recipient</td></tr>`);
  const totals = { complete: "", incomplete: "No total: an amount is missing", withheld: "No total: a row is withheld", not_shown: "" };
  if (section.totalStatus !== "not_shown") rows.push(`<tr class="total"><th scope="row">Total</th><td class="n">${amount(section.total, "None")}</td><td colspan="2">${totals[section.totalStatus]}</td></tr>`);
  return `<section aria-labelledby="s-${index}"><h2 id="s-${index}">${safe(section.title)}</h2><table><caption>Amounts in ${currency}</caption><thead><tr><th scope="col">Figure</th><th scope="col" class="n">Amount</th><th scope="col">Source and formula</th><th scope="col">Run</th></tr></thead><tbody>${rows.join("")}</tbody></table>${bars(section, index, currency, digits)}</section>`;
}

export function reportDocument(projection: Projection): string {
  const { definition: d } = projection, title = audiences[d.audience], draft = projection.label === "DRAFT";
  const facts = [["Institution", d.institutionId], ["Entity", d.entityId], ["Period", `${d.periodFrom} to ${d.periodTo}`], ["Data cutoff", d.cutoff], ["Currency", d.currency], ["Template", d.templateRevision]];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${draft ? "Draft: " : ""}${title}, ${safe(d.entityId)}, ${d.periodFrom} to ${d.periodTo}</title><style>${style}</style></head><body><main><p class="state">${draft ? "Draft. Do not distribute." : "Reviewed"}</p><h1>${title}</h1><dl>${facts.map(([name, value]) => `<dt>${name}</dt><dd>${safe(value!)}</dd>`).join("")}</dl>${projection.blocked.length ? `<section aria-labelledby="blocked"><h2 id="blocked">Why this is a draft</h2><ul>${projection.blocked.map(reason => `<li>${safe(reason)}</li>`).join("")}</ul></section>` : ""}${projection.sections.map((section, index) => table(section, index, d.currency, d.minorDigits)).join("")}</main></body></html>\n`;
}
