import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { FactorContributions } from "@/components/m8/factor-contributions";
import data from "@/lib/m8/factor-contributions.json";
export const metadata={title:"Factor contribution evidence — GeFi"};
export default function FactorReference(){
  return <Shell active="eval" crumbs={["Evaluation","Factor contribution evidence"]}>
    <div className="ph"><div><h1>Factor contribution evidence</h1><p>Inspect why a recorded name received its score and rank.</p></div><Link href="/evaluation/evidence">Back to evaluation evidence</Link></div>
    <FactorContributions/>
    <section className="col" aria-label="Separate archived walk-forward context" style={{gap:12,minWidth:0,marginTop:24}}>
      <h2>Separate archived #801 walk-forward study</h2>
      <p>These synthetic study outcomes are not computed from the selected reference case. Their original evidence remains unchanged.</p>
      {data.studies.map(s=><details key={s.stage}><summary>{s.stage} · {s.status} · {s.windows} windows</summary>
        <p>{s.attribution}</p><p className="xs">{s.source.path} · SHA-256 <code>{s.source.sha256}</code></p>
        <p className="xs">Source revision <code>{s.sourceRevision}</code> · registration <code>{s.protocolCommit}</code></p>
        {s.metrics.map(m=><p key={m.id} className="sm">{m.id}: {String(m.value)} {m.unit}; n={m.denominator}; interval {m.interval?m.interval.join(" to "):"not applicable"}</p>)}
        <ul className="xs">{s.limitations.map(l=><li key={l}>{l}</li>)}</ul>
      </details>)}
    </section>
  </Shell>;
}
