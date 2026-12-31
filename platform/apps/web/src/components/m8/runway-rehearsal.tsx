// #2267: a rehearsed explanation on made-up data, on the page of recorded cases only. Its text never comes near a project's own result.
import Form from "next/form";
import Link from "next/link";
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { figureText, rehearsal, REHEARSAL_CASES, rehearsalView } from "@/lib/m8/runway-rehearsal-view";

const REPOSITORY = "https://github.com/GenerativeFinance/gefi/blob/main/";
const anchor = (id: string) => `rehearsal-${id}`;

/** The source links use `Link`: after a plain `#` link, Back would change the address and leave the later answer on the page. */
export function RunwayRehearsal({ path, selected, recordedCase }: { path: string; selected: string; recordedCase: string }) {
  const view = rehearsalView(selected);
  return <section className="card col" aria-labelledby="rehearsal-h" data-testid="runway-rehearsal" style={{ minWidth: 0 }}>
    <h2 id="rehearsal-h">Rehearsed explanation</h2>
    <p><span className="b">Made-up data, and no AI model.</span> A person wrote these answers to test the checks. The application compares each answer with a stored result and shows it only if every figure matches.</p>
    <Form action={path} className="row" style={{ flexWrap: "wrap" }}>
      <input type="hidden" name="case" value={recordedCase} />
      <label className="col" style={{ minWidth: 0, maxWidth: "100%" }}>Answer to check
        <select className="btn" name="rehearsal" defaultValue={view ? selected : ""} style={{ maxWidth: "100%" }}>
          {!view && <option value="" disabled>Choose an answer</option>}
          {REHEARSAL_CASES.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      <button className="btn">Check this answer</button>
      <FieldsFollowPage values={{ rehearsal: view ? selected : "" }} />
    </Form>
    <div className="col" role="group" aria-label="Checked answer" data-state={`rehearsal.${view?.status ?? "unknown"}`}>
      {!view ? <p>No answer has this name. Choose one from the list.</p>
        : view.status === "supported" ? <>
          <p><span className="b">Draft. A person must review it.</span> Every figure matches the stored result.</p>
          <ol style={{ paddingLeft: 20, margin: 0 }}>{view.statements.map(({ text, cites }) => <li key={text} className="any">{text}
            <br /><span className="sm">Sources: {cites.map((figure, index) => <span key={figure.id}>{index > 0 && ", "}<Link href={`#${anchor(figure.id)}`}>{figureText(figure).label}</Link></span>)}</span></li>)}</ol>
        </> : <>
          <p><span className="b">{view.status === "abstained" ? "No answer was given." : "The answer was withheld."}</span> {view.why}</p>
          <p>Next: {view.next}</p>
          <p className="sm mu any">Reason: <code>{view.reason}</code></p>
        </>}
    </div>
    <h3>Stored figures it may use</h3>
    <dl className="col" style={{ gap: 8, margin: 0 }}>{rehearsal.figures.map((figure) => { const shown = figureText(figure); return <div key={figure.id} id={anchor(figure.id)} tabIndex={-1}>
      <dt>{shown.label}</dt><dd className="any" style={{ margin: 0 }}><span className="b">{shown.value}</span> · {shown.basis} · {shown.when}</dd></div>; })}</dl>
    <p className="sm any">From run <code>{rehearsal.run}</code> of {rehearsal.version}, on the made-up dataset <code>{rehearsal.dataset.revision}</code>. <a href={`${REPOSITORY}${rehearsal.source}`}>Read the shared cases on GitHub</a></p>
  </section>;
}
