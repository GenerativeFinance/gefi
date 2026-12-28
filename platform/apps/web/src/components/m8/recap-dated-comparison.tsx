import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from 'next/form';
import Link from 'next/link';
import { readRecapDated, formatMinor, formatRatio } from '@/lib/m8/recap-dated';
import { StatePanel } from '@/components/m8/state-panel';
const route='/evaluation/recapitalization-reference';
const choices=[['recorded-base','Recorded base refinance'],['maturity-at-horizon','Maturity at forecast boundary'],['maturity-beyond-horizon','Maturity moved beyond forecast'],['undefined-ratio','Nonpositive EBITDA · ratio unavailable']];
export function RecapDatedComparison({scenario}:{scenario:string|string[]|undefined}){
 const result=readRecapDated(scenario),v=result.kind==='ready'?result.value:null;
 const current=choices.findIndex(x=>x[0]===v?.id);
 return <section className="col" aria-label="Dated recapitalization comparison">
  <StatePanel title="Public synthetic reference · authorized project run unavailable" tone="warning">These recorded outputs use supplied fixture terms. Opening this page does not execute or approve a financing. Approved lender definitions, scoped data and durable project receipts remain required.</StatePanel>
  <Form className="card row" action={route+'#comparison'}>
   <label className="col">Retained financing scenario<select className="btn" name="scenario" defaultValue={v?.id??''} required>{!v&&<option value="" disabled>Select a retained scenario</option>}{choices.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <button className="btn p">Read dated comparison</button>
   <FieldsFollowPage values={{ scenario: v?.id ?? '' }} />
  </Form>
  {v ? <>
   <div className="row" aria-label="Adjacent scenarios">{current>0&&<Link className="btn" href={route+'?scenario='+choices[current-1][0]+'#comparison'}>Previous scenario</Link>}{current<choices.length-1&&<Link className="btn" href={route+'?scenario='+choices[current+1][0]+'#comparison'}>Next scenario</Link>}</div>
   <section className="card col" id="comparison" aria-labelledby="recap-heading">
    <h2 id="recap-heading" tabIndex={-1}>{v.label}</h2>
    <p>Closing date <time dateTime={v.input.closingDate}>{v.input.closingDate}</time> · forecast accrual <time>{v.startDate}</time> to <time>{v.endDate}</time> exclusive. Service at the end boundary is included. Before means immediately before closing; after means at closing.</p>
    <p>All currency amounts are USD (2 decimal places; source uses integer minor units). Ratios retain exact fractions and are multiples of the supplied EBITDA. No foreign exchange conversion.</p>
    <div className="tw" tabIndex={0} role="region" aria-label="Closing debt cash and supplied headroom">
     <table className="tbl" style={{minWidth:660}}><caption>Before / after at {v.input.closingDate} · {v.label}</caption><thead><tr><th scope="col">Metric / basis</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>
      <tr><th scope="row">Principal</th><td>{formatMinor(v.output.oldPrincipalMinor)}</td><td>{formatMinor(v.output.newPrincipalMinor)}</td></tr>
      <tr><th scope="row">Cash at closing</th><td>{formatMinor(v.input.openingCashMinor)}</td><td>{formatMinor(v.output.retainedCashMinor)}</td></tr>
      <tr><th scope="row">Cash above supplied reserve</th><td>Unavailable · old reserve terms absent</td><td>{formatMinor(v.afterCashAboveReserve)}</td></tr>
      <tr><th scope="row">Additional borrowing available</th><td>Unavailable · old draw terms absent</td><td>{v.input.proposedDebt.facilities.every(f=>f.drawPolicy==='none')?'No additional draws permitted':'Unavailable · further draw-policy review required'}</td></tr>
      <tr><th scope="row">Supplied net debt / EBITDA</th><td>{formatRatio(v.beforeLeverage)}</td><td>{formatRatio(v.output.netLeverage)}</td></tr>
      <tr><th scope="row">Distance below supplied leverage cap · ratio points</th><td>{formatRatio(v.beforeHeadroom)}</td><td>{formatRatio(v.output.suppliedCovenantHeadroom)}</td></tr>
      <tr><th scope="row">Contractual covenant compliance</th><td>Unassessed · approved definitions unavailable</td><td>Unassessed · approved definitions unavailable</td></tr>
     </tbody></table>
    </div>
    <p>Same supplied EBITDA {formatMinor(v.input.covenantEbitdaMinor)} and cap {v.input.maxNetLeveragePpm} parts per million apply to both closing columns. Negative or missing definitions cannot be interpreted as a covenant pass. This is supplied net debt / EBITDA arithmetic, not a legal or lender determination.</p>
   </section>
   <section className="card col" aria-labelledby="recap-maturities"><h2 id="recap-maturities">Debt maturities and retained obligations</h2>
    <div className="tw" tabIndex={0} role="region" aria-label="Dated debt maturity ladder"><table className="tbl" style={{minWidth:750}}><caption>Original principal at closing and remaining principal at {v.endDate}</caption><thead><tr><th scope="col">Structure / facility</th><th scope="col">Maturity</th><th scope="col">Principal at closing</th><th scope="col">Remaining at forecast end</th><th scope="col">Timing / source</th></tr></thead><tbody>
     {v.maturities.map(f=><tr key={f.phase+f.id}><th scope="row">{f.phase} · {f.id}</th><td>{f.date??'Unavailable · term not supplied'}</td><td>{formatMinor(f.principal)}</td><td>{f.remaining===null?'Not simulated as a continuing facility · payoff in closing bridge':formatMinor(f.remaining)}</td><td>{f.phase.startsWith('Before')?'Retired in proposed closing; maturity is review metadata':f.date&&f.date>v.endDate?'Beyond forecast · obligation retained':f.date===v.endDate?'Due at forecast boundary':'Within forecast'}<br/><span className="xs mu">{f.source}</span></td></tr>)}
    </tbody></table></div>
    {v.end&&<p data-testid="forecast-end">Forecast-end cash {formatMinor(v.end.closingCashMinor)} at {v.end.endExclusive}. Funding shortfall in the last simulated period {formatMinor(v.end.fundingShortfallMinor)}. This cash is not closing-date headroom.</p>}
    <p>Moving maturity from 2027-01-01 to 2030-01-01 changes forecast-end cash from USD 0.35 to USD 2.35 in the paired 250-minor-unit operating-cash cases. Remaining debt changes from USD 0.00 to USD 2.00. Cash less principal stays USD 0.35; the later liability is not forgiven. No post-horizon interest, refinancing feasibility or terminal valuation is modeled.</p>
   </section>
   <section className="card col"><h2>Closing sources and uses</h2><p>Producer status: <code>{v.output.computationStatus}</code>. Sources {formatMinor(v.output.sourcesMinor)} = old payoff {formatMinor(v.output.payoffMinor)} + transaction fees {formatMinor(v.output.transactionFeesMinor)} + distribution {formatMinor(v.output.distributionMinor)} + retained cash {formatMinor(v.output.retainedCashMinor)}. Closing residual {formatMinor(v.output.closingResidualMinor)}; funding gap {formatMinor(v.output.fundingGapMinor)}. Distribution is financing proceeds, not operating earnings or economic value created.</p></section>
   <section className="card col" aria-labelledby="recap-limits"><h2 id="recap-limits">Terms limiting comparability</h2><ul>{v.plan.unresolvedTerms.map(t=><li key={t}>{t}</li>)}</ul><p>The existing rate/sweep scenario engine and historical experiment are unchanged. These fixed comparisons establish arithmetic and display mechanics, not empirical performance, ratings or financing approval.</p></section>
   <details className="card" key={v.id}><summary>Retained inputs, outputs and source identity</summary><dl className="kvs" style={{overflowWrap:'anywhere'}}>
    <dt>Selected scenario</dt><dd>{v.id}</dd><dt>Model version</dt><dd>{v.output.modelVersion}</dd><dt>Source revision</dt><dd><code>{v.report.sourceRevision}</code></dd><dt>Protocol SHA-256</dt><dd><code>{v.report.protocol.sha256}</code></dd><dt>Input SHA-256</dt><dd><code>{v.record.input.sha256}</code></dd><dt>Output SHA-256</dt><dd><code>{v.record.output.sha256}</code></dd><dt>Original #716 receipt SHA-256</dt><dd><code>{v.report.ownerReceiptSha256}</code></dd><dt>Historical reference-study SHA-256</dt><dd><code>{v.report.historicalStudySha256}</code></dd><dt>Comparison artifact SHA-256</dt><dd><code>{v.manifest.artifactSha256}</code></dd>
    </dl><p>The public archive contains all four named cases. Use selected scenario {v.id} and its input/output digests; this file is not a tenant result receipt.</p><a className="btn" href={v.manifest.href} download="gf-m27-dated-comparison-v1.json">Download public comparison archive</a>
    <details><summary>Selected input JSON</summary><pre className="wrap-json">{v.record.input.json}</pre></details><details><summary>Selected output JSON</summary><pre className="wrap-json">{v.record.output.json}</pre></details>
   </details>
  </> : <StatePanel title="Recapitalization comparison unavailable" tone="warning" action={{href:route,label:'Reset to recorded base'}}>{result.kind==='unavailable'?result.message:''}. No retained amounts are displayed for an unknown or ambiguous scenario.</StatePanel>}
  <Link className="btn" href="/evaluation">Back to Evaluation</Link>
 </section>;
}
