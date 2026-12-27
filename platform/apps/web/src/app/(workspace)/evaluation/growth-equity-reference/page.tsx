import { FieldsFollowPage } from "@/components/fields-follow-page";
import Link from "next/link";
import Form from "next/form";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import report from "@/lib/m8/fixtures/growth-equity-825-observed.json";
import { growthReferenceChoices, growthReferencePin, growthReferenceUrl, growthReferenceView } from "@/lib/m8/growth-equity-reference";
import styles from "./reference.module.css";

export const metadata = { title: "Growth equity financing and exits — GeFi" };
const path = "/evaluation/growth-equity-reference";
export default async function GrowthEquityReference({ searchParams }: {
  searchParams: Promise<{ case?: string | string[] }>;
}) {
  const params = await searchParams;
  const selected = typeof params.case === "string" ? params.case : params.case === undefined ? "mixed" : "";
  const view = growthReferenceView(report, selected);
  const choices = growthReferenceChoices(report);
  return <Shell active="eval" crumbs={["Evaluation", "Growth equity references"]} axes={[
    { icon: "db", label: "Data", value: "Authored synthetic references" },
    { icon: "cpu", label: "Compute", value: "Recorded Python outputs" },
    { icon: "flag", label: "Environment", value: "Research · not an authorized run" },
  ]}>
    <div className="ph"><div><h1>Growth equity financing and exits</h1>
      <p>Separate new company funding from seller liquidity, then inspect the preference election and exit distribution for one recorded scenario.</p></div></div>
    <p className="call wa" role="status">Synthetic reference evidence from PR #825 · not an admitted project result. This reference viewer does not execute an authorized project run. No predictive return or investment approval is implied.</p>
    <p><Link className="btn" href="/evaluation">Back to evaluation</Link> <Link className="btn" href="/workspace/models">Check project model availability</Link></p>
    <Form action={path} className="card row" aria-label="Select growth-equity reference">
      <div className={`col ${styles.selector}`}>
        <label htmlFor="growth-reference-case">Reference scenario or unavailable state</label>
        <select id="growth-reference-case" name="case" className="btn" defaultValue={choices.some(c => c.id === selected) ? selected : ""}>
          {!choices.some(c => c.id === selected) && <option value="" disabled>Choose a recorded scenario</option>}
          {["Financing references", "Exit bridge references", "Unavailable states"].map(group => <optgroup key={group} label={group}>
            {choices.filter(c => c.group === group).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </optgroup>)}
        </select>
      </div>
      <button className="btn p">Open recorded scenario</button>
      <FieldsFollowPage values={{ case: choices.some(c => c.id === selected) ? selected : "" }} />
    </Form>
    {view.status === "unavailable" ? <StatePanel title="Scenario result unavailable" tone="warning">{view.reason}</StatePanel> : <section className="col" aria-label="Selected growth-equity scenario" data-case={view.id}>
      <div className="card col"><h2>{view.label}</h2><p>{view.group} · {view.modelVersion} · entry {view.entryDate} · exit {view.exitDate}</p>
        <dl className="kvs"><dt>Investor exit distribution</dt><dd data-testid="investor-exit">{view.investorExit}</dd>
          <dt>Investor MOIC</dt><dd>{view.moic}</dd><dt>Ownership</dt><dd>{view.ownership}</dd></dl>
        <p>Amounts are USD with 2 decimal places; exact minor units remain visible. MOIC is an exact multiple, not an annual return. Equity at exit is already distributable: entry company cash is not added again.</p>
      </div>
      {view.blocked && <StatePanel title="Returns blocked by issuer funding gap" tone="warning">Company funding shortfall: {view.fundingGap}. Seller proceeds cannot finance the issuer. Exit distributions and MOIC are unavailable, not zero.</StatePanel>}
      <section className="card col" aria-label="Financing cash recipients"><h2>Two-part equity financing</h2>
        <p>The primary cheque funds the company. The secondary cheque buys existing common shares and goes to selling holders; it neither funds the company nor creates new shares.</p>
        <dl className="kvs">{view.funding.map(row => <div className={styles.cashRow} key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
      </section>
      <section className="card col" aria-label="Preference terms"><h2>Preference tier and election</h2><p>{view.preference}</p><p>{view.conversion}</p><p>{view.participationCap}</p>
        <p>Terms are supplied assumptions. They do not establish contractual interpretation or legal approval.</p></section>
      <section className="card col" aria-label="Stakeholder exit distribution"><h2>Exit distribution by stakeholder class</h2>
        <p>Supplied exit equity (scenario input): {view.exitEquity}. Remaining common holders are aggregated; the reference does not identify individual shareholders. Displayed payouts are rounded so that they add up to the exit equity. Rounding alone can lower a displayed payout by one minor unit when exit equity rises, so compare scenarios on exact payouts.</p>
        {view.payouts ? <div className="tw" role="region" tabIndex={0} aria-label="Stakeholder payout table"><table className={`tbl ${styles.values}`}>
          <caption>Selected scenario only · exact payout, displayed payout and the rounding between them</caption><thead><tr><th scope="col">Stakeholder class</th><th scope="col">Tier / recorded election</th><th scope="col">Preference claim</th><th scope="col">Exact payout</th><th scope="col">Exit payout (displayed)</th><th scope="col">Penny adjustment</th></tr></thead>
          <tbody>{view.payouts.map(row => <tr key={row.id} data-stakeholder={row.id}><th scope="row">{row.stakeholder}</th><td>{row.tier}<br />{row.election}</td><td>{row.preferenceClaim}</td><td data-field="exact">{row.exactPayout}</td><td>{row.payout}</td><td data-field="adjustment">{row.pennyAdjustment}</td></tr>)}</tbody>
        </table></div> : <p>Unavailable: no stakeholder distribution was computed for the funding-gap case.</p>}
      </section>
      <details className="card col"><summary>Selected evidence identity and limits</summary>
        <dl className="kvs"><dt>Configuration digest</dt><dd><code data-testid="configuration-digest">{view.configurationSha256}</code></dd>
          <dt>Output artifact digest recorded by #825</dt><dd><code data-testid="output-digest">{view.artifactSha256}</code></dd>
          <dt>Reference execution source</dt><dd><code>{growthReferencePin.sourceRevision}</code></dd></dl>
        <p>The report records accepted-producer replay and numerical checks. These are reference artifact identities, not an authorized project run/attempt/receipt or current access decision. New ordinary producer calls remain not_run.</p>
      </details>
    </section>}
    <section className="card col" aria-label="Pinned exit sensitivity"><h2>Separate exit-bridge sensitivities</h2>
      <p>These three cases share an all-primary financing and a 2028 exit date. They are not sensitivities of the mixed-financing example. Growth, margin, exit assumptions and scenario weights are supplied, not estimated probabilities.</p>
      <div className="tw" role="region" tabIndex={0} aria-label="Recorded exit sensitivity table"><table className={`tbl ${styles.values}`}><caption>Pinned #825 nested transaction outputs · USD minor units shown exactly</caption>
        <thead><tr><th scope="col">Scenario</th><th scope="col">Distributable exit equity</th><th scope="col">Investor distribution</th><th scope="col">MOIC</th></tr></thead>
        <tbody>{["base", "upside", "downside"].map(label => { const item = growthReferenceView(report, `bridge-${label}`); return item.status === "recorded" ? <tr key={label}><th scope="row"><Link href={`${path}?case=bridge-${label}`}>{label}</Link></th><td>{item.exitEquity}</td><td>{item.investorExit}</td><td>{item.moic}</td></tr> : <tr key={label}><th scope="row">{label}</th><td colSpan={3}>Unavailable</td></tr>; })}</tbody>
      </table></div>
    </section>
    <details className="card col"><summary>Reference source and unavailable operating modes</summary>
      <p><a href={growthReferenceUrl}>Inspect the complete pinned PR #825 report</a> · report SHA-256 <code>{growthReferencePin.sha256}</code></p>
      <p>The unresolved-terms option is an authored UI failure fixture with no computed result. It is not a new producer output. This reader does not activate a model, change the exit bridge or result contract, or admit these public examples into a project.</p>
    </details>
  </Shell>;
}
