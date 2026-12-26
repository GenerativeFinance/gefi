// The recorded GF-M78 number check on /models/board-lp-report-generator (#1552). Server-rendered; a GET form picks the
// recorded case. Nothing here writes, issues, shares or sends a report.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { catalogueValues } from "@/lib/m8/fund-reconciliation-view";
import { REPORT_FIGURES_SLUG, REPORT_FIGURE_CASES, readReportFigures, type ReportFigures } from "@/lib/m8/report-figures-view";

const RESULT = "report-figures-result";
const prose = { maxWidth: "72ch" } as const;
const wrap = { whiteSpace: "normal" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;
type Computed = Extract<ReportFigures["shown"], { kind: "computed" }>;

function Figures({ shown }: { shown: Computed }) {
  return (
    <>
      {shown.mismatch && (
        <div className="call wa" style={{ flexDirection: "column" }} data-testid="report-figures-mismatch">
          <p className="b">Investor amounts do not add up to the fund total: {shown.mismatch.apart} apart.</p>
          {shown.mismatch.lines.map((line) => <p key={line.key}>{line.text}</p>)}
        </div>
      )}
      {shown.correction && (
        <div className="call wa" style={{ flexDirection: "column" }} data-testid="report-figures-correction">
          <p className="b">Mark corrected by {shown.correction.amount}; replaces {shown.correction.replaces}.</p>
          <p>
            The value still held was {shown.correction.before} and is now {shown.correction.after}. A correction is not an error by itself.
            {!shown.mismatch && " Investor amounts in this case add up to the corrected fund total."}
          </p>
        </div>
      )}
      {shown.investorOnly && (
        <p className="sm" style={prose} data-testid="report-figures-scope">
          The two annual rates below are for the whole fund, not for this investor. Choosing one investor only selects figures.
          It does not control who may see them.
        </p>
      )}
      <div className="tw" tabIndex={0} role="region" aria-label="Recorded report figures" style={{ minWidth: 0 }}>
        <table className="tbl">
          <caption className="sm b" style={caption}>{shown.label}: {shown.rows.length} figures, exactly as recorded</caption>
          <thead>
            <tr>
              <th scope="col">Figure</th><th scope="col">Exact value</th><th scope="col">Whose</th><th scope="col">Gross or net</th>
              <th scope="col">Realised or not</th><th scope="col">Rounding</th><th scope="col">Finding</th>
            </tr>
          </thead>
          <tbody>
            {shown.rows.map((row) => (
              <tr key={row.id} data-testid={`figure-${row.id}`}>
                <th scope="row" style={wrap}>{row.figure}</th>
                <td><b className="num">{row.value}</b> {row.unit}</td>
                <td>{row.whose}</td><td>{row.fees}</td><td>{row.cash}</td><td>{row.rounding}</td>
                <td>{row.finding === "None" ? "None" : <b>{row.finding}</b>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sm" style={prose}>
        Figures use every cash flow up to {shown.period.end}, not only those inside the reporting period.
      </p>
    </>
  );
}

export function ReportFiguresView({ params }: { params: Record<string, string | string[] | undefined> }) {
  const selection = params.figures;
  const read = readReportFigures(selection);
  const shown = read.kind === "ready" ? read.value.shown : null;
  return (
    <section className="card col" aria-labelledby="report-figures" data-testid="report-figures" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="report-figures">Recorded report figures: where each number comes from</h2>
        <p className="sm" style={prose}>
          These six cases use invented amounts. A small number check on them passed: the code gave the expected figures. No written text,
          report quality or reviewer use has been evaluated, and no version is available to run here. No text is generated, and no report
          is issued or sent.
        </p>
      </div>
      <Form action={`/models/${REPORT_FIGURES_SLUG}`} scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        {catalogueValues(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="col sm b" style={{ gap: 4, minWidth: 0, maxWidth: "100%" }}>
          Recorded report case
          <select className="btn" name="figures" defaultValue={shown?.id ?? ""} required style={{ minHeight: 44, maxWidth: "100%" }}>
            {!shown && <option value="" disabled>Choose a recorded case</option>}
            {REPORT_FIGURE_CASES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this case</button>
        <FieldsFollowPage values={{ figures: shown?.id ?? "" }} />
      </Form>
      {selection !== undefined && <FocusOnMount key={`focus-${shown?.id ?? "unavailable"}`} id={RESULT} />}
      {read.kind === "unavailable" || !shown ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h3 className="sm b" id={RESULT} tabIndex={-1}>Report figures unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded case above.</p>
        </section>
      ) : (
        <>
          <h3 className="b" id={RESULT} tabIndex={-1}>{shown.label}</h3>
          <dl className="kvs">
            <dt>Reporting period</dt><dd>{shown.period.start} to {shown.period.end}</dd>
            <dt>Figures for</dt><dd>{shown.scope}</dd>
            <dt>Mark version</dt><dd>{shown.mark}</dd>
          </dl>
          {shown.kind === "computed" ? <Figures shown={shown} /> : <p className="call wa" data-testid="report-figures-none">{shown.reason}</p>}
          {read.kind === "ready" && (
            <details className="sm any">
              <summary style={{ minHeight: 44, paddingBlock: 12 }}>Report figure source and digests</summary>
              <dl className="kvs">
                <dt>Number check</dt><dd>{read.value.study.id}</dd>
                {[
                  ["Case inputs", read.value.study.inputs] as const,
                  ["Recorded outcomes", read.value.study.observed] as const,
                  ...read.value.producers.map((producer, index) => [index === 0 ? "Code that produced the figures" : "Code it imports", producer] as const),
                ].map(([name, file]) => (
                  <div key={file.path} style={{ display: "contents" }}>
                    <dt>{name}</dt>
                    <dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${file.sourceRevision}/platform/${file.path}`}>{file.path}</a> · <code>{file.sha256}</code></dd>
                  </div>
                ))}
                <dt>Case plan</dt><dd>{read.value.plan.path} · <code>{read.value.plan.sha256}</code></dd>
                <dt>This case, input</dt><dd><code>{shown.inputSha256}</code></dd>
                <dt>This case, outcome</dt><dd><code>{shown.outcomeSha256}</code></dd>
              </dl>
            </details>
          )}
        </>
      )}
      <p className="sm" style={prose}>
        Documents drafted for a real project are read from the project service, which needs you to be signed in.
      </p>
      <Link className="btn wrap" style={{ minHeight: 44 }} href="/reports/documents">Open project documents</Link>
    </section>
  );
}
