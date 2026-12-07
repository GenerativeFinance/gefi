"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatUsdCents } from "@/lib/m8/funding-brief";
import {
  ACTION_LABEL,
  ARTIFACTS,
  BOUNTIES,
  BOUNTY_FILTERS,
  INSTRUMENT_VIEWS,
  INVESTMENT_PREREQUISITES,
  PARTICIPANTS,
  SPONSORSHIP,
  STATUS_LABEL,
  act,
  availableActions,
  bountyTotals,
  rewardState,
  sponsorshipAmounts,
  startJourney,
  type BountyFilter,
  type BountyStatus,
  type InstrumentKey,
  type Journey,
} from "@/lib/m8/funding-programme";
import { Icon } from "./icon";
import styles from "./funding-programme.module.css";

const date = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** #110: one view per funding instrument, with derived amounts and a simulated bounty journey. */
export function FundingProgramme() {
  const [key, setKey] = useState<InstrumentKey>("task_bounty");
  const view = INSTRUMENT_VIEWS.find((v) => v.key === key)!;
  return (
    <section className="card col" aria-labelledby="fp-title" data-testid="funding-programme">
      <h2 className="b" id="fp-title">Funding instruments</h2>
      <p className="sm mu">
        Each instrument pays for something different. Choose one to see its terms, its amounts and what is not
        available yet. None of them is an investment.
      </p>
      <div className={styles.picker} role="group" aria-label="Funding instrument">
        {INSTRUMENT_VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            className={`btn${v.key === key ? " p" : ""}`}
            aria-pressed={v.key === key}
            aria-controls="fp-view"
            onClick={() => setKey(v.key)}
          >
            {v.label}
            <span className="xs" style={{ opacity: 0.8 }}> · {v.status}</span>
          </button>
        ))}
      </div>
      <section id="fp-view" className="col" aria-labelledby="fp-view-title" style={{ gap: 14 }} data-testid={`instrument-${key}`}>
        <h3 className="b" id="fp-view-title">{view.label}</h3>
        <dl className="kvs sm">
          <dt>What it pays for</dt><dd>{view.pays}</dd>
          <dt>What it is not</dt><dd>{view.notThis}</dd>
          <dt>Status</dt><dd>{view.status}</dd>
          <dt>Not available here</dt><dd data-testid="instrument-unavailable">{view.unavailable.join(" · ")}</dd>
        </dl>
        {key === "rd_sponsorship" && <SponsorshipView />}
        <div hidden={key !== "task_bounty"} className="col" style={{ display: key === "task_bounty" ? undefined : "none", gap: 14 }}>
          <BountyList />
          <BountyJourney />
        </div>
        {key === "licence_revenue" && (
          <p className="sm">
            Licence terms and provider usage are on <Link href="/data">Data</Link>. Revenue statements and payouts
            are planned; no revenue amount is shown until a metering service exists.
          </p>
        )}
        {key === "investment" && (
          <div className="st warn" data-testid="investment-planned">
            <h4 className="sm b">Planned and undefined: no contribution is possible</h4>
            <p className="sm mu">Before anything here can be designed further, GeFi needs:</p>
            <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
              {INVESTMENT_PREREQUISITES.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <p className="sm mu">No return, yield or performance figure is shown, and none is implied.</p>
          </div>
        )}
      </section>
    </section>
  );
}

function SponsorshipView() {
  const p = SPONSORSHIP;
  const { rows, checks, committedShare, excluded } = sponsorshipAmounts(p);
  return (
    <section className="col" aria-labelledby="fp-sp" style={{ gap: 12 }}>
      <h4 className="b" id="fp-sp">{p.id} · {p.title}</h4>
      <dl className="kvs sm">
        <dt>Owner</dt><dd>{p.owner}</dd>
        <dt>Use of funds</dt><dd>{p.useOfFunds}</dd>
        <dt>Reporting</dt><dd>{p.reporting}</dd>
        <dt>Refunds and withdrawal</dt><dd>{p.refunds}</dd>
        <dt>Expected return</dt><dd>None. Sponsorship is not an investment.</dd>
      </dl>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-sp-amounts">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-sp-amounts">Amounts for {p.id}, derived from its milestones and pledges</caption>
          <thead><tr><th scope="col">Measure</th><th scope="col">Amount</th><th scope="col">Definition</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-testid={`amount-${r.key}`}>
                <th scope="row">{r.label}</th>
                <td data-label="Amount" className="mono">{formatUsdCents(r.cents)}</td>
                <td data-label="Definition">{r.definition}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bar" aria-hidden="true"><i style={{ width: `${committedShare}%` }} /></div>
      <p className="xs mu" data-testid="committed-share">
        {committedShare}% of target committed ({formatUsdCents(rows[1].cents)} of {formatUsdCents(rows[0].cents)}).
        {excluded.length > 0 &&
          ` Not counted: ${excluded.map((e) => `${e.id}, ${formatUsdCents(e.cents)} from ${e.sponsor}, has no agreement`).join("; ")}.`}
      </p>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-sp-ms">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-sp-ms">Milestones</caption>
          <thead><tr><th scope="col">Milestone</th><th scope="col">Budget</th><th scope="col">Due</th><th scope="col">State</th></tr></thead>
          <tbody>
            {p.milestones.map((m) => (
              <tr key={m.id}>
                <th scope="row">{m.id} {m.title}</th>
                <td data-label="Budget" className="mono">{formatUsdCents(m.budgetCents)}</td>
                <td data-label="Due">{date(m.due)}</td>
                <td data-label="State">{m.state === "delivered" ? "Delivered · payout unavailable" : m.state === "in_progress" ? "In progress" : "Planned"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-sp-pl">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-sp-pl">Demo pledges</caption>
          <thead><tr><th scope="col">Pledge</th><th scope="col">Sponsor</th><th scope="col">Amount</th><th scope="col">Agreement</th></tr></thead>
          <tbody>
            {p.pledges.map((pl) => (
              <tr key={pl.id}>
                <th scope="row">{pl.id}</th>
                <td data-label="Sponsor">{pl.sponsor}</td>
                <td data-label="Amount" className="mono">{formatUsdCents(pl.amountCents)}</td>
                <td data-label="Agreement">{pl.agreement === "draft" ? "Draft agreement · counted as committed" : "None · not counted"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="col" aria-labelledby="fp-checks" style={{ gap: 4 }}>
        <h5 className="sm b" id="fp-checks">Checked</h5>
        <ul className="sm" style={{ margin: 0, paddingLeft: 18 }} data-testid="amount-checks">
          {checks.map((c) => (
            <li key={c.label}>{c.holds ? "Holds" : "Fails"}: {c.label}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function BountyList() {
  const [filter, setFilter] = useState<BountyFilter>("all");
  const filterControl = useRef<HTMLSelectElement>(null);
  const t = bountyTotals(BOUNTIES, filter);
  return (
    <section className="col" aria-labelledby="fp-bl" style={{ gap: 10 }}>
      <h4 className="b" id="fp-bl">Bounties on Atlas Runway Plan</h4>
      <p className="sm" data-testid="bounty-platform-total">
        Platform: {t.platformCount} bounties. {t.liveCount} are open, claimed or in review, with{" "}
        {formatUsdCents(t.livePledgedCents)} in demo pledges. None is escrowed.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="sm b" htmlFor="fp-filter">Show</label>
        <select ref={filterControl} id="fp-filter" className="btn" value={filter} onChange={(e) => setFilter(e.target.value as BountyFilter)}>
          {Object.entries(BOUNTY_FILTERS).map(([value, f]) => <option key={value} value={value}>{f.label}</option>)}
        </select>
        <span className="sm mu" role="status" data-testid="bounty-shown">
          Showing {t.shown.length} of {t.platformCount}
        </span>
      </div>
      {t.shown.length === 0 ? (
        <div className="st" data-testid="bounty-filter-empty">
          <h5 className="sm b">No bounty matches “{BOUNTY_FILTERS[filter].label}”</h5>
          <p className="sm mu">
            {t.hiddenCount} bounties exist outside this filter. This is an empty filter, not an empty platform.
          </p>
          <button className="btn s" type="button" onClick={() => { setFilter("all"); filterControl.current?.focus(); }}>Show all bounties</button>
        </div>
      ) : (
        <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-bl">
          <table className={`tbl ${styles.stack}`}>
            <caption id="cap-bl">{BOUNTY_FILTERS[filter].label} · {formatUsdCents(t.shownPledgedCents)} in budgets shown</caption>
            <thead>
              <tr><th scope="col">Bounty</th><th scope="col">Status</th><th scope="col">Budget</th><th scope="col">Deadline</th><th scope="col">Claim</th><th scope="col">Notes</th></tr>
            </thead>
            <tbody>
              {t.shown.map((b) => (
                <tr key={b.id} data-testid={`bounty-${b.id}`}>
                  <th scope="row">{b.id} {b.title}</th>
                  <td data-label="Status">{STATUS_LABEL[b.status]}</td>
                  <td data-label="Budget" className="mono">{formatUsdCents(b.budgetCents)}</td>
                  <td data-label="Deadline">{date(b.deadline)}</td>
                  <td data-label="Claim">{b.claim === "exclusive" ? "Exclusive" : "Competitive"}{b.claimant ? ` · ${b.claimant}` : ""}</td>
                  <td data-label="Notes">{b.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const STEPS: { label: string; reached: readonly BountyStatus[] }[] = [
  { label: "Sponsor posts", reached: ["open", "claimed", "submitted", "changes_requested", "accepted", "rejected", "disputed"] },
  { label: "Contributor claims", reached: ["claimed", "submitted", "changes_requested", "accepted", "rejected", "disputed"] },
  { label: "Contributor submits", reached: ["submitted", "changes_requested", "accepted", "rejected", "disputed"] },
  { label: "Reviewer decides", reached: ["accepted", "rejected", "disputed"] },
  { label: "Outcome", reached: ["accepted"] },
];

function BountyJourney() {
  const source = BOUNTIES.find((b) => b.id === "BNT-0009")!;
  const [journey, setJourney] = useState<Journey>(() => startJourney(source, "draft"));
  const [actor, setActor] = useState("sponsor");
  const [artifact, setArtifact] = useState(ARTIFACTS[0].id);
  // Bumped after every action so focus moves to the result even when two actions land in one render.
  const [focusTick, setFocusTick] = useState(0);
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusTick) result.current?.focus();
  }, [focusTick]);
  const b = journey.bounty;
  const last = journey.log.at(-1);
  const actions = availableActions(journey);
  const reward = rewardState(journey);
  const current = STEPS.findIndex((s) => !s.reached.includes(journey.status));

  function run(type: (typeof actions)[number]) {
    const action = type === "submit" ? { type, artifact } : { type };
    setJourney((j) => act(j, actor, action as Parameters<typeof act>[2]));
    setFocusTick((n) => n + 1);
  }

  return (
    <section className="card col" aria-labelledby="fp-j" style={{ gap: 12 }} data-testid="bounty-journey">
      <h4 className="b" id="fp-j">Simulated journey · {b.id} {b.title}</h4>
      <div className="call sim">
        <Icon name="info" size={14} />
        <span className="sm">
          <b>Simulation in this tab.</b> “Act as” chooses which demo participant the simulation speaks for. It does
          not change your own access. Nothing is sent, escrowed or paid, and refreshing starts again.
        </span>
      </div>
      <dl className="kvs sm">
        <dt>Sponsor</dt><dd>{b.sponsor}</dd>
        <dt>Budget</dt><dd className="mono">{formatUsdCents(b.budgetCents)} demo pledge · not escrowed</dd>
        <dt>Deliverables</dt><dd>{b.deliverables}</dd>
        <dt>Eligibility</dt><dd>{b.eligibility} · {b.claim === "exclusive" ? "exclusive claim" : "competitive submissions"}</dd>
        <dt>Evaluation</dt><dd>{b.evaluation}</dd>
        <dt>Acceptance</dt><dd>{b.acceptance}</dd>
        <dt>Deadline</dt><dd>{date(b.deadline)}</dd>
        <dt>Rights</dt><dd>{b.rights}</dd>
        <dt>Disputes</dt><dd>{b.disputes}</dd>
      </dl>
      <ol className="steps" aria-label="Bounty journey" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {STEPS.map((s, i) => (
          <li key={s.label} className={`stp${current === -1 || i < current ? " done" : i === current ? " on" : ""}`} aria-current={i === current ? "step" : undefined}>
            <b>{i + 1}</b>{s.label}
          </li>
        ))}
      </ol>
      <p className="sm" data-testid="journey-status"><b>Status:</b> {STATUS_LABEL[journey.status]}{journey.claimant ? ` · claimant ${journey.claimant}` : ""}</p>
      {reward && <p className="sm" data-testid="journey-reward"><b>{reward}</b></p>}
      <div className={styles.controls}>
        <div className="col">
          <label className="sm b" htmlFor="fp-actor">Act as (demo participant)</label>
          <select id="fp-actor" className="btn" value={actor} aria-describedby="fp-actor-hint" onChange={(e) => setActor(e.target.value)}>
            {PARTICIPANTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <p className="xs mu" id="fp-actor-hint">{PARTICIPANTS.find((p) => p.id === actor)?.detail}</p>
        </div>
        {actions.includes("submit") && (
          <div className="col">
            <label className="sm b" htmlFor="fp-artifact">Artifact to submit</label>
            <select id="fp-artifact" className="btn" value={artifact} onChange={(e) => setArtifact(e.target.value)}>
              {ARTIFACTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="acts" role="group" aria-label="Simulated actions">
        {actions.map((type) => (
          <button key={type} type="button" className="btn" onClick={() => run(type)}>{ACTION_LABEL[type]}</button>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() => {
            setJourney(startJourney(source, "draft"));
            setActor("sponsor");
            setArtifact(ARTIFACTS[0].id);
            setFocusTick((n) => n + 1);
          }}
        >
          Restart the simulation
        </button>
      </div>
      {actions.length === 0 && <p className="sm mu">No further action applies to “{STATUS_LABEL[journey.status]}”.</p>}
      <div
        ref={result}
        tabIndex={-1}
        role="status"
        className={`call ${last && last.outcome !== "done" ? "bad" : "inf"}`}
        data-testid="journey-result"
        data-outcome={last?.outcome ?? "none"}
      >
        <span className="sm">
          {last
            ? `${last.outcome === "done" ? "Done" : "Refused"} · ${last.actor}: ${last.message}`
            : "Nothing has happened yet. Act as the sponsor and post the bounty."}
        </span>
      </div>
      {journey.log.length > 0 && (
        <details>
          <summary className="sm">Simulation log · {journey.log.length} {journey.log.length === 1 ? "step" : "steps"}</summary>
          <ol className="sm" data-testid="journey-log" style={{ paddingLeft: 18 }}>
            {journey.log.map((e) => (
              <li key={e.seq}>
                {e.actor} · {ACTION_LABEL[e.action]} · {e.outcome === "done" ? "done" : `refused (${e.outcome.replace("_", " ")})`} · {e.message}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
