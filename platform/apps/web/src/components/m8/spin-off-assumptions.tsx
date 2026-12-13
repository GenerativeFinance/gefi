import { formatMinor } from "@/lib/m8/report-format";
import type { SpinOffAssumptionRead } from "@/lib/m8/spin-off-assumptions";
export function SpinOffAssumptions({read}:{read:SpinOffAssumptionRead}){
  if(read.state==="unavailable")return <section className="card col" id="spin-off-assumptions"><h3>Spin-Off assumption evidence unavailable</h3><p role="status">{read.reason}</p><a href="/evaluation/evidence#spin-off-assumptions">Reload retained evidence</a></section>;
  const p=read.data,m=(s:string)=>`${s} minor units (${formatMinor(s,p.minorDigits,p.currency)})`;
  const link=(key:keyof typeof p.sources)=>`https://github.com/GenerativeFinance/gefi/blob/${p.sources[key].revision}/${p.sources[key].path}`;
  return <section className="card col" id="spin-off-assumptions" aria-labelledby="spin-off-assumptions-heading" style={{gap:12,minWidth:0}}>
    <h3 id="spin-off-assumptions-heading">Spin-Off · allocation rises while stranded cost falls</h3>
    <p>Two retained public synthetic records illustrate separate accounting assumptions. This comparison is not a new scenario run, a project result or an approved separation decision.</p>
    <div className="tw" role="region" aria-label="Spin-Off opposing assumptions comparison" tabIndex={0}>
      <table className="tbl sm"><caption>Exact USD minor units, with 2 decimal digits</caption><thead><tr><th scope="col">Measure</th><th scope="col">Usage reference</th><th scope="col">Cost-release scenario</th></tr></thead>
        <tbody>{([
          ["Parent historical allocation","parentAllocationMinor"],["Stranded within Parent forecast cost","parentStrandedMinor"],
          ["Parent forecast pool cost","parentCostMinor"],["Eliminated forecast pool cost","eliminatedMinor"],
          ["Parent closing cash","parentCashMinor"],["SpinCo closing cash","spinCashMinor"],["Combined closing cash","combinedCashMinor"],
        ] as const).map(([label,key])=><tr key={key}><th scope="row">{label}</th><td>{m(p.before.facts[key])}</td><td>{m(p.after.facts[key])}</td></tr>)}</tbody>
      </table>
    </div>
    <p>Parent allocation increases by {m(read.delta.parentAllocationMinor)} while stranded cost falls by {m((-BigInt(read.delta.parentStrandedMinor)).toString())}.
      Read the <a href="#spin-off-allocation-assumption">historical allocation assumption</a> separately from the <a href="#spin-off-release-assumption">standalone cost-release assumption</a>.</p>
    <h4 id="spin-off-allocation-assumption" tabIndex={-1}>Assumption 1 · historical allocation driver</h4>
    <p><code>pools[0].basis</code> changes from usage weights 1:2 to revenue weights 600:400. The same 100-minor-unit IT pool allocates 33/67 versus 60/40 to Parent/SpinCo.
      The retained revenue reference still closes at 245/115 minor units, just like the usage reference. Allocation alone creates no cash saving.</p>
    <p className="xs"><a href={link("study")}>Retained allocation inputs and outputs</a> · <code>{p.before.allocationPointer}</code> and <code>{p.after.allocationPointer}</code>.</p>
    <h4 id="spin-off-release-assumption" tabIndex={-1}>Assumption 2 · actual standalone cost release</h4>
    <p>The named <code>stranded-cost-released</code> assumption changes <code>parentCostMinor</code> from 70 to 60, <code>eliminatedMinor</code> from 10 to 20,
      and <code>parentStrandedSubsetMinor</code> from 10 to 0. Parent cash rises by {m(read.delta.parentCashMinor)} because its actual modeled cost falls.
      Stranded cost is already a subset of Parent cost; deducting it again would double count.</p>
    <p>The transition fee stays {m(p.transitionFeeMinor)}. SpinCo cash stays {m(p.after.facts.spinCashMinor)}. Combined cash rises from 360 to 370 minor units with a retained zero cash residual.</p>
    <p><strong>Decision to review:</strong> substantiate the explicit cost release, rather than treating a historical allocation change as evidence of future spending. No reviewer approval or activation is recorded here.</p>
    <p className="xs"><a href={link("plan")}>Named release assumption</a> · <code>{p.after.releasePointer}</code>. <a href={link("appendix")}>Unchanged retained release result</a> · <code>{p.after.observedPointer}</code>.</p>
    <details style={{overflowWrap:"anywhere"}}><summary>Result identities and measured scope</summary>
      <p>Before: {p.before.id}. After: {p.after.id}. The latter inherits unchanged revenue-allocation inputs/output from the original reference; the appendix separately records its cost-release cash result.</p>
      <p>Producer {p.producerVersion}. Existing synthetic reference/appendix results are preserved. No transition sensitivity was rescored, no authorized receipt was substituted, and realized costs or forecast accuracy remain unmeasured.</p>
      {Object.entries(p.sources).map(([key,s])=><p key={key}>{key} · <code>{s.revision}</code> · SHA-256 <code>{s.sha256}</code></p>)}
    </details>
  </section>;
}
