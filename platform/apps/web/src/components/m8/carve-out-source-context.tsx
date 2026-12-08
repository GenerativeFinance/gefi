import Link from "next/link";
import { StatePanel } from "./state-panel";
import { formatMinor } from "@/lib/m8/report-format";
import { carveOutReviewHref, readCarveOutReviewContext } from "@/lib/m8/carve-out-review-context";
import type { readCarveOutCase } from "@/lib/m8/carve-out-reference";
export function CarveOutSourceContext({view,receipt,line,comparison}:{view:NonNullable<ReturnType<typeof readCarveOutCase>>;receipt?:string|string[];line?:string|string[];comparison?:string|string[]}){
  const context=readCarveOutReviewContext(view,receipt,line);
  if(context.state==="unavailable")return <StatePanel title="Retained source context unavailable" tone="warning" action={{href:carveOutReviewHref(view,comparison),label:"Return to the selected case"}}>{context.reason}</StatePanel>;
  const money=(value:string)=>`${value} minor units (${formatMinor(value,view.result.minorDigits,view.result.currency)})`;
  return <section className="col" aria-label="Retained Carve-Out source context" style={{gap:12,minWidth:0}}>
    <h3 id="carve-source-context" tabIndex={-1}>Source context · {view.id}</h3>
    <p>Read-only public synthetic evidence for this exact retained result. No line mapping, financial recalculation, evidence renewal or approval occurs here.</p>
    {context.unmappedLines.length>0&&<StatePanel title="Source mapping needs review" tone="warning">The recorded result remains blocked. Determine the perimeter from the source before requesting an authorized new calculation; reading this context does not resolve the line.</StatePanel>}
    <div className="tw" role="region" aria-label="Source ledger lines" tabIndex={0}><table className="tbl sm"><caption>Original retained input · {view.id}</caption>
      <thead><tr><th scope="col">Line</th><th scope="col">Kind</th><th scope="col">Recorded perimeter</th><th scope="col">Amount</th></tr></thead>
      <tbody>{context.lines.map(x=><tr key={x.id}><th scope="row">{x.id}</th><td>{x.kind}</td><td>{x.perimeter}</td><td>{money(x.amountMinor)}</td></tr>)}</tbody></table></div>
    <h4>Evidence validity · unavailable</h4><p>The retained record supplies no dated evidence-expiry or current-validity declaration. Its archived values remain inspectable; current suitability cannot be established here.</p>
    {context.expiredTransition&&<section aria-label="Expired transition term"><h4>Transition term ended before the forecast</h4>
      <p>The supplied term ends {context.transitionEndExclusive} (exclusive). The retained zero transition fee follows that contract timing; it does not mean the source evidence has expired or that open diligence is resolved.</p></section>}
    <section aria-label="Source dependencies"><h4>Open source dependencies</h4>{context.dependencies.length?context.dependencies.map(d=><p key={d.id}><code>{d.id}</code> · {d.kind} · {d.status}</p>):<p>None recorded; this is not an approval.</p>}</section>
    <p><a href={context.originalSource.href}>Inspect the frozen source receipt</a> · input pointer <code>{context.originalSource.inputPointer}</code> · output pointer <code>{context.originalSource.outputPointer}</code>.</p>
    {context.workedSource&&<p>The expiry replay retains a separate <a href={`https://github.com/GenerativeFinance/gefi/blob/${context.workedSource.revision}/${context.workedSource.definition}`}>change specification</a> and <a href={`https://github.com/GenerativeFinance/gefi/blob/${context.workedSource.revision}/${context.workedSource.observation}`}>observed output</a>; its input is the frozen reference plus that stated change.</p>}
    <details style={{overflowWrap:"anywhere"}}><summary>Retained result identity</summary><p>Case {context.identity.caseId}; model {context.identity.modelVersion}.</p>
      <p>Input SHA-256 <code>{context.identity.inputSha256}</code></p><p>Output SHA-256 <code>{context.identity.outputSha256}</code></p><p>Selection SHA-256 <code>{context.identity.selectionSha256}</code> (case, version, input and output; not authorization).</p></details>
    <Link className="btn p" href={carveOutReviewHref(view,comparison)}>Return to this retained result</Link>
  </section>;
}
