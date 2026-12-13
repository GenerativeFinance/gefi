'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import manifest from '@/lib/m8/infrastructure-lifecycle-manifest.json';
import { decodeLifecycle, lifecycleAt, lifecycleMoney, lifecycleRows, type LifecycleBundle } from '@/lib/m8/infrastructure-lifecycle';

const names: Record<string, string> = { reference: 'Original capped concession', 'major-maintenance': 'Major maintenance', 'early-termination': 'Early termination', 'default-before-handback': 'Default before handback', 'zero-final-use': 'Zero final-year use' };
const statuses = { outside_effective_horizon: 'Outside effective horizon · no financial observation', included_not_payment_confirmation: 'Included in processed period · payment not established', scheduled_only_after_financing_stop: 'Scheduled only · financing stopped before this period' };
export function InfrastructureLifecycle() {
  const [loaded, setLoaded] = useState<LifecycleBundle | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState('reference');
  const [when, setWhen] = useState('2028-12-31');
  useEffect(() => {
    const controller = new AbortController();
    setLoaded(null); setError('');
    void (async () => {
      try {
        const response = await fetch('/infrastructure-lifecycle-reference.json', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Recorded lifecycle reference is unavailable.');
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > 1_000_000) throw new Error('Reference exceeds its declared size limit.');
        const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
        if (sha !== manifest.assetSha256) throw new Error('Reference bytes do not match this revision.');
        const data = decodeLifecycle(new TextDecoder().decode(bytes));
        if (data.originalStudy.sha256 !== manifest.originalStudySha256 || data.modelSourceRevision !== manifest.modelSourceRevision) throw new Error('Reference identity mismatch.');
        if (!controller.signal.aborted) setLoaded(data);
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Reference unavailable.'); }
    })();
    return () => controller.abort();
  }, [retry]);
  const item = loaded?.cases.find(c => c.id === selected);
  let probe = 'Choose a valid ISO date.';
  if (item && when) { try { probe = lifecycleAt(item, when).replaceAll('_', ' '); } catch { /* invalid date stays explicit */ } }
  return <section className="card col" style={{ minWidth: 0 }}>
    <p className="sm">This readback shows supplied period maintenance and end-of-life cash obligations. It establishes neither legal accrual/provision timing nor payment to a contractor. No model execution or financial approval happens here.</p>
    <p className="sm">The original frozen reference is separate from four development conformance cases. Original experiment outcomes are preserved. Tariff timing, covenant calculations and scenario reconciliation are unchanged.</p>
    {!loaded && !error && <p role="status">Loading exact recorded reference…</p>}
    {error && <div role="alert" className="st err col"><p>{error} Values are withheld.</p><button className="btn" type="button" onClick={() => setRetry(x => x + 1)}>Retry lifecycle reference</button></div>}
    {loaded && <>
      <label className="col sm">Recorded lifecycle case<select className="btn" value={selected} onChange={e => setSelected(e.target.value)}>{loaded.cases.map(c => <option key={c.id} value={c.id}>{names[c.id] ?? c.id}</option>)}</select></label>
      {item ? <>
        <h2 className="b" id="lifecycle-selected">{names[item.id] ?? item.id}</h2>
        <p className="sm" role="status">Case {item.id} · {item.origin.replaceAll('_', ' ')} · producer {item.output.modelVersion} · output {item.output.computationStatus}. Per-execution experiment status: {item.output.experimentStatus}.</p>
        <dl className="kvs sm"><dt>Completion assumption</dt><dd>{item.input.completionDate}</dd><dt>Original concession end (exclusive)</dt><dd>{item.input.concessionEndExclusive}</dd><dt>Early termination assumption</dt><dd>{item.input.terminationDate ?? 'None supplied'}</dd><dt>Effective end / terminal cash boundary</dt><dd>{item.input.terminationDate ?? item.input.concessionEndExclusive}</dd><dt>Handback obligation</dt><dd>{lifecycleMoney(item.input.handbackCostMinor)}</dd><dt>Termination compensation</dt><dd>{lifecycleMoney(item.input.terminationCompensationMinor)}</dd><dt>Price basis</dt><dd>Nominal supplied tariff path; no inferred escalation.</dd><dt>Money / quantity</dt><dd>USD, 2 minor digits. All table amounts are currency, not trips or tariffs.</dd></dl>
        <p className="sm">Maintenance is supplied for each period, not on a dated work order. Handback is added once to maintenance at the effective end, including early termination. A processed financial period includes the cost in the cash model; it does not establish that the obligation was paid. The operating timeline alone is a schedule.</p>
        <div className="tw" role="region" aria-label="Maintenance and terminal obligation recognition" tabIndex={0}><table className="tbl sm" style={{ minWidth: 820 }}><caption>{item.id} · maintenance and handback in USD · dates ISO 8601</caption><thead><tr><th scope="col">Source period</th><th scope="col">Supplied maintenance</th><th scope="col">Scheduled handback</th><th scope="col">Combined input</th><th scope="col">Included in financial period</th><th scope="col">Recognition scope</th></tr></thead><tbody>{lifecycleRows(item).map(row => <tr key={row.startDate}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)", minWidth: 170 }}>{row.startDate} to {row.endExclusive}<br />{row.terminalEvent?.replaceAll('_', ' ')}</th><td>{lifecycleMoney(row.maintenanceMinor)}</td><td>{lifecycleMoney(row.handbackMinor)}</td><td>{lifecycleMoney(row.composedMinor)}</td><td>{lifecycleMoney(row.includedMinor)}</td><td>{statuses[row.recognition]}</td></tr>)}</tbody></table></div>
        <label className="col sm">Period-start date to inspect<input className="inp" type="date" value={when} onChange={e => setWhen(e.target.value)} /></label><p className="sm" data-testid="date-scope">{when || 'No date'}: {probe}. A date at the exclusive end is outside the modeled period; terminal cash at that boundary belongs to the preceding included period.</p>
        <details><summary>Selected source paths and receipt identity</summary><div className="col sm" style={{ overflowWrap: 'anywhere' }}><p>Case identifier: <code>{item.id}</code>. JSON paths below are relative to that case object in the downloaded reference.</p><ul>{lifecycleRows(item).map(row => <li key={row.startDate}><code>{row.inputPointer}</code>: {row.maintenanceMinor}; terminal source <code>{row.handbackPointer}</code>: {item.input.handbackCostMinor}. Scope: {statuses[row.recognition]}.</li>)}</ul><p>Downloaded reference SHA-256: <code>{manifest.assetSha256}</code></p><p>Original study receipt SHA-256: <code>{loaded.originalStudy.sha256}</code>; original scope {loaded.originalStudy.scope}; reference checks {loaded.originalStudy.status}; archived per-execution experiment {loaded.originalStudy.experimentStatus}.</p><p>Numerical source revision: <code>{loaded.modelSourceRevision}</code></p><p><a href={`https://github.com/GenerativeFinance/gefi/blob/${loaded.modelSourceRevision}/platform/${loaded.originalStudy.path}`}>Inspect unchanged original study receipt</a></p><p>Repository byte identity is checked against this web build; it is not a signature, tenant run receipt or activation approval.</p><pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(loaded.sourceSha256, null, 2)}</pre></div></details>
      </> : <p role="alert">Selected case unavailable.</p>}
    </>}
    <p className="sm">Authorized project execution and durable run receipt retrieval are unavailable here. Approved concession/termination terms, accounting policy, model declaration and service activation remain required. These synthetic cases measure mechanics, not future traffic or investment utility.</p>
    <Link className="btn" href="/evaluation">Back to evaluation</Link>
  </section>;
}
