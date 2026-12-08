"use client";

import Link from "next/link";
import { RenewableAssumptions } from "./renewable-assumptions";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { readRenewableRecord, renewableManifest, renewablePresentation, renewableSelection, type RenewableRecord } from "@/lib/m8/renewable-result";
import styles from "./renewable-result-view.module.css";

type Loaded = { kind: "loading"; key: string } | { kind: "error"; key: string; message: string } | { kind: "ready"; key: string; record: RenewableRecord };

export function RenewableResultView() {
  const query = useSearchParams(), router = useRouter(), pathname = usePathname();
  const selection = renewableSelection(query.get("case"), query.get("version"), query.get("run"));
  const duplicate = ["case", "version", "run"].some(k => query.getAll(k).length > 1);
  const choice = !duplicate && selection.kind === "reference" ? selection.choice : null;
  const key = choice ? `${choice.id}:${choice.version}` : "unavailable";
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading", key: "" });
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0), controller = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), problem = useRef<HTMLDivElement>(null), moveFocus = useRef(false);
  useEffect(() => {
    const current = ++sequence.current, abort = new AbortController();
    controller.current = abort;
    if (!choice) return () => abort.abort();
    setLoaded({ kind: "loading", key });
    readRenewableRecord(choice, abort.signal).then(record => {
      if (!abort.signal.aborted && current === sequence.current) setLoaded({ kind: "ready", key, record });
    }).catch(error => {
      if (!abort.signal.aborted && current === sequence.current) setLoaded({ kind: "error", key,
        message: error instanceof Error ? error.message : "Recorded evidence is unavailable; no result displayed." });
    });
    return () => abort.abort();
  }, [choice, key, retry]);
  useEffect(() => {
    if (moveFocus.current && loaded.key === key && loaded.kind !== "loading") {
      moveFocus.current = false;
      (loaded.kind === "ready" ? heading.current : problem.current)?.focus();
    }
  }, [loaded, key]);
  function choose(id: string, focusResult = false) {
    const next = renewableManifest.cases.find(c => c.id === id);
    if (!next) return;
    // Keep focus on the native select so keyboard users can continue through
    // its options. Retry, whose button disappears, restores result/error focus.
    controller.current?.abort(); sequence.current++; moveFocus.current = focusResult;
    setLoaded({ kind: "loading", key: `${next.id}:${next.version}` });
    // Selecting the same semantic identity can still change the URL (for example
    // the implicit default -> explicit case). Its stable key cannot retrigger the
    // read effect by itself. Retry only that identity, never an old case in flight.
    if (choice?.id === next.id && choice.version === next.version) setRetry(n => n+1);
    router.push(`${pathname}?${new URLSearchParams({ case: id, version: next.version })}`, { scroll: false });
  }
  const ready = choice && loaded.kind === "ready" && loaded.key === key ? loaded : null;
  const result = ready ? renewablePresentation(ready.record) : null;
  const position = choice ? renewableManifest.cases.indexOf(choice) : -1;
  return <div className={"col "+styles.view}>
    <section className="card col" aria-labelledby="renewable-availability">
      <h2 id="renewable-availability">Recorded public fixtures · authorized execution unavailable</h2>
      <p>No authorized renewable run is loaded here. These are accepted synthetic worked cases and retained reference outputs, not your project’s results. Reading a case creates no run, model activation or approval.</p>
      <label htmlFor="renewable-case" className="b">Recorded case and model version</label>
      <select id="renewable-case" className={"btn "+styles.select} value={choice?.id ?? ""} onChange={e => choose(e.target.value)} aria-describedby="renewable-case-help">
        {!choice && <option value="" disabled>Choose recorded public evidence</option>}
        {["renewable-1.1.0", "renewable-ppa-project-1.0.0"].map(v => <optgroup key={v} label={v}>
          {renewableManifest.cases.filter(c => c.version === v).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </optgroup>)}
      </select>
      <p id="renewable-case-help" className="sm mu">Version, selected case and displayed source travel together in the URL. Quantities are MWh; cash is shown in its recorded currency. No dispatch or calibrated yield probability is inferred.</p>
      {choice && <div className="acts" aria-label="Recorded case navigation">
        <button type="button" className="btn" disabled={position === 0} onClick={() => choose(renewableManifest.cases[position-1].id, true)}>Previous case</button>
        <span className="sm mu">Case {position+1} of {renewableManifest.cases.length}</span>
        <button type="button" className="btn" disabled={position === renewableManifest.cases.length-1} onClick={() => choose(renewableManifest.cases[position+1].id, true)}>Next case</button>
      </div>}
      <p className="xs mu" role="status" aria-live="polite">{ready ? `Loaded recorded case: ${choice?.label} · ${ready.record.version}.` : choice ? "Checking the selected recorded case…" : "No financial result selected."}</p>
      <div className="acts"><Link className="btn" href="/workspace/models">Check project model availability</Link><Link className="btn" href="/models/renewable-project-modeler">Model definition</Link></div>
    </section>
    {selection.kind === "run_unavailable" && <div className="card col" role="alert"><h2>Authorized renewable result unavailable</h2><p>This view cannot resolve or authorize that run. No fixture is substituted for it. Choose recorded public evidence explicitly, or check your project’s model availability.</p><Link className="btn" href={pathname}>Open recorded public evidence instead</Link></div>}
    {(selection.kind === "invalid" || duplicate) && <div className="card col" role="alert"><h2>Selected evidence unavailable</h2><p>The case/version selection is unknown, duplicated or inconsistent. No financial values are displayed. Choose a listed case to recover.</p></div>}
    {choice && (!ready && (loaded.kind !== "error" || loaded.key !== key)) && <div className="card">Loading and checking the selected public evidence…</div>}
    {choice && loaded.kind === "error" && loaded.key === key && <div ref={problem} tabIndex={-1} className="card col" role="alert"><h2>Recorded result unavailable</h2><p>{loaded.message}</p><button className="btn" type="button" onClick={() => { moveFocus.current = true; setRetry(n => n+1); }}>Retry recorded evidence</button></div>}
    {ready && result && choice && <section className="col" aria-labelledby="renewable-result-heading" data-testid="renewable-result" data-case={choice.id} data-version={result.version}>
      <section className="card col">
        <h2 id="renewable-result-heading" ref={heading} tabIndex={-1}>{choice.label}</h2>
        <p className="sm"><span className={`chip ${result.blocked ? "wa" : "ok"}`}>{result.blocked ? "Blocked" : "Computed fixture"}</span> <code>{result.version}</code> · {result.firstDate} to {result.endDate} (end exclusive)</p>
        <p className="sm">{choice.scopeNote}. This output’s experiment state remains <b>not run</b>; the original registered GF-M44 arithmetic study has its own version and population.</p>
        {result.blocked && <p className="bad-t" role="note" data-testid="renewable-blocked">{result.status === "blocked_default_terms_required" ? "Default terms required. Mandatory financing is unpaid; later project cash flows and sponsor returns are not completed. Unpaid interest is retained below; no capitalization or cure is assumed." : "Terminal debt remains. This is not a completed financing or sponsor-return result."}</p>}
        <dl className={styles.summary}>
          <div><dt>Modeled generation</dt><dd>{result.totalGeneration}</dd></div>
          <div><dt>Last reported financing cash</dt><dd>{result.closing}</dd></div>
          <div><dt>Minimum operating DSCR</dt><dd data-testid="renewable-min-dscr">{result.minimumDscr}</dd></div>
          <div><dt>Largest reported funding shortfall</dt><dd>{result.maxShortfall}</dd></div>
        </dl>
        <p className="xs mu">Generation is a supplied physical scenario, including any period beyond a financing stop. Financing summaries use only reported periods; no missing coverage ratio is converted to zero and no future funding is assumed.</p>
      </section>
      <RenewableAssumptions key={key} record={ready.record} choice={choice} />
      <section className="card col" aria-labelledby="renewable-energy-heading">
        <h3 id="renewable-energy-heading">Energy and signed electricity cash</h3>
        <p className="sm">Curtailed energy for renewable-1.1.0 is explicitly derived from bound capacity, active hours, outages, capacity factor, degradation and supplied curtailment. The PPA adapter does not supply curtailment: its unavailable value stays separate from zero.</p>
        <div className="tw" tabIndex={0} role="region" aria-label="Renewable quantities and cash" data-testid="renewable-energy"><table className="tbl sm">
          <caption>Selected evidence: {choice.id} · {result.version} · energy in MWh; cash in recorded currency</caption>
          <thead><tr><th scope="col">Period (end exclusive)</th><th scope="col">Generation</th><th scope="col">Curtailed energy</th><th scope="col">Contracted energy</th><th scope="col">Signed settlement</th><th scope="col">Negative-price payment</th></tr></thead>
          <tbody>{result.energy.map(row => <tr key={row.id}><th scope="row">{row.id}–{row.end}<p className="xs mu">{row.included ? "Included in financing" : "Physical scenario only · financing stopped"}</p></th><td>{row.generation}</td><td>{row.curtailed}</td><td>{row.contracted}</td><td>{row.cash}</td><td>{row.negativePayment}</td></tr>)}</tbody>
        </table></div>
        {result.version === "renewable-1.1.0" ? <p className="sm" data-testid="renewable-components-unavailable">Merchant and contract cash are not returned separately by this version. Its signed blended electricity settlement is shown above; negative cash remains a payment.</p> : <>
          <p className="sm">Separate PPA/project adapter · merged #706. Exact market, contract and merchant-residual components add before the recorded period rounding; they are not renewable-1.1.0 cash fields.</p>
          {result.energy.map(row => <dl className="kvs sm" key={row.id} data-testid="renewable-ppa-components"><dt>Settlement period</dt><dd>{row.id}</dd><dt>Market cash</dt><dd>{row.market}</dd><dt>Contract settlement</dt><dd>{row.contract}</dd><dt>Merchant residual</dt><dd>{row.residual}</dd></dl>)}
        </>}
      </section>
      <section className="card col" aria-labelledby="renewable-finance-heading">
        <h3 id="renewable-finance-heading">Reported financing and coverage</h3>
        <p className="sm">Amounts due, paid and unpaid are distinct. A reported construction ratio is not a tested operating covenant. Default or terminal status above governs the whole result.</p>
        <div className={styles.periods}>{result.financing.map(row => <section key={row.id} className={"col "+styles.period} aria-label={`Financing ${row.id}`}>
          <h4>{row.id}–{row.end} · {row.phase}</h4>
          <dl className="kvs sm"><dt>Cash available for debt service</dt><dd>{row.cfads}</dd><dt>Debt service due</dt><dd>{row.debtDue}</dd><dt>DSCR</dt><dd>{row.dscr}</dd><dt>Covenant state</dt><dd>{row.covenant}</dd><dt>Interest due</dt><dd>{row.interestDue}</dd><dt>Interest paid</dt><dd>{row.interestPaid}</dd><dt>Interest unpaid</dt><dd data-testid="renewable-unpaid-interest">{row.unpaidInterest}</dd><dt>Fees due / paid / unpaid</dt><dd>{row.feesDue} / {row.feesPaid} / {row.unpaidFees}</dd><dt>Funding shortfall</dt><dd>{row.shortfall}</dd><dt>Closing cash</dt><dd>{row.closing}</dd></dl>
        </section>)}</div>
      </section>
      <details className={"card "+styles.identity}><summary>Selected evidence identity and limits</summary><dl className="kvs xs"><dt>Case</dt><dd>{choice.id}</dd><dt>Model version</dt><dd>{result.version}</dd><dt>Display artifact SHA-256</dt><dd><code>{choice.sha256}</code></dd><dt>Source</dt><dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${ready.record.source.revision}/${ready.record.source.path}`}>{ready.record.source.path}</a></dd><dt>Source revision</dt><dd><code>{ready.record.source.revision}</code></dd><dt>Recorded execution source</dt><dd><code>{ready.record.executionSourceRevision}</code></dd><dt>Source SHA-256</dt><dd><code>{ready.record.source.sha256}</code></dd><dt>Currency precision</dt><dd>{ready.record.output.currency}, {ready.record.output.minorDigits} decimal places. Exact integer minor units; no currency conversion.</dd></dl><p className="sm">Byte integrity is checked against this build’s public fixture manifest, not current project authorization or a production run receipt. #548’s worked cases and #706’s separate reference are not the original renewable-1.0.0 experiment population. Resource probabilities, calibrated weather/price behavior, contract/legal approval and authorized execution remain unavailable.</p></details>
    </section>}
  </div>;
}
