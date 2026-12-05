import { ModuleWorkbench } from "@/components/m8/module-workbench";
export const metadata = {"title": "Research paper portfolio \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D12-Portfolio
export default function PortfolioPage() {
  return (
    <Shell active="portfolio" crumbs={["Northwind Analytics", "Portfolio (paper)", "PF-01"]} role="Analyst" mobileActions={[{"label": "Holdings", "primary": false, "href": null}, {"label": "Review rebalance", "primary": true, "href": "#pf-rebalance"}]}>
<div className="ph"><div><h1>Paper portfolio proposals</h1><p>Inspect fixture objects and prepare unsubmitted local drafts. Real service actions remain unavailable.</p></div></div>
<ModuleWorkbench key="portfolio" view="portfolio"/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><div className="row"><span className="tag">PF-01</span><span className="chip inf">Paper account</span><span className="chip sim">Simulated execution</span></div>
<h2 style={{marginTop: "8px"}}>Research paper portfolio</h2><p>Base currency USD · prices as of Nov 30, 2026 close (delayed demo feed) · opened Jun 2, 2026</p></div>
<div className="acts"><div className="seg" role="group" aria-label="Environment"><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Research</span><span className="on"  aria-disabled="true" title="Prototype only — this interaction is not connected">Paper</span><span  aria-disabled="true" title="Live execution is unavailable">Live · unavailable</span></div><a className="btn p" href="#rebal">Review rebalance</a></div>
</div>

<div className="g4">
<div className="kpi"><div className="kl">Portfolio value</div><div className="kv">$108,204.00</div><div className="ks">holdings $95,454.00 + cash $12,750.00</div></div>
<div className="kpi"><div className="kl">Net deposits</div><div className="kv">$102,000.00</div><div className="ks">one paper deposit · Jun 2, 2026</div></div>
<div className="kpi"><div className="kl">Unrealised P&L</div><div className="kv ok-t"><Icon name="up" size={14} />+$6,190.50</div><div className="ks">vs cost basis $89,263.50 · realised $0.00 · income +$13.50</div></div>
<div className="kpi"><div className="kl">Time-weighted return</div><div className="kv">—</div><div className="ks">Needs daily valuations · not yet stored</div></div>
</div>

<div className="split">
<section className="card wide" aria-labelledby="h-hold">
<div className="ch"><h3 id="h-hold">Holdings</h3><span className="xs mu2">Model licences and strategies are listed separately — they are not asset classes</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-hold" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Instrument</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Value</th><th className="r">Weight</th><th className="r">Target</th><th className="r">Unrealised</th></tr></thead><tbody>
<tr><td><b>VTI</b> <span className="mu2 xs">US total market ETF</span></td><td className="r num">90</td><td className="r num">292.80</td><td className="r num">26,352.00</td><td className="r num">24.4%</td><td className="r num">25%</td><td className="r num ok-t">+2,043.00</td></tr>
<tr><td><b>MSFT</b></td><td className="r num">40</td><td className="r num">430.10</td><td className="r num">17,204.00</td><td className="r num">15.9%</td><td className="r num">15%</td><td className="r num ok-t">+1,104.00</td></tr>
<tr><td><b>AAPL</b></td><td className="r num">70</td><td className="r num">231.40</td><td className="r num">16,198.00</td><td className="r num">15.0%</td><td className="r num">15%</td><td className="r num ok-t">+1,358.00</td></tr>
<tr><td><b>NVDA</b></td><td className="r num">95</td><td className="r num">141.20</td><td className="r num">13,414.00</td><td className="r num wa-t">12.4%</td><td className="r num">10%</td><td className="r num ok-t">+2,175.50</td></tr>
<tr><td><b>BND</b> <span className="mu2 xs">US bond ETF</span></td><td className="r num">160</td><td className="r num">73.10</td><td className="r num">11,696.00</td><td className="r num wa-t">10.8%</td><td className="r num">20%</td><td className="r num bad-t">−208.00</td></tr>
<tr><td><b>GOOGL</b></td><td className="r num">60</td><td className="r num">176.50</td><td className="r num">10,590.00</td><td className="r num">9.8%</td><td className="r num">10%</td><td className="r num bad-t">−282.00</td></tr>
<tr><td><b>Cash</b></td><td className="r num">—</td><td className="r num">—</td><td className="r num">12,750.00</td><td className="r num wa-t">11.8%</td><td className="r num">5%</td><td className="r num">—</td></tr>
<tr><td colSpan={3}><b>Total</b></td><td className="r num b">108,204.00</td><td className="r num">100%</td><td className="r num">100%</td><td className="r num b ok-t">+6,190.50</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Weights rounded to 0.1%. Buying shares moves cash into holdings — it is not a profit event.</p>
</section>

<aside className="nar">
<section className="card" aria-labelledby="h-alloc">
<div className="ch"><h3 id="h-alloc">Strategy & model use</h3></div>
<div className="ev"><div><b className="sm">Momentum sleeve</b> <span className="tag">STR-04</span><div className="xs mu">Uses template from BT-0031 · licence LIC-0005 (demo research)</div></div></div>
<dl className="kvs xs" style={{marginTop: "8px"}}><dt>Role</dt><dd>Signals for MSFT/AAPL/NVDA/GOOGL weights</dd><dt>Capital</dt><dd>Advisory only — no capital allocated to the model</dd><dt>Runtime</dt><dd>Research, simulated</dd><dt>Review</dt><dd><span className="chip">Not requested</span></dd></dl>
<p className="xs mu2" style={{marginTop: "8px"}}>A licence is a billing entitlement; it never allocates capital or places orders.</p>
</section>
<section className="card" aria-labelledby="h-bot">
<div className="ch"><h3 id="h-bot">Bots</h3></div>
<div className="st"><span className="chip">No bots</span><h4>No executing bots in this account</h4><p>No ROI is shown until a bot has run.</p></div>
</section>
</aside>
</div>

<section className="card" id="rebal" aria-labelledby="h-rb">
<div className="ch"><h3 id="h-rb">Rebalance proposal · RB-0012</h3><ol className="steps" style={{listStyle: "none", margin: "0", padding: "0"}} aria-label="Rebalance steps"><li className="stp done"><b>1</b>Proposal</li><li className="stp done"><b>2</b>Constraints</li><li className="stp on" aria-current="step"><b>3</b>Order preview</li><li className="stp"><b>4</b>Submit (simulated)</li><li className="stp"><b>5</b>Outcome</li></ol></div>
<div className="split">
<div className="wide">
<div className="tw" role="region" tabIndex={0} aria-label="Rebalance RB-0012 orders"><table className="tbl sm"><thead><tr><th>Order</th><th>Side</th><th className="r">Qty</th><th>Type</th><th className="r">Ref price</th><th className="r">Est. amount</th><th className="r">Weight after</th></tr></thead><tbody>
<tr><td className="mono">ORD-P-0045</td><td><span className="chip inf">Buy</span></td><td className="r num">136</td><td>Limit 73.20 · day</td><td className="r num">73.10</td><td className="r num">−9,941.60</td><td className="r num">BND 20.0%</td></tr>
<tr><td className="mono">ORD-P-0046</td><td><span className="chip or">Sell</span></td><td className="r num">20</td><td>Market · day</td><td className="r num">141.20</td><td className="r num">+2,824.00</td><td className="r num">NVDA 9.8%</td></tr>
<tr><td colSpan={5}><b>Net cash</b></td><td className="r num b">−7,117.60</td><td className="r num">Cash 5.2%</td></tr>
</tbody></table></div>
<div className="call" style={{marginTop: "10px"}}><Icon name="info" size={14} /><span className="sm"><b>Residual drift:</b> MSFT stays 0.9 pts over target and VTI 0.6 under — both inside the 1.0-pt threshold, so no orders. Fees, slippage and tax lots aren&apos;t modelled in paper mode.</span></div>
</div>
<div className="nar">
<dl className="kvs xs"><dt>Constraints</dt><dd>min trade $500 · drift threshold 1.0 pt · no shorting</dd><dt>Cash check</dt><dd>$12,750.00 available ≥ $9,955.20 max buy at limit</dd><dt>Market hours</dt><dd>Fills simulated at next session open, Dec 1, 2026 15:30 CET</dd><dt>Realised P&L if NVDA fills</dt><dd className="mono">+$458.00 (20 × (141.20 − 118.30))</dd></dl>
<button disabled title="Prototype only — this action is not connected" className="btn p" type="button" style={{width: "100%", marginTop: "12px"}}>Submit 2 paper orders</button>
<p className="xs mu2" style={{marginTop: "6px"}}>Simulated submission — no broker is contacted.</p>
</div>
</div>
</section>

<section aria-labelledby="h-os" className="col" style={{gap: "12px"}}>
<h3 id="h-os" style={{fontSize: "16px"}}>Order outcomes & states</h3>
<div className="g4">
<div className="st"><span className="chip ok"><Icon name="check" size={11} />Filled · simulated</span><h4 className="mono">ORD-P-0046 · 20 NVDA @ 141.20</h4><p>Receipt SIM-RCPT-0046 · not a broker confirmation.</p></div>
<div className="st warn"><span className="chip wa">Partially filled · simulated</span><h4 className="mono">ORD-P-0045 · 90 / 136 BND</h4><p>46 remain open until day end. <span  aria-disabled="true" title="Prototype only — this interaction is not connected">Cancel remainder</span></p></div>
<div className="st err"><span className="chip bad">Rejected · simulated</span><h4>Insufficient paper cash</h4><p>Order needed $14,200; $12,750 available.</p></div>
<div className="st warn"><span className="chip wa">Stale price</span><h4>BND price is 19 h old</h4><p>Submit stays disabled until prices refresh.</p></div>
<div className="st err"><span className="chip bad">Invalid order</span><h4>Quantity must be a whole number</h4></div>
<div className="st"><span className="chip ol">Unsupported asset</span><h4>Options aren&apos;t supported in paper mode</h4></div>
<div className="st"><span className="chip">No account</span><h4>Create a paper account to start</h4><span className="btn s p"  aria-disabled="true" title="Prototype only — this interaction is not connected">Create paper account</span></div>
<div className="st err"><span className="chip bad">Service disconnected</span><h4>Paper engine offline</h4><p>No orders were submitted.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
