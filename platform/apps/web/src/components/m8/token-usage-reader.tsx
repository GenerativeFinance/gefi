"use client";
// #1255: monthly AI tokens as GET /v1/usage/tokens reports them. Nothing here changes an allowance or a credit.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Outcome } from "@/lib/m8/project-model-registry";
import { SIGN_IN_OPTIONS, serviceAnswer } from "@/lib/m8/service-state-copy";
import { creditState, monthBy, monthName, readMemberNames, readTokenReport, summary, TOKEN_FAILURES, tokens, total, type Share, type TokenReport } from "@/lib/m8/token-usage";

type Shown = { report: Outcome<TokenReport>; names: ReadonlyMap<string, string>; readAt: number };
const href = (month: string) => `/admin/ai-tokens?month=${month}`;
/** Names can be long: they wrap, so that the numbers stay on a narrow screen. */
const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;
const Day = ({ at }: { at: string }) => <time dateTime={at}>{at.slice(0, 10)}</time>;

function ShareTable({ title, first, rows, nameOf }: { title: string; first: string; rows: readonly Share[]; nameOf?: (id: string) => string | undefined }) {
  const id = `usage-${first.toLowerCase().replace(" ", "-")}`;
  return <div className="tw" role="region" tabIndex={0} aria-labelledby={id}>
    <table className="tbl fit">
      <caption id={id}>{title}</caption>
      <thead><tr><th scope="col">{first}</th><th scope="col" className="r">Total</th><th scope="col" className="r">Calls</th><th scope="col" className="r">Input</th><th scope="col" className="r">Output</th></tr></thead>
      <tbody>{[...rows].sort((a, b) => total(b) - total(a)).map(row => <tr key={row.id}>
        <th scope="row">{nameOf?.(row.id) ?? <span className="mono" style={wrap}>{row.id}</span>}</th>
        <td className="r">{tokens(total(row))}</td><td className="r">{tokens(row.operations)}</td><td className="r">{tokens(row.inputTokens)}</td><td className="r">{tokens(row.outputTokens)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Report({ report, names, readAt, current }: { report: TokenReport; names: ReadonlyMap<string, string>; readAt: number; current: string }) {
  return <>
    <section className="card col" aria-labelledby="usage-summary">
      <h2 className="b" id="usage-summary">Tokens in {monthName(report.month)}</h2>
      <dl className="g4" data-testid="token-summary">
        {summary(report, current).map(({ label, value, note }) => <div key={label}>
          <dt className="sm mu">{label}</dt>
          <dd style={{ margin: 0 }}><b style={{ fontSize: 22 }}>{value}</b><div className="xs mu">{note}</div></dd>
        </div>)}
      </dl>
    </section>
    <section className="card col" aria-labelledby="usage-who">
      <h2 className="b" id="usage-who">Who used them</h2>
      {report.usedTokens || report.byMember.length ? <>
        <ShareTable title="By member" first="Member" rows={report.byMember} nameOf={id => names.get(id)} />
        <ShareTable title="By project" first="Project" rows={report.byProject} />
        <ShareTable title="By AI model" first="AI model" rows={report.byModel} />
      </> : <p className="sm">No AI use was reported for this month.</p>}
    </section>
    {report.unsettled.length > 0 && <section className="card col" aria-labelledby="usage-held">
      <h2 className="b" id="usage-held">Calls with unknown use</h2>
      <p className="sm" style={{ maxWidth: "72ch" }}>These calls, from any month, are running or ended without a report from the AI provider. Their tokens stay held until the use is known. Contact GeFi if one is old.</p>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="usage-held"><table className="tbl fit">
        <thead><tr><th scope="col">Call</th><th scope="col">Since (UTC)</th><th scope="col" className="r">Tokens held</th></tr></thead>
        <tbody>{report.unsettled.map(row => <tr key={row.operationKey}><th scope="row"><span className="mono" style={wrap}>{row.operationKey}</span></th><td><Day at={row.since} /></td><td className="r">{tokens(row.tokens)}</td></tr>)}</tbody>
      </table></div>
    </section>}
    <section className="card col" aria-labelledby="usage-credits">
      <h2 className="b" id="usage-credits">Bought credits today</h2>
      {report.credits.length ? <>
        <p className="sm">Used after the monthly allowance, starting with the one that expires first.</p>
        <div className="tw" role="region" tabIndex={0} aria-labelledby="usage-credits"><table className="tbl fit">
          <thead><tr><th scope="col">Credit</th><th scope="col" className="r">Bought</th><th scope="col" className="r">Left</th><th scope="col">Expires (UTC)</th><th scope="col">State</th></tr></thead>
          <tbody>{report.credits.map(credit => <tr key={credit.creditId}>
            <th scope="row"><span className="mono" style={wrap}>{credit.creditId}</span></th><td className="r">{tokens(credit.tokens)}</td><td className="r">{tokens(credit.remainingTokens)}</td>
            <td>{credit.expiresAt ? <Day at={credit.expiresAt} /> : "Never"}</td><td>{creditState(credit, readAt)}</td>
          </tr>)}</tbody>
        </table></div>
      </> : <p className="sm">None.</p>}
    </section>
  </>;
}

/** `month` is null when the address names no month that has begun. */
export function TokenUsageReader({ month, current }: { month: string | null; current: string }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [turn, setTurn] = useState(0);
  const problem = useRef<HTMLHeadingElement>(null), retried = useRef(false);

  useEffect(() => {
    if (!month) return;
    let controller = new AbortController();
    // The role or the account can change while this tab is away, so leaving clears the figures and returning reads again.
    const clear = () => { controller.abort(); setShown(null); };
    const read = async () => {
      clear();
      const { signal } = controller = new AbortController();
      const [report, names] = await Promise.all([readTokenReport(month, signal), readMemberNames(signal)]).catch(() => [null, null] as const);
      if (report && !signal.aborted) setShown({ report, names, readAt: Date.now() });
    };
    const onVisibility = () => { if (document.visibilityState === "visible") void read(); else clear(); };
    const onRestore = (event: PageTransitionEvent) => { if (event.persisted) void read(); };
    void read();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", onRestore);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [month, turn]);

  const failed = shown && shown.report.kind !== "ok" ? shown.report : null;
  useEffect(() => { if (failed && retried.current) problem.current?.focus(); }, [failed]);

  if (!month) return <section className="st warn" role="alert"><h2 className="sm b">This month cannot be shown</h2>
    <p className="sm">The address does not name a month that has begun.</p><Link className="btn s" href={href(current)}>Show {monthName(current)}</Link></section>;
  return <>
    <nav className="row" aria-label="Month">
      <Link className="btn s" href={href(monthBy(month, -1))}>← {monthName(monthBy(month, -1))}</Link>
      <b aria-current="page">{monthName(month)}</b>
      {month < current && <Link className="btn s" href={href(monthBy(month, 1))}>{monthName(monthBy(month, 1))} →</Link>}
    </nav>
    <p role="status" className={shown ? "sr-only" : "sm"}>{!shown ? "Reading token usage…" : failed ? "" : `Token usage for ${monthName(month)} loaded.`}</p>
    {failed && <section className={`st ${failed.kind === "unavailable" || failed.kind === "malformed" ? "warn" : "err"}`} role="alert">
      <h2 className="sm b" ref={problem} tabIndex={-1}>{TOKEN_FAILURES[failed.kind].title}</h2>
      <p className="sm">{TOKEN_FAILURES[failed.kind].text}</p>
      <div className="row">
        {(failed.kind === "unavailable" || failed.kind === "malformed") && <button type="button" className="btn s" onClick={() => { retried.current = true; setTurn(value => value + 1); }}>Try again</button>}
        {failed.kind === "signed_out" && <Link className="btn s" href={SIGN_IN_OPTIONS.href}>{SIGN_IN_OPTIONS.label}</Link>}
      </div>
      <details className="sm mu"><summary style={{ minHeight: 44, paddingBlock: 12 }}>Details</summary><p>{serviceAnswer(failed.status)}</p></details>
    </section>}
    {shown?.report.kind === "ok" && <Report report={shown.report.data} names={shown.names} readAt={shown.readAt} current={current} />}
  </>;
}
