import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import audit from "../../../../docs/m8-baseline-audit.json";
import { CapabilityRegister } from "@/components/m8/capability-register";

export const metadata = { title: "Integration review — GeFi" };

export default function IntegrationReviewPage() {
  return <Shell active="" crumbs={["Northwind Analytics", "Programme map", "Integration review"]}>
    <div className="ph"><div><h1>Integration review</h1><p>What works, what is a fixture, and what still needs a service. The financial and ML journeys remain demo workflows.</p></div><span className="chip wa">Integration incomplete</span></div>
    <section className="card col" aria-labelledby="start-heading"><h2 id="start-heading" className="b">Start here</h2>
      <div className="g2">
        <div className="col" data-testid="entry-sample"><h3 className="sm b">Safe sample</h3><p className="sm mu">Fictional Northwind data in this browser. Nothing is sent to a service and nothing is saved beyond this tab.</p><Link className="btn" href="/models/builder">Open the demo sample</Link></div>
        <div className="col" data-testid="entry-access"><h3 className="sm b">Your current access</h3><p className="sm mu">Reads your identity and current project grants from the owner API. The demo role selector does not change what this shows.</p><Link className="btn p" href="/workspace/access">Check workspace access</Link></div>
      </div>
    </section>
    <CapabilityRegister />
    <section className="card col" aria-labelledby="release-verification-heading">
      <h2 id="release-verification-heading" className="b">Verify this deployment</h2>
      <p className="sm mu">Run these checks against one exact preview or production revision. This guide does not probe services or mark a release as verified.</p>
      <ol className="col sm">
        <li>Record the deployment URL, source commit, environment and observation time. Historical observations in the register apply only to their recorded revision and environment.</li>
        <li>Start at the <Link href="/">public landing page</Link>, use its workspace entry, then reach the <Link href="/home">dashboard</Link>. Check navigation, keyboard focus and the required screen sizes without replacing the tested revision.</li>
        <li>Open <Link href="/workspace/access">current workspace access</Link>. Recheck the returned identity and authorized project. Verify that access loss or an unavailable service clears previous private details and offers a fresh check. A sample role selector does not establish permission.</li>
        <li>When the owner runtime is provisioned, follow <Link href="/reviews/cash">the authorized cash task</Link> with an authorized project and exact model version. Retain the run, artifact, independent decision and downloaded-byte identities. If the runtime or permission is unavailable, record that boundary and recovery result; a sample calculation cannot establish service execution.</li>
      </ol>
      <p className="sm mu">Keep successful execution, blocked actions and recovery observations distinct. This page grants no administration, release or financial approval authority.</p>
    </section>
    <details className="card col" data-testid="historical-inventory"><summary><span className="b">Historical source inventory</span> <span className="sm mu">· PR #215 baseline and earlier handoff notes; may be out of date</span></summary>
    <StatePanel title="Current interaction boundary" action={{ href: "/models/builder", label: "Inspect the fixture calculation" }}>
      Shared navigation and registry filtering work locally. The cash-flow Builder validates inputs and creates immutable browser-memory snapshots used by Scenario Studio, Evaluation, review/governance drafts and a real local JSON download. Baseline RUN-2291, downside RUN-2292 and the 8% upside are fixture snapshots. Marketplace discovery, paper rebalance proposals, collaboration/funding drafts, task guides and deployment/admin previews now work locally; consequential service actions remain unavailable. No M8 page submits a service request, saves a server model, records approval or sends a message.
    </StatePanel>
    <section className="card col"><h2 className="b">Current interaction map</h2><p className="sm">Financial: typed registry → validated local run → scenario comparison → cited explanation → unsubmitted review/governance draft → actual local JSON download. ML: exact metadata version → purpose/schema/freshness checks → blocked federation quorum → scoped envelope inspection without verification. Supporting modules retain only local drafts or read-only capability previews.</p><p className="sm mu">All work is browser-memory demo behavior. No service mutations, recorded approval, entitlement, raw-data upload, cryptographic verification, messaging or live execution are connected. Reload/restart persistence remains blocked on backend contracts.</p></section>
    <section className="card col"><h2 className="b">Retrievable source records</h2>
      <Link href="/workspace">Look up a calculation in the local development API</Link>
      <Link href="/evaluation/runway-reference">Read Session 03’s observed GF-M38 cases</Link>
      <Link href="/evidence#scalar-heading">Compare the standalone scalar statement digest</Link>
    </section>
    <section className="card" aria-labelledby="audit-heading"><div className="ch"><h2 id="audit-heading" className="b">Baseline audit of PR #215</h2><span className="tag">ba4af640</span></div>
      <p className="sm mu">Static source inventory of {audit.routes.length} routes before Session 05 changes: {audit.routes.reduce((n, row) => n + row.placeholderLinks, 0)} placeholder links, {audit.routes.reduce((n, row) => n + row.buttons, 0)} buttons and zero service calls. Counts exclude the shared shell and do not establish click behavior. Open a module to inspect its demo states.</p>
      <div className="tw" role="region" tabIndex={0} aria-label="Baseline false affordances by module"><table className="tbl"><caption className="sm mu">Baseline false affordances to resolve through the frontend queue</caption><thead><tr><th scope="col">Module</th><th scope="col">Placeholder links</th><th scope="col">Buttons</th><th scope="col">Inputs / selects</th><th scope="col">Service integration</th></tr></thead><tbody>{audit.routes.map(row => <tr key={row.route}><th scope="row"><Link href={row.route}>{row.route}</Link></th><td>{row.placeholderLinks}</td><td>{row.buttons}</td><td>{row.inputsAndSelects}</td><td>Not connected</td></tr>)}</tbody></table></div>
    </section>
    <section className="card" aria-labelledby="journey-heading"><h2 id="journey-heading" className="b">Financial journey · PRJ-014 / MDL-0007 v1.3</h2><ol className="col sm">
      <li><Link href="/models">Registry</Link> → <Link href="/models/builder">sourced assumptions and formula graph</Link>: typed registry filters and bounded local assumption editing work; server creation and formula editing are unavailable.</li>
      <li>RUN-2291 / RUN-2292 → <Link href="/scenarios">comparison</Link>: new LOCAL-RUN snapshots share exact values through all financial routes. Old reference examples are explicitly collapsed and do not follow selection.</li>
      <li>EXP-0031 → <Link href="/reviews">review</Link>: the primary financial packet formats cited values from the selected run, without invoking an LLM. Decision drafts stay in memory and do not record approval. The original credit review is a collapsed reference example.</li>
      <li><Link href="/reports">RPT-0013</Link> → <Link href="/collaboration">collaboration</Link>: selected-run JSON downloads are generated locally with source and unrecorded-review labels. Server artifact retrieval, sharing, invitations and message delivery remain unavailable.</li>
    </ol></section>
    <section className="card" aria-labelledby="ml-heading"><h2 id="ml-heading" className="b">ML journey · PRJ-011 / MDL-0012 v0.5</h2><p className="sm mu"><Link href="/data">DS-0102 v3</Link> → <Link href="/federations">FR-118</Link> → <Link href="/evaluation">EVAL-0440</Link> → <Link href="/evidence">evidence</Link> → <Link href="/reviews">REV-0058</Link> → <Link href="/deployments">DEP-009</Link>. All are fixture views; no participant training, verification, deployment or monitoring service is connected. FZKML-EX-01 remains a separate bounded example and proves neither financial model.</p></section>
    <section className="card" aria-labelledby="dependencies-heading"><h2 id="dependencies-heading" className="b">Backend handoff</h2><div className="tw" role="region" tabIndex={0} aria-labelledby="dependencies-heading"><table className="tbl"><caption className="sm mu">Required contracts before production-backed UI can be enabled</caption><thead><tr><th>Capability</th><th>Existing implementation</th><th>Required integration</th></tr></thead><tbody>
      <tr><th>Identity / persistence</th><td>Control API demo identity and MemoryStore; separate auth Worker</td><td>#58 / #59: authenticated tenant/project scope, durable reads and writes, revoked-session and conflict responses</td></tr>
      <tr><th>Registry / Builder</th><td>Control API model list/create, scenario create and calculation endpoints; public /workspace calls these directly</td><td>#81 / #82 / #65 / #66: versioned model capabilities, assumption sources, graph execution and immutable run linkage. Fixture growth/period conventions must not be silently mapped to a different engine.</td></tr>
      <tr><th>Results / explanations</th><td>Typed service contracts; M8 has no result ingestion</td><td>#72 / #73 / #86: immutable manifests and result artifacts; source-bound narrative provider with exact run citations</td></tr>
      <tr><th>Review / reports</th><td>Fixture review packets, reports and tasks</td><td>#83: version-bound decisions, stale approval invalidation and audit history; authorized report retrieval/export</td></tr>
      <tr><th>Data / federation / evidence</th><td>Separate engineering services and bounded FZKML adapter work</td><td>#85 / #63 / #74 / #75 / #76: permitted dataset versions, authenticated participants, contextual verification and atomic acceptance</td></tr>
      <tr><th>Commerce / operations</th><td>Fixture paper orders, licenses, invitations and deployment records</td><td>#71 / #84 / #93: authorized durable state transitions and real receipts before enabling consequential actions</td></tr>
    </tbody></table></div></section>
    </details>
    <StatePanel title="Validation is evidence, not a checklist of green badges" tone="warning" action={{ href: "/design-system", label: "Inspect shared demo states" }}>Fixture arithmetic tests do not verify screen-reader behavior, backend authorization, persistence or financial quality. The checked revision, commands, browser observations and remaining gaps are recorded in the frontend audit documentation and PR. Full assistive-technology validation remains outstanding.</StatePanel>
  </Shell>;
}
