export const metadata = {"title": "One workspace for building, evaluating and governing financial models \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { ReadWebMode } from "@/components/web-mode";
import { CAPABILITY_TRUTH, OWNER_API_READERS } from "@/lib/m8/capability-truth";
import { buildIdentity } from "@/lib/site/build-id.mjs";
import { ADDED_TEMPLATES, DECEMBER_4_TEMPLATES, DESIGN_ISSUES, PENDING_TEMPLATES, templateOf } from "@/lib/m8/template-coverage";

// Rendered once at build time, so the build shown is the commit the Next.js build ID is set from (#1209, #1288).
export const dynamic = "force-static";
const BUILD = buildIdentity(process.env);

// Design source: M8 canvas · Main
export default function ProgrammePage() {
  return (
    <Shell active="home" crumbs={["Northwind Analytics", "Programme map"]}>
<ReadWebMode />
<div className="ph">
<div><div className="sec">DESIGN-00 · Shared product brief</div><h1 style={{marginTop: "6px"}}>One workspace for building, evaluating and governing financial models</h1>
<p>The information architecture, object model and truth rules every M8 module reuses. Target: <span className="mono">platform/apps/web</span> (Next.js / React / TS). Legacy Jekyll <span className="mono">app/</span> is reference only.</p></div>
<div className="acts"><Link className="btn" href="/design-system">Design system</Link><Link className="btn p" href="/models/builder">Start core journey <Icon name="right" size={13} /></Link></div>
</div>

<section className="card" aria-labelledby="h-classes">
<div className="ch"><h2 id="h-classes" className="h3s">Four model and output classes — never collapsed</h2><span className="chip ol">Each keeps its own provenance & validation</span></div>
<div className="g4">
<div className="kpi"><span className="chip inf"><Icon name="build" size={12} />Deterministic</span><h3 style={{marginTop: "10px", fontSize: "14px"}}>Financial calculation</h3><p className="sm mu" style={{marginTop: "4px"}}>Cash flow / runway, three-statement, valuation / DCF, lending schedules, project & sector finance.</p><p className="xs mu2" style={{marginTop: "8px"}}>Validated by: unit/sign/period checks, reconciliation, formula graph, named run comparison.</p></div>
<div className="kpi"><span className="chip or"><Icon name="pulse" size={12} />Predictive</span><h3 style={{marginTop: "10px", fontSize: "14px"}}>Statistical / ML estimate</h3><p className="sm mu" style={{marginTop: "4px"}}>Forecasts, credit / fraud / risk prediction, supported optimisation.</p><p className="xs mu2" style={{marginTop: "8px"}}>Validated by: task metrics on a named split, out-of-time tests, calibration, baselines.</p></div>
<div className="kpi"><span className="chip pri"><Icon name="wave" size={12} />Generative</span><h3 style={{marginTop: "10px", fontSize: "14px"}}>Scenarios & synthetic data</h3><p className="sm mu" style={{marginTop: "4px"}}>Conditional paths, generated distributions, synthetic tabular / transaction data.</p><p className="xs mu2" style={{marginTop: "8px"}}>Validated by: coverage, fidelity, tail/dependence, constraints, supported leakage tests.</p></div>
<div className="kpi"><span className="chip ok"><Icon name="doc" size={12} />Grounded narrative</span><h3 style={{marginTop: "10px", fontSize: "14px"}}>Cited explanation</h3><p className="sm mu" style={{marginTop: "4px"}}>Reviews, explanations and reports derived from named assumptions and run values.</p><p className="xs mu2" style={{marginTop: "8px"}}>Validated by: every factual claim links to a run value or source. Never the calculation engine.</p></div>
</div>
</section>

<section className="card" aria-labelledby="h-axes">
<div className="ch"><h2 id="h-axes" className="h3s">Four independent status axes</h2><span className="mu sm">Shown in the strip under the top bar on every screen</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-axes"><table className="tbl"><thead><tr><th>Axis</th><th>Allowed values</th><th>Rule</th></tr></thead><tbody>
<tr><td><span className="row"><Icon name="db" size={14} /><b>Data provenance</b></span></td><td><span className="row"><span className="chip">Demo fixture</span><span className="chip inf">Connected</span><span className="chip wa">Stale</span><span className="chip bad">Unavailable</span></span></td><td className="mu">“Connected” only when a real adapter returned the data.</td></tr>
<tr><td><span className="row"><Icon name="cpu" size={14} /><b>Computation</b></span></td><td><span className="row"><span className="chip sim">Simulated</span><span className="chip inf">Backend job</span><span className="chip inf">Local runtime</span></span></td><td className="mu">A simulated success reads “Simulated pass”, never “Verified”.</td></tr>
<tr><td><span className="row"><Icon name="shield" size={14} /><b>Verification</b></span></td><td><span className="row"><span className="chip">Not requested</span><span className="chip">Unsupported</span><span className="chip">Not integrated</span><span className="chip wa">Pending</span><span className="chip bad">Failed</span><span className="chip ok">Verified · named statement</span></span></td><td className="mu">Verified requires a real result proving a named statement for named artifacts.</td></tr>
<tr><td><span className="row"><Icon name="flag" size={14} /><b>Financial environment</b></span></td><td><span className="row"><span className="chip">Research</span><span className="chip inf">Paper</span><span className="chip ol">Live — unavailable</span></span></td><td className="mu">Live stays unavailable with a reason until implemented and authorised.</td></tr>
</tbody></table></div>
</section>

<section className="card" aria-labelledby="h-ia">
<div className="ch"><h2 id="h-ia" className="h3s">Information architecture — every historical workflow has a home</h2><span className="mu sm">Source: 39 PDFs / 115 pp. mapped to 7 primary areas + 6 supporting</span></div>
<div className="g4">
<div className="col"><span className="sec">Workspace</span><span className="sm">Home · Projects · Search · Notifications</span><span className="xs mu2">from: investor/developer overviews, profile</span></div>
<div className="col"><span className="sec">Data</span><span className="sm">Datasets · Versions · Connections · Rights · Provider usage</span><span className="xs mu2">from: data provider, datasets, revenue, market data</span></div>
<div className="col"><span className="sec">Models</span><span className="sm">Registry · Model Builder · Scenario Studio</span><span className="xs mu2">from: my models, IDE, 92 model specs, generative AI</span></div>
<div className="col"><span className="sec">Experiments</span><span className="sm">Evaluation · Backtesting · Federations</span><span className="xs mu2">from: backtesting, training, strategies</span></div>
<div className="col"><span className="sec">Operations</span><span className="sm">Releases · Deployments · Monitoring · Incidents</span><span className="xs mu2">from: deployment, monitoring</span></div>
<div className="col"><span className="sec">Marketplace</span><span className="sm">Browse · Compare · Licenses · Publish</span><span className="xs mu2">from: marketplace, categories, developers, subs</span></div>
<div className="col"><span className="sec">Governance</span><span className="sm">Reviews · Audits · Cases · Standards · Evidence & privacy</span><span className="xs mu2">from: merged pp. 61–69, regulator, compliance</span></div>
<div className="col"><span className="sec">Supporting</span><span className="sm">Portfolio (paper) · Reports · Collaboration · Funding & bounties · Learning & docs · Administration</span><span className="xs mu2">staged, role-dependent</span></div>
</div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-j1">
<div className="ch"><h2 id="h-j1" className="h3s">Core journey 1 — financial calculation (first to ship)</h2><span className="chip inf">PRJ-014 · MDL-0007</span></div>
<div className="steps">
<Link className="stp done" href="/onboarding"><b>1</b>Create project</Link>
<Link className="stp done" href="/models"><b>2</b>Cash-flow / runway template</Link>
<Link className="stp done" href="/models/builder"><b>3</b>Assumptions ASM-0007 v4</Link>
<Link className="stp done" href="/models/builder"><b>4</b>Calculation graph</Link>
<Link className="stp done" href="/models/builder"><b>5</b>Run RUN-2291 / 2292</Link>
<Link className="stp done" href="/scenarios"><b>6</b>Scenario compare</Link>
<Link className="stp done" href="/scenarios"><b>7</b>Explanation EXP-0031</Link>
<Link className="stp on" href="/reviews"><b>8</b>Review & share</Link>
</div>
<p className="sm mu" style={{marginTop: "12px"}}>Same project, model, assumption and run identities throughout. If the calculation engine or narrative provider is disconnected, that layer is labelled simulated — generated numbers are never substituted silently.</p>
</section>
<section className="card nar" aria-labelledby="h-j2">
<div className="ch"><h2 id="h-j2" className="h3s">Journey 2 — eligible ML / federated branch</h2></div>
<p className="sm">DS-0102 v3 → MDL-0012 (SME default classifier) → FED-03 simulated run → EVAL-0440 → scoped evidence → REV-0058 → DEP-009 paper → INC-0012 monitoring.</p>
<div className="call sim" style={{marginTop: "10px"}}><Icon name="info" size={14} /><span><b>FZKML-EX-01</b> stays a standalone example. It does not prove cash-flow, DCF or arbitrary-model computations.</span></div>
</section>
</div>

<div className="split">
<section className="card wide" aria-labelledby="h-truth">
<div className="ch"><h2 id="h-truth" className="h3s">Capability truth (build <span className="mono" data-testid="capability-build">{BUILD.label}</span>)</h2></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-truth"><table className="tbl"><thead><tr><th scope="col">Capability</th><th scope="col">Status</th><th scope="col">What the application does</th></tr></thead><tbody>
{CAPABILITY_TRUTH.map((row) => (
<tr key={row.capability}><th scope="row" style={{fontWeight: 400, whiteSpace: "normal"}}>{row.capability}</th><td style={{whiteSpace: "normal"}}><span className={`chip ${row.tone}`} style={{whiteSpace: "normal"}}>{row.status}</span></td><td className="mu" style={{whiteSpace: "normal"}}>{row.detail}{row.capability === "Owner API reads" && (
<span className="col" style={{marginTop: "6px", gap: "2px"}}>{OWNER_API_READERS.map((r) => <span key={r.route} className="xs"><Link href={r.route} className="mono">{r.route}</Link> · {r.call}</span>)}</span>
)}</td></tr>
))}
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Read from the source this page was built from{BUILD.sha ? <> (commit <span className="mono">{BUILD.sha}</span>)</> : ", whose commit is not known"}, not from a running deployment. Sources are listed in <span className="mono">lib/m8/capability-truth.ts</span>.</p>
</section>
<section className="card wide" aria-labelledby="h-templates">
<div className="ch"><h2 id="h-templates" className="h3s">Route templates and their design issues</h2><span className="mu sm">{DECEMBER_4_TEMPLATES.length} from the 4 December table · {ADDED_TEMPLATES.length} added since · {PENDING_TEMPLATES.length} in open PRs</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-templates"><table className="tbl" data-testid="template-owners"><thead><tr><th scope="col">Design issue</th><th scope="col">4 December</th><th scope="col">Added since</th><th scope="col">Open PRs</th></tr></thead><tbody>
{DESIGN_ISSUES.filter((issue) => [...DECEMBER_4_TEMPLATES, ...ADDED_TEMPLATES, ...PENDING_TEMPLATES].some((t) => t.designIssue === issue)).map((issue) => (
<tr key={issue}><th scope="row" style={{fontWeight: 400}}><a href={`https://github.com/GenerativeFinance/gefi/issues/${issue}`}>#{issue}</a></th>
<td>{DECEMBER_4_TEMPLATES.filter((t) => t.designIssue === issue).length}</td><td>{ADDED_TEMPLATES.filter((t) => t.designIssue === issue).length}</td><td>{PENDING_TEMPLATES.filter((t) => t.designIssue === issue).length}</td></tr>
))}
</tbody></table></div>
<details style={{marginTop: "8px"}} data-testid="added-templates"><summary>Templates added since 4 December, with the rule that assigns each</summary>
<ul className="col xs" style={{gap: "4px", marginTop: "6px", overflowWrap: "anywhere"}}>{ADDED_TEMPLATES.map((t) => (
<li key={t.file}><span className="mono">{templateOf(t.file)}</span> → #{t.designIssue} · {t.basis === "pr-reference" ? `named by PR #${t.pr}` : `nearest table route ${t.parent}, PR #${t.pr}`}{t.sourceIssue ? ` · works on #${t.sourceIssue}` : ""}</li>
))}</ul></details>
<p className="xs mu2" style={{marginTop: "8px"}}>A unit test fails if a page file is unmapped, listed twice, or assigned against its stated rule. Mapping in <span className="mono">lib/m8/template-coverage.ts</span>.</p>
</section>
<section className="card nar" aria-labelledby="h-ent">
<div className="ch"><h2 id="h-ent" className="h3s">Distinctions the UI enforces</h2></div>
<ul className="sm" style={{margin: "0", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}>
<li>Model ≠ strategy ≠ executing bot</li>
<li>Model subscription ≠ capital allocation</li>
<li>Dataset ≠ downloadable file</li>
<li>Review completed ≠ approved</li>
<li>Execution evidence ≠ statistical evaluation</li>
<li>Team member ≠ federation participant</li>
<li>Investment portfolio ≠ model registry ≠ dataset catalog</li>
<li>Unknown (—) ≠ zero</li>
</ul>
</section>
</div>

<section className="card" aria-labelledby="h-check">
<div className="ch"><h2 id="h-check" className="h3s">Handoff checklist applied to every module</h2><span className="mu sm">Review aid — not a claim the current app satisfies it</span></div>
<div className="g3 sm">
<span className="row"><Icon name="check" size={14} />1440 / 1024 / 390 layouts</span><span className="row"><Icon name="check" size={14} />Keyboard path & visible focus</span><span className="row"><Icon name="check" size={14} />Chart ↔ table alternative</span>
<span className="row"><Icon name="check" size={14} />Loading / empty / filtered / partial / stale</span><span className="row"><Icon name="check" size={14} />No access / validation / service error</span><span className="row"><Icon name="check" size={14} />One success + one recovery path</span>
<span className="row"><Icon name="check" size={14} />Totals derived from fixtures</span><span className="row"><Icon name="check" size={14} />Demo / planned / unsupported labelled</span><span className="row"><Icon name="check" size={14} />No fake verified / compliant / paid / live</span>
</div>
</section>

    </Shell>
  );
}
