import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from 'next/form';
import Link from 'next/link';
import { readAllocationComparison, carveAllocationPairs } from '@/lib/m8/carve-out-allocation-comparison';
import { formatMinor } from '@/lib/m8/report-format';
import { StatePanel } from '@/components/m8/state-panel';
import identity from '@/lib/m8/carve-out-allocation-manifest.json';

export function CarveOutAllocationComparison({comparison,observation,route}:{comparison?:string|string[];observation?:string|string[];route:string}) {
  const result=readAllocationComparison(comparison);
  return <section className="card col" aria-label="Same-source allocation policy comparison" style={{minWidth:0}}>
    <h3 id="allocation-comparison" tabIndex={-1}>Compare allocation policies on one source</h3>
    <p>Public synthetic readback. Both policies use the identical pinned ledger, history, shared-pool cost, forecast and diligence. Only the historical allocation basis and drivers change. These are fixture policy revisions, not approved project policies or a newly executed tenant result.</p>
    <Form action={route+'#allocation-comparison'} className="row">
      <input type="hidden" name="profile" value="carve-out-reference" />
      {typeof observation==='string'&&<input type="hidden" name="observation" value={observation} />}
      <label className="col">Allocation comparison source<select className="btn" name="comparison" defaultValue={result.kind==='ready'?result.value.id:''} required>{result.kind!=='ready'&&<option value="" disabled>Select a recorded comparison</option>}{carveAllocationPairs.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <button className="btn p">Compare recorded policies</button>
      <FieldsFollowPage values={{ comparison: result.kind === 'ready' ? result.value.id : '' }} />
    </Form>
    {result.kind==='unavailable'?<StatePanel title="Allocation comparison unavailable" tone="warning">{result.message}. Select a recorded source to recover; no comparison amounts are shown.</StatePanel>:<ComparisonValues value={result.value} />}
    <p>Current authorized execution/readback requires the separate #704 integration and an approved activation. This reference never substitutes for an unavailable project result. Legal and accounting completeness, monthly accrual/working-capital relationships and actual allocation-policy approval remain separate gates.</p>
    <Link className="btn" href={{pathname:route,query:{profile:'carve-out-reference'}}}>Reset recorded comparison</Link>
  </section>;
}
function ComparisonValues({value}:{value:Extract<ReturnType<typeof readAllocationComparison>,{kind:'ready'}>['value']}) {
  const [left,right]=value.policies;
  const money=(x:string|null|undefined)=>x===null||x===undefined?'Unavailable · no financial observation':formatMinor(x,value.source.separation.minorDigits,value.source.separation.currency);
  const rows=[
    ['Reported contribution',left.output.columns?.reportedHistory.directContributionMinor,right.output.columns?.reportedHistory.directContributionMinor],
    ['Historical shared costs allocated to segment',left.output.columns?.allocatedHistory.allocatedSharedCostMinor,right.output.columns?.allocatedHistory.allocatedSharedCostMinor],
    ['Historical contribution after allocation',left.output.columns?.allocatedHistory.allocatedContributionMinor,right.output.columns?.allocatedHistory.allocatedContributionMinor],
  ];
  return <>
    <p role="status">Comparison {value.id} · model {value.report.modelVersion} · {value.source.separation.currency}, {value.source.separation.minorDigits} minor digits · recorded output statuses {left.output.computationStatus} / {right.output.computationStatus}.</p>
    <div className="tw" role="region" aria-label="Allocation outcomes by fixture policy revision" tabIndex={0}><table className="tbl sm" style={{minWidth:760}}><caption>{value.id} · historical allocation comparison, not a standalone forecast change</caption><thead><tr><th scope="col">Recorded field</th>{value.policies.map(p=><th scope="col" key={p.id}>{p.id} · <code>{p.revision}</code></th>)}</tr></thead><tbody>
      <tr><th scope="row">Historical pool drivers · parent / segment</th>{value.policies.map(p=><td key={p.id}>{p.input.separation.pools.map(pool=><p key={pool.id}>{pool.id}: {pool.parentDriver} / {pool.spinDriver} ({p.id==='revenue'?'USD minor-unit revenue':'supplied usage counts'})</p>)}</td>)}</tr>
      {rows.map(([label,a,b])=><tr key={label}><th scope="row">{label}</th><td>{money(a)}</td><td>{money(b)}</td></tr>)}
    </tbody></table></div>
    <p className="sm">Usage minus revenue · allocated contribution change: <strong>{money(value.allocatedContributionChangeMinor)}</strong>.</p>
    <div className="tw" role="region" aria-label="Stranded cost and standalone cash comparison" tabIndex={0}><table className="tbl sm" style={{minWidth:760}}><caption>{value.id} · separately supplied forecast costs · currency amounts</caption><thead><tr><th scope="col">Period end (exclusive)</th><th scope="col">Revenue policy stranded</th><th scope="col">Usage policy stranded</th><th scope="col">Usage − revenue stranded</th><th scope="col">Revenue policy standalone cash</th><th scope="col">Usage policy standalone cash</th></tr></thead><tbody>{value.periods.map(p=><tr key={p.endExclusive}><th scope="row">{p.endExclusive}</th><td>{money(p.strandedLeftMinor)}</td><td>{money(p.strandedRightMinor)}</td><td>{money(p.strandedChangeMinor)}</td><td>{money(p.cashLeftMinor)}</td><td>{money(p.cashRightMinor)}</td></tr>)}</tbody></table></div>
    <p>Stranded costs are an explicit subset of the parent’s forecast retained pool cost. A zero delta here means the same supplied forecast was retained; the historical allocation policy does not recompute stranded costs or establish a causal effect on future cash. Unavailable comparisons do not mean zero.</p>
    <section className="col" aria-label="Unresolved source items for both policies"><h4>Unresolved source items · both policies</h4><p>Unmapped ledger IDs: {left.output.unmappedLedgerIds.join(', ')||'None recorded'}. Open dependency IDs: {left.output.unresolvedDependencyIds.join(', ')||'None recorded'}.</p><ul>{value.source.ledgerLines.filter(x=>x.perimeter==='unmapped').map(x=><li key={x.id}><code>{x.id}</code> · {x.kind} · {money(x.amountMinor)} · unmapped ledger line · financial columns blocked under both policies</li>)}{value.source.dependencies.filter(x=>x.status==='unresolved').map(x=><li key={x.id}><code>{x.id}</code> · {x.kind} · unresolved under both policies</li>)}</ul><p>No policy change resolves these items or grants transaction approval.</p></section>
    <details><summary>Comparison source and policy revision identities</summary><div className="col sm" style={{overflowWrap:'anywhere'}}><p>Comparison source input artifact SHA-256: <code>{value.pairSourceSha256}</code></p><p>Recorded comparison artifact SHA-256: <code>{identity.artifactSha256}</code></p><p>Fixture policy specification SHA-256: <code>{value.report.fixturePolicySpecSha256}</code></p><p>Original frozen study receipt SHA-256: <code>{value.report.originalStudySha256}</code>; numerical source main <code>{value.report.modelSourceRevision}</code>.</p>{value.policies.map(p=><p key={p.id}><code>{p.revision}</code> · input SHA-256 <code>{p.inputSha256}</code> · output SHA-256 <code>{p.outputSha256}</code></p>)}<p>Input/output UTF-8 artifact digests and same-source differences are checked by the reader. Full report/spec identities are pinned by build tests. There is no independently approved business-policy revision field in the existing numerical input; these versioned public fixture labels establish no such approval or shared tenant receipt.</p></div></details>
  </>;
}
