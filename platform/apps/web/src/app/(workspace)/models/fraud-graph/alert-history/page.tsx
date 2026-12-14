import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import {
  alertHistories, historyHref, historySelection, historyTimeline, historyUncertainty, PERSPECTIVES,
  type AlertHistory, type Perspective,
} from "@/lib/m8/fraud-alert-history";
import { formatMinor } from "@/lib/m8/report-format";

export const metadata = { title: "Fraud Graph alert decision history — GeFi" };

type Props = { searchParams: Promise<{ alert?: string | string[]; as?: string | string[] }> };
const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${alertHistories.source.revision}`;
const utc = (value: string) => <time dateTime={value}>{value.replace("T", " ").replace("Z", " UTC")}</time>;

function PerspectiveNav({ id, perspective }: { id: string | null; perspective: Perspective }) {
  return <nav aria-label="Demo perspective" className="col">
    <p className="sm">Demo perspectives only. Choosing one never changes anyone&apos;s real access, and no investigator session exists.</p>
    <ul className="row" style={{ flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0 }}>
      {(Object.keys(PERSPECTIVES) as Perspective[]).map(key => <li key={key}>
        <Link className="btn" href={historyHref(id, key)} aria-current={key === perspective ? "true" : undefined}>{PERSPECTIVES[key].name}</Link>
      </li>)}
    </ul>
    <p className="sm">{PERSPECTIVES[perspective].detail}</p>
  </nav>;
}

function History({ history, perspective }: { history: AlertHistory; perspective: Perspective }) {
  const evidenceAllowed = perspective === "investigator";
  const uncertainty = historyUncertainty(history);
  const { decision } = history;
  return <section className="card col" aria-labelledby="alert-history-heading" style={{ overflowWrap: "anywhere" }}>
    <h2 id="alert-history-heading">Alert {decision.rank}: {history.transactionId} · {history.label}</h2>
    <dl className="kvs">
      <dt>Decision time</dt><dd>{utc(decision.at)}</dd>
      <dt>Rule points</dt><dd>{decision.ruleScore} (uncalibrated)</dd>
      <dt>Amount</dt><dd>{formatMinor(decision.amountMinor, alertHistories.minorDigits, alertHistories.currency)}</dd>
      <dt>Evaluation end</dt><dd>Adjudications admitted strictly before {utc(history.evaluationEnd)}</dd>
      <dt>Retained case</dt><dd><code>{history.caseId}</code> · input <code>{history.inputSha256.slice(0, 12)}</code></dd>
    </dl>
    <section className="card col" aria-labelledby="alert-uncertainty-heading" data-state={uncertainty.state}>
      <h3 id="alert-uncertainty-heading">Review state · {uncertainty.heading}</h3>
      <p>{uncertainty.detail}</p>
      <p>Nothing here records a finding, labels, escalates or blocks a payment.</p>
    </section>
    <h3>Decision history</h3>
    {!evidenceAllowed && <p role="note">Evidence detail is withheld for the {PERSPECTIVES[perspective].name} perspective: edges, entities and identity paths are not shown.</p>}
    <ol className="col" aria-label="Alert decision history">
      {historyTimeline(history).map(entry => <li key={entry.at + entry.title} data-after-decision={entry.afterDecision}>
        <b>{entry.title}</b> · {utc(entry.at)}{entry.afterDecision && " · after the decision, not used by it"}
        <p>{entry.detail}</p>
        {evidenceAllowed && entry.evidence && <p><code>{entry.evidence}</code></p>}
      </li>)}
    </ol>
    <Link className="btn" href={historyHref(null, perspective)}>Return to the alert histories</Link>
  </section>;
}

export default async function AlertHistoryPage({ searchParams }: Props) {
  const { alert, as } = await searchParams;
  const selection = historySelection(alert, as);
  const currentId = selection.kind === "history" ? selection.history.id : null;
  return <Shell active="registry" crumbs={["Models", "Fraud Graph", "Alert decision history"]}>
    <div className="ph"><div><h1>Alert decision history</h1><p>GF-M10 · retained synthetic development trace · read only</p></div></div>
    <section className="card col" aria-labelledby="alert-history-source">
      <h2 id="alert-history-source">Source and limits</h2>
      <p>Paired synthetic development diagnostics from the retained GF-M10 trace (<a href={`${sourcePath}/${alertHistories.source.result}`}>result</a>, SHA-256 <code>{alertHistories.source.resultSha256.slice(0, 12)}</code>, source <code>{alertHistories.source.revision.slice(0, 12)}</code>). Not customer data, not a scored holdout and not a fraud explanation. Rule points are uncalibrated.</p>
      <PerspectiveNav id={currentId} perspective={selection.perspective} />
    </section>
    {selection.kind === "unavailable" && <StatePanel title="Alert history unavailable" tone="warning">
      {selection.reason} <Link href={historyHref(null, selection.perspective)}>Return to the alert histories</Link>
    </StatePanel>}
    {selection.kind === "history" && <History history={selection.history} perspective={selection.perspective} />}
    {selection.kind !== "history" && <section className="card col" aria-labelledby="alert-history-index">
      <h2 id="alert-history-index">Retained alert histories</h2>
      <ul className="col">{alertHistories.histories.map(history => {
        const uncertainty = historyUncertainty(history);
        return <li key={history.id}>
          <Link href={historyHref(history.id, selection.perspective)}>{history.transactionId}: {history.label}</Link> · {uncertainty.heading}
        </li>;
      })}</ul>
      <Link className="btn" href="/models/fraud-graph">Return to Fraud Graph</Link>
    </section>}
  </Shell>;
}
