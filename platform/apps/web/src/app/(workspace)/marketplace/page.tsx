import { MarketplaceJourney } from "@/components/m8/marketplace-journey";
export const metadata = {"title": "Marketplace \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { MarketplaceEntry } from "@/components/m8/marketplace-entry";
import { SuggestedForYou } from "@/components/m8/suggested-for-you";
import { demoState, firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

/** G07-S02 states the page produces itself; the rest need a service and are labelled demo states. */
const DETAIL_LIVE = ["none", "expired", "draft", "trial", "norun", "notconnected", "withdrawn"];

// Design source: M8 canvas · D11-Marketplace; G07-S01, S02 and S07 (platform/docs/design/g01-g10/g07-marketplace.md)
export default async function MarketplacePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = firstParam(params.state);
  if (firstParam(params.view) === "for-you") {
    return (
      <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Suggested for you"]} role="Analyst">
        <SuggestedForYou key={state} screen={g07Screen("foryou")} defs={g07Definitions("foryou")} requested={state} />
      </Shell>
    );
  }
  const detailDemo = demoState(g07Screen("detail"), firstParam(params.detail), DETAIL_LIVE);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace"]} role="Analyst">
<div className="ph"><div><h1>Demo model discovery</h1><p>One catalogue for everyone: investors, analysts and developers find a model by the question it answers. Inspect fixture objects and prepare unsubmitted local drafts. Real service actions remain unavailable.</p></div></div>
<MarketplaceEntry key={state} screen={g07Screen("market")} requested={state} />
<MarketplaceJourney key={`${state}-${firstParam(params.detail)}`} catalogueState={state === "unavailable" || state === "offline" ? state : ""} detailDemo={detailDemo}/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><h2>Marketplace</h2><p>Find templates and models by what they do and what has been shown about them. Popularity and ratings are not validation.</p></div>
<div className="acts"><a className="btn" href="#pub">Publish a listing</a><span className="btn"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Set preferences (optional)</span></div>
</div>
<div className="call sim"><Icon name="info" size={14} /><span className="sm">Licences are <b>demo records</b>. No price has been approved, and no payments, invoices or refunds are processed.</span></div>

<div className="split">
<aside className="nar" style={{flexBasis: "240px", maxWidth: "260px"}} aria-label="Filters">
<div className="card">
<div className="col sm" style={{gap: "14px"}}>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col"><legend className="sec" style={{marginBottom: "6px"}}>Model / output class</legend><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Deterministic <span className="mono mu2 xs">0</span></label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Predictive <span className="mono mu2 xs">2</span></label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Generative <span className="mono mu2 xs">0</span></label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Grounded narrative <span className="mono mu2 xs">0</span></label></fieldset>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col"><legend className="sec" style={{marginBottom: "6px"}}>Task</legend><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Cash flow / runway</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Credit default prediction</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Factor signals</label></fieldset>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col"><legend className="sec" style={{marginBottom: "6px"}}>Runtime</legend><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Local connector</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Hosted (simulated)</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Federated (simulated)</label></fieldset>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col"><legend className="sec" style={{marginBottom: "6px"}}>Evidence & review</legend><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Has evaluation on named split</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Review approved</label><label className="row mu"><input type="checkbox" disabled /> Proof verified · none available</label></fieldset>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col"><legend className="sec" style={{marginBottom: "6px"}}>Licence</legend><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Research</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" /> Paper / internal use</label></fieldset>
</div>
<p className="xs mu2" style={{marginTop: "12px"}}>Counts reflect the other active filters (6 listings in total). A listing can match several tasks.</p>
</div>
</aside>

<div className="wide">
<div className="row" style={{justifyContent: "space-between"}}><span className="sm"><b>2 results</b> for <span className="tag">Credit default prediction</span> <span  className="xs" role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Clear</span></span><select disabled aria-describedby="prototype-unavailable-note" title="Prototype filter — not connected" className="btn s" aria-label="Sort"><option>Sort: evidence completeness</option></select></div>
<div className="g2">
<article className="card">
<div className="row"><span className="chip or">Predictive</span><span className="chip wa">Listing draft · in review</span><span className="sp"></span><span className="mono xs mu2">LST-0031</span></div>
<h3 style={{fontSize: "16px", marginTop: "10px"}}>SME 12-month default classifier</h3>
<p className="xs mu">Northwind Analytics (demo) · v0.5 · gradient-boosted trees</p>
<dl className="kvs xs" style={{marginTop: "10px"}}><dt>Evaluation</dt><dd>AUC 0.781 · out-of-time Jan–Jun 2025 · n = 12,480</dd><dt>Review</dt><dd>Approved w/ conditions · research & paper</dd><dt>Proof</dt><dd>Not integrated</dd><dt>Runtime</dt><dd>Federated / local (simulated)</dd><dt>Licence</dt><dd>Research · price unavailable; no approved price</dd></dl>
<div className="row" style={{marginTop: "12px"}}><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">View details</span><label className="row xs"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Compare</label></div>
</article>
<article className="card">
<div className="row"><span className="chip or">Predictive</span><span className="chip ok">Published</span><span className="sp"></span><span className="mono xs mu2">LST-0029</span></div>
<h3 style={{fontSize: "16px", marginTop: "10px"}}>SME probability-of-default model</h3>
<p className="xs mu">Orbit Risk Labs (demo) · v2.1 · logistic + scorecard</p>
<dl className="kvs xs" style={{marginTop: "10px"}}><dt>Evaluation</dt><dd>AUC 0.752 · random split 2019–2023 · n = 40,100</dd><dt>Review</dt><dd>Publisher self-review only</dd><dt>Proof</dt><dd>Not integrated</dd><dt>Runtime</dt><dd>Hosted (simulated)</dd><dt>Licence</dt><dd>Paper / internal · price unavailable; no approved price</dd></dl>
<div className="row" style={{marginTop: "12px"}}><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">View details</span><label className="row xs"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="checkbox" defaultChecked /> Compare</label></div>
</article>
</div>

<section className="card" aria-labelledby="h-cmp">
<div className="ch"><h3 id="h-cmp">Compare · same task, different protocols</h3><span className="chip wa"><Icon name="warn" size={11} />Metrics not directly comparable</span></div>
<div className="tw" role="region" tabIndex={0} aria-label="Evaluation comparison of LST-0031 and LST-0029" style={{border: "0"}}><table className="tbl sm"><thead><tr><th></th><th>LST-0031 · v0.5</th><th>LST-0029 · v2.1</th></tr></thead><tbody>
<tr><td className="mu">Test protocol</td><td>Out-of-time, 6 months</td><td>Random 20% holdout</td></tr>
<tr><td className="mu">Test period</td><td>Jan–Jun 2025</td><td>2019–2023 pooled</td></tr>
<tr><td className="mu">AUC</td><td className="mono">0.781 (0.769–0.793)</td><td className="mono">0.752 (CI not reported)</td></tr>
<tr><td className="mu">Calibration</td><td>Decile table</td><td className="mono">—</td></tr>
<tr><td className="mu">Independent review</td><td>Yes · REV-0058</td><td>No</td></tr>
<tr><td className="mu">Limitations stated</td><td>Fairness not evaluated</td><td>None stated</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>A random split usually overstates performance vs out-of-time testing. Run both on EVAL protocol P-OOT-6 to compare fairly.</p>
</section>
</div>
</div>

<div className="split">
<section className="card wide" aria-labelledby="h-lic">
<div className="ch"><h3 id="h-lic">Licence review · LST-0029 · paper / internal</h3><ol className="steps" style={{listStyle: "none", margin: "0", padding: "0"}} aria-label="Licence steps"><li className="stp done"><b>1</b>Scope</li><li className="stp on" aria-current="step"><b>2</b>Review terms</li><li className="stp"><b>3</b>Demo licence</li><li className="stp"><b>4</b>Open in paper workspace</li></ol></div>
<dl className="kvs sm"><dt>Scope</dt><dd>SME Credit Pilot · up to 10,000 scores / month</dd><dt>Billing</dt><dd>Unavailable; no approved price or term, so no renewal, tax or charge applies</dd><dt>Cancellation</dt><dd>No paid period exists, so there is nothing to cancel</dd><dt>Deployment</dt><dd>Paper only. Live use not permitted by licence or platform.</dd><dt>Data</dt><dd>Runs on your hosted inputs; publisher sees aggregate usage counts only</dd></dl>
<div className="row" style={{marginTop: "12px"}}><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button">Create demo licence</button><span className="xs mu2">No charge is made. Receipt will say “Simulated”.</span></div>
<div className="row" style={{marginTop: "12px"}}><span className="chip ol">Trial</span><span className="chip ok">Active</span><span className="chip wa">Paused</span><span className="chip">Canceled · ends at period end</span><span className="chip bad">Expired</span></div>
</section>
<section className="card nar" id="pub" aria-labelledby="h-pub">
<div className="ch"><h3 id="h-pub">Publish · LST-0031</h3></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Approved version v0.5 selected</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Evidence packet attached (EVAL-0440, REV-0058)</span></div>
<div className="ev"><Icon name="x" size={14} /><span className="sm">Claim “outperforms bank scorecards” not supported (F-3)</span></div>
<div className="ev"><Icon name="warn" size={14} /><span className="sm">Condition: DS-0115 excluded — disclose</span></div>
<button className="btn s" type="button" disabled style={{marginTop: "10px"}}>Publish (blocked by F-3)</button>
</section>
</div>

<section aria-labelledby="h-ms" className="col" style={{gap: "12px"}}>
<h3 id="h-ms" style={{fontSize: "16px"}}>Marketplace states</h3>
<div className="g4">
<div className="st"><span className="chip">Needs preferences</span><h4>Tell us your tasks for suggestions</h4><p>Optional. Browsing works without it.</p></div>
<div className="st"><span className="chip">No matches</span><h4>No listings for “ESG + federated”</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Clear 2 filters</span></div>
<div className="st err"><span className="chip bad">Recommendations failed</span><h4>Couldn&apos;t load suggestions</h4><p>Browse still works.</p></div>
<div className="st"><span className="chip ol">Withdrawn version</span><h4>v2.0 withdrawn by publisher</h4><p>Existing demo licences keep read access to its evidence.</p></div>
<div className="st warn"><span className="chip wa">Stale evaluation</span><h4>Evaluation older than model version</h4></div>
<div className="st err"><span className="chip bad">Unsupported runtime</span><h4>Requires GPU runtime (planned)</h4></div>
<div className="st"><span className="chip">No eligible licence</span><h4>Live-use licences aren&apos;t offered</h4></div>
<div className="st err"><span className="chip bad">Provider error</span><h4>Listing service unavailable</h4></div>
</div>
</section>

</details>
    </Shell>
  );
}
