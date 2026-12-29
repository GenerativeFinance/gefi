import { AddressNotice } from "@/components/m8/address-notice";
import Link from "next/link";
import { FundingBrief } from "@/components/m8/funding-brief";
import { FundingProgramme } from "@/components/m8/funding-programme";
import { FundingOverview } from "@/components/m8/funding-overview";
import { FundingScopeView } from "@/components/m8/funding-scope-view";
import { GrantAwardView } from "@/components/m8/grant-award-view";
import { GrantEligibilityView } from "@/components/m8/grant-eligibility-view";
import { GrantNoticeView } from "@/components/m8/grant-notice-view";
import { OnThisPage } from "@/components/m8/on-this-page";
import { DemoStateLinks } from "@/components/m8/g09-board";
import { boardScreen, boardState, fundingStates, parseSubject, stateParam, type ScreenKey } from "@/lib/m8/g09-decisions";
import { BOUNTIES, type InstrumentKey } from "@/lib/m8/funding-programme";
export const metadata = {"title": "Funding & bounties \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

const offline = (screen: ScreenKey) => boardScreen(screen).states.find((s) => s.key === "offline");
const INSTRUMENT_KEYS: readonly InstrumentKey[] = ["rd_sponsorship", "task_bounty", "licence_revenue", "investment"];
// States that follow what the reader does on this page; the others need a service and are labelled demo states.
const LIVE: Partial<Record<ScreenKey, string[]>> = {
  hub: ["demo"],
  brief: ["edit", "invalid", "review", "retained", "duplicate", "full"],
  sponsorship: ["demo", "refused", "draftpledge", "delivered"],
  bounties: ["all", "nomatch", "closed"],
  claim: ["attached", "failed", "requested", "open", "claimed", "ineligible", "taken", "withdrawn"],
  review: ["inreview", "samereviewer", "changes", "round2", "limit", "rejected", "disputed", "second", "accepted", "noperm"],
};
const SECTIONS: [ScreenKey, string, string][] = [
  ["hub", "Funding & bounties", "/funding"],
  ["brief", "Prepare a funding brief", "/funding"],
  ["sponsorship", "FND-0003 sponsorship", "/funding?instrument=rd_sponsorship"],
  ["bounties", "Bounties", "/funding"],
  ["claim", "Simulated journey · BNT-0007", "/funding?bounty=BNT-0007"],
  ["review", "Review the submission · BNT-0007", "/funding?bounty=BNT-0007&step=review"],
];

// Design source: M8 canvas · D16-Funding; G01–G10 specs · G09-S01, S02, S04–S07 (platform/docs/design/g01-g10/g09-decisions.md)
export default async function FundingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const key = stateParam(params);
  const states = fundingStates(key);
  const one = (name: string) => (typeof params[name] === "string" ? (params[name] as string) : undefined);
  const instrumentParam = one("instrument") as InstrumentKey | undefined;
  const sectionKey = key?.split(".")[0];
  // A state for the sponsorship opens that instrument; a bounty or journey state opens the bounty view.
  const instrument: InstrumentKey = sectionKey === "sponsorship" ? "rd_sponsorship"
    : instrumentParam && INSTRUMENT_KEYS.includes(instrumentParam) ? instrumentParam : "task_bounty";
  const bounty = one("bounty") ?? (sectionKey === "claim" || sectionKey === "review" ? "BNT-0007" : undefined);
  const step = one("step") === "review" || sectionKey === "review" ? "review" : undefined;
  const subject = parseSubject(one("subject")) ?? undefined;
  const briefId = one("brief");
  const live = (screen: ScreenKey) => {
    const st = states[screen];
    return st && !(LIVE[screen] ?? []).includes(st.key) ? st : null;
  };
  // Not a member, nothing on the project, or records that did not load: the records below must not appear either,
  // or the page would show totals its own notice says are absent.
  const hubDemo = live("hub");
  const hubWithoutRecords = hubDemo && ["nomember", "empty", "unavailable"].includes(hubDemo.key) ? hubDemo : null;
  // Some live states are reachable directly: the filter states and the BNT-0007 journey states are real outcomes.
  const programmeKey = `${instrument}-${bounty ?? ""}-${step ?? ""}-${key ?? ""}`;
  return (
    <Shell project="Atlas Runway Plan" active="funding" crumbs={["Northwind Analytics", "Funding & bounties"]}>
<AddressNotice values={[
  { what: "bounty", asked: params.bounty, known: BOUNTIES.map((b) => b.id), shown: "bounty BNT-0009" },
  { what: "kind of funding", asked: params.instrument, known: INSTRUMENT_KEYS, shown: "task bounties" },
]} />
<div className="ph"><div><h1>Prepare a funding brief</h1><p>Write, review and retain a bounty or sponsorship brief for this project before asking anyone to fund it.</p></div><div className="acts"><Link className="btn" href="/funding/applications" prefetch={false}>Funding needs and applications of a real project</Link></div></div>
<OnThisPage sections={[
  ["brief-title", "The funding brief"],
  ["funding-overview-title", "Funding & bounties: overview"],
  hubWithoutRecords ? ["fp-hidden-title", "Sponsorship and bounty records"] : ["fp-title", "Terms and amounts by instrument"],
  ["funding-scope-title", "Six kinds of funding"],
  ["grant-notice-title", "Grant notices and deadlines"],
  ["grant-eligibility-title", "Grant eligibility"],
  ["grant-award-title", "Restricted grants"],
  ["funding-states-title", "Example states of this page"],
]} />
<FundingBrief key={`${subject ?? ""}-${briefId ?? ""}`} subject={subject} briefId={briefId} demo={live("brief")} offlineState={offline("brief")} lostState={boardState("brief", "lost") ?? undefined} />
<FundingOverview screen={boardScreen("hub")} demo={hubDemo} />
{hubWithoutRecords ? (
<section className="card col" aria-labelledby="fp-hidden-title" data-testid="funding-programme-hidden">
<h2 className="b sm" id="fp-hidden-title" tabIndex={-1}>Sponsorship and bounty records are not shown</h2>
<p className="sm">In the demo state “{hubWithoutRecords.label}” the sponsorship, its pledges, the bounty list and the simulated journey are not shown, so no amount or count appears here. The brief above still works, because it never leaves this tab.</p>
<Link className="btn s wrap" href="/funding" style={{ alignSelf: "flex-start", minHeight: 44 }}>Back to the default view</Link>
</section>
) : (
<FundingProgramme
  key={programmeKey}
  instrument={instrument}
  bounty={bounty}
  step={step}
  states={{ sponsorship: live("sponsorship") ?? undefined, bounties: states.bounties, claim: live("claim") ?? undefined, review: live("review") ?? undefined }}
  offline={{ sponsorship: offline("sponsorship"), bounties: offline("bounties"), claim: offline("claim") }}
/>
)}
{/* Reference sections. They read the merged reference rule and recorded output of reference code on invented records,
    not this demo project's records, so they stay outside the demo-state branch above and say so themselves. */}
<FundingScopeView />
<GrantNoticeView />
<GrantEligibilityView />
<GrantAwardView />
<section className="card col" aria-labelledby="funding-states-title">
<h2 className="b sm" id="funding-states-title" tabIndex={-1}>Example states of this page</h2>
<p className="xs mu">Six parts of this page have states you can open. Live states follow what you do here; demo states use fixed fictional records because the service they need (a request directory, pledge, claim or review record) does not exist.</p>
{SECTIONS.map(([screen, title, path]) => (
  <DemoStateLinks key={screen} title={title} path={path} states={boardScreen(screen).states} current={key} prefix={`${screen}.`} live={LIVE[screen]} />
))}
</section>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><h2>Funding & bounties</h2><p>Choose the instrument first. Sponsorship and bounties pay for work; they are not investments and promise no return.</p></div>
<div className="acts"><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button"><Icon name="plus" size={14} />Post a bounty</button></div>
</div>
<div className="call sim"><Icon name="info" size={14} /><span className="sm"><b>No money moves here.</b> Payments, escrow, awards, refunds and payouts aren&apos;t implemented. Pledges and agreements are demo drafts with simulated receipts. No wallets or blockchain transactions.</span></div>

<section className="card" aria-labelledby="h-ins">
<div className="ch"><h3 id="h-ins">Instruments</h3></div>
<div className="g4">
<div className="kpi"><span className="chip pri">Task bounty</span><p className="sm" style={{marginTop: "8px"}}>Fixed reward for defined deliverables that pass review.</p><p className="xs mu2" style={{marginTop: "6px"}}>2 open · demo</p></div>
<div className="kpi"><span className="chip inf">R&D sponsorship / grant</span><p className="sm" style={{marginTop: "8px"}}>Funds a project&apos;s milestones. No equity, no return.</p><p className="xs mu2" style={{marginTop: "6px"}}>1 active · demo</p></div>
<div className="kpi"><span className="chip">Licence revenue</span><p className="sm" style={{marginTop: "8px"}}>Earned from model/data licences — see Data › Provider usage.</p><p className="xs mu2" style={{marginTop: "6px"}}>Payouts planned</p></div>
<div className="kpi"><span className="chip ol">Investment product</span><p className="sm" style={{marginTop: "8px"}}><b>Planned — undefined.</b> Needs instrument type, legal framework, payment flow and backend before any design of contributions.</p></div>
</div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-b">
<div className="ch"><h3 id="h-b">BNT-0007 · Receivables-lag module for the cash-flow template</h3><div className="row"><span className="chip wa">Submission in review</span><span className="tag">Exclusive claim</span></div></div>
<ol className="steps" aria-label="Bounty journey" style={{listStyle: "none", margin: "0 0 14px", padding: "0"}}><li className="stp done"><b>1</b>Sponsor posts · Nov 20</li><li className="stp done"><b>2</b>Contributor claims · Nov 21</li><li className="stp done"><b>3</b>Submission · Nov 29</li><li className="stp on" aria-current="step"><b>4</b>Review</li><li className="stp"><b>5</b>Reward state</li></ol>
<div className="g2">
<dl className="kvs sm"><dt>Sponsor</dt><dd>Northwind Analytics (demo)</dd><dt>Scope</dt><dd>Add days-sales-outstanding lag to node D-04 with unit tests</dd><dt>Deliverables</dt><dd>PR to gefi-models · formula spec · reconciliation test</dd><dt>Acceptance</dt><dd>Re-running RUN-2291 inputs reproduces lag-adjusted cash within $1; C-01 passes</dd><dt>Evaluation</dt><dd>Private test set held by sponsor</dd></dl>
<dl className="kvs sm"><dt>Budget</dt><dd className="mono">$4,000.00 demo pledge · not escrowed</dd><dt>Deadline</dt><dd>Dec 15, 2026, 23:59 CET</dd><dt>IP / licence</dt><dd>Contributor licences code under Apache-2.0</dd><dt>Disputes</dt><dd>Second reviewer within 5 business days</dd><dt>Contributor</dt><dd>Mateo Silva (demo) · claimed exclusively</dd></dl>
</div>
<div className="card" style={{background: "#0B0E1A", marginTop: "12px"}}><div className="row"><span className="sec">Submission S-1</span><span className="tag">PR #212 @ 5be0d14</span><span className="tag">MDL-0007 v1.4-draft</span><span className="tag">RUN-2296</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Reconciliation C-01 passes on RUN-2296 (simulated)</span></div>
<div className="ev"><Icon name="x" size={14} /><span className="sm">Private test 3 of 4 passed — negative DSO accepted without validation</span></div>
<div className="row" style={{marginTop: "10px"}}><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn" type="button">Request changes</button><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button">Accept submission</button><span className="xs mu2">Reviewer: Tomás Weber</span></div></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Acceptance records a review outcome. The reward would then show “Payment integration unavailable” — never “Paid”.</p>
</section>

<aside className="nar">
<section className="card" aria-labelledby="h-f">
<div className="ch"><h3 id="h-f">FND-0003 · Open runway templates</h3><span className="chip inf">Sponsorship</span></div>
<p className="xs mu">Owner Ana Ribeiro · use of funds: 3 template families (DCF, three-statement, loan schedule)</p>
<dl className="kvs xs" style={{marginTop: "10px"}}><dt>Target</dt><dd className="mono">$30,000.00 — budget for 3 milestones</dd><dt>Pledged</dt><dd className="mono">$12,500.00 — 3 demo pledges, not collected</dd><dt>Available</dt><dd className="mono">$0.00 — nothing collected</dd><dt>Expected return</dt><dd>None. Sponsorship is not an investment.</dd><dt>Refunds</dt><dd>Rules not yet defined</dd></dl>
<div className="bar" style={{marginTop: "10px"}} aria-label="Pledged 42% of target"><i style={{width: "42%"}}></i></div>
<p className="xs mu2" style={{marginTop: "4px"}}>42% pledged (12,500 / 30,000)</p>
<div className="tl xs" style={{marginTop: "10px"}}><div><span className="d ok"></span><div>M1 DCF template · delivered Nov 18</div></div><div><span className="d pri"></span><div>M2 three-statement · in progress</div></div><div><span className="d"></span><div>M3 loan schedule · Feb 2027</div></div></div>
</section>
<section className="card" aria-labelledby="h-op">
<div className="ch"><h3 id="h-op">Open bounties</h3><span className="mono xs mu">2</span></div>
<div className="ev"><span className="sm">BNT-0007 receivables lag</span><span className="sp"></span><span className="chip wa">In review</span></div>
<div className="ev"><span className="sm">BNT-0009 EUR mapping for DS-0111</span><span className="sp"></span><span className="chip ok">Open</span></div>
</section>
</aside>
</div>

<section aria-labelledby="h-fs" className="col" style={{gap: "12px"}}>
<h3 id="h-fs" style={{fontSize: "16px"}}>Funding states</h3>
<div className="g4">
<div className="st"><span className="chip">No opportunities</span><h4>No open bounties match your skills</h4><p>14 bounties exist outside the filters.</p></div>
<div className="st err"><span className="chip bad">Ineligible</span><h4>Requires organisation membership</h4></div>
<div className="st"><span className="chip ol">Deadline passed</span><h4>BNT-0004 closed Nov 1</h4></div>
<div className="st"><span className="chip">Claimed</span><h4>Exclusive claim by another contributor</h4><p>Watch for release on Dec 15.</p></div>
<div className="st err"><span className="chip bad">Submission failed</span><h4>PR not reachable from GeFi</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Re-link repository</span></div>
<div className="st warn"><span className="chip wa">Disputed</span><h4>Contributor disputes rejection</h4><p>Second reviewer assigned.</p></div>
<div className="st"><span className="chip ok">Accepted</span><h4>Review passed</h4><p>Reward: payment integration unavailable.</p></div>
<div className="st"><span className="chip">Withdrawn</span><h4>Sponsor withdrew BNT-0005</h4><p>Reason recorded; no funds involved.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
