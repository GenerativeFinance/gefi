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
import {
  EVIDENCE_CARDS,
  MAX_CHANGE_REQUESTS,
  PLEDGE_AGREEMENTS,
  PLEDGE_SPONSORS,
  REVIEW_CHECKS,
  changeRequestsUsed,
  evaluatePledge,
  replayToReview,
  searchBounties,
  sponsorshipStages,
  stillUncommitted,
  type BoardState,
  type PledgeOutcome,
} from "@/lib/m8/g09-decisions";
import { keepDraftPledge } from "@/lib/m8/funding-draft-memory";
import { Icon } from "./icon";
import { BoardStateNotice } from "./g09-board";
import { ExactValuesChart, useBrowserOffline } from "./g09-client";
import styles from "./funding-programme.module.css";
import g09 from "./g09-board.module.css";

/** Labelled demo states chosen with `?state=<screen>.<key>`, one per board screen shown inside this component. */
export type ProgrammeStates = Partial<Record<"sponsorship" | "bounties" | "claim" | "review", BoardState>>;
/** Offline wording per screen, shown when the browser really reports offline. */
export type ProgrammeOffline = Partial<Record<"sponsorship" | "bounties" | "claim", BoardState>>;
type JourneyTarget = { bountyId: string; mode: "draft" | "review"; nonce: number };

const date = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** #110: one view per funding instrument, with derived amounts and a simulated bounty journey. */
export function FundingProgramme({ instrument = "task_bounty", bounty, step, states = {}, offline = {} }: {
  instrument?: InstrumentKey; bounty?: string; step?: "review"; states?: ProgrammeStates; offline?: ProgrammeOffline;
} = {}) {
  const [key, setKey] = useState<InstrumentKey>(instrument);
  const known = BOUNTIES.some((b) => b.id === bounty) ? bounty! : "BNT-0009";
  const [target, setTarget] = useState<JourneyTarget>({ bountyId: known, mode: step === "review" && known !== "BNT-0009" ? "review" : "draft", nonce: 0 });
  const open = (bountyId: string, mode: JourneyTarget["mode"]) => setTarget((t) => ({ bountyId, mode, nonce: t.nonce + 1 }));
  const view = INSTRUMENT_VIEWS.find((v) => v.key === key)!;
  return (
    <section className="card col" aria-labelledby="fp-title" data-testid="funding-programme">
      <h2 className="b" id="fp-title" tabIndex={-1}>Terms and amounts by instrument</h2>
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
        {key === "rd_sponsorship" && <SponsorshipView demo={states.sponsorship ?? null} offline={offline.sponsorship} />}
        <div hidden={key !== "task_bounty"} className="col" style={{ display: key === "task_bounty" ? undefined : "none", gap: 14 }}>
          <BountyList demo={states.bounties ?? null} offline={offline.bounties} onOpen={open} />
          <BountyJourney key={`${target.bountyId}-${target.mode}-${target.nonce}`} target={target} demo={states.claim ?? states.review ?? null} offline={offline.claim} />
        </div>
        {key === "licence_revenue" && (
          <p className="sm">
            Licence terms and provider usage are on <Link href="/data">Data</Link>. Revenue statements and payouts
            are planned; no revenue amount is shown until a metering service exists.
          </p>
        )}
        {key === "investment" && (
          <div className="st warn" data-testid="investment-planned">
            <p className="sm"><Link href="/funding/investment">Read what is needed first</Link>: the held decision on an investment product.</p>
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

function SponsorshipView({ demo, offline: offlineState }: { demo: BoardState | null; offline?: BoardState }) {
  const p = SPONSORSHIP;
  const { rows, checks, committedShare, excluded } = sponsorshipAmounts(p);
  const isOffline = useBrowserOffline();
  const notice = demo ?? (isOffline ? offlineState : undefined);
  const stages = sponsorshipStages(p);
  if (demo?.key === "denied")
    return (
      <section className="col" aria-labelledby="fp-sp" style={{ gap: 12 }}>
        <h4 className="b" id="fp-sp" tabIndex={-1}>{p.id} · {p.title}</h4>
        <BoardStateNotice state={demo} demo headingLevel={4} alert testId="sponsorship-state" />
      </section>
    );
  return (
    <section className="col" aria-labelledby="fp-sp" style={{ gap: 12 }}>
      <h4 className="b" id="fp-sp" tabIndex={-1}>{p.id} · {p.title}</h4>
      {notice && (
        <BoardStateNotice state={notice} demo={!!demo} headingLevel={5} testId="sponsorship-state" href={notice.key === "offline" || notice.key === "withdrawn" ? null : undefined}>
          {demo?.key === "recorded" && (
            <p className="xs" data-testid="sponsorship-recorded-note">
              Example only: no pledge service exists, so PLG-05 was not recorded. The amounts, chart and pledges below are
              the demo record and still read committed {formatUsdCents(rows[1].cents)} ({committedShare}% of target).
            </p>
          )}
        </BoardStateNotice>
      )}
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
      <ExactValuesChart
        testId="sponsorship-chart"
        title={`${p.id} amounts by stage`}
        period="As at 1 Dec 2026 (demo date)"
        labels={stages.map((s) => s.label)}
        series={[{ name: p.id, values: stages.map((s) => s.cents) }]}
        format={(c) => formatUsdCents(c)}
        note={`Committed (${formatUsdCents(stages[2].cents)}) is ${committedShare}% of the ${formatUsdCents(stages[0].cents)} target. ${excluded.map((e) => `${e.id}, ${formatUsdCents(e.cents)}, has no agreement and is not counted.`).join(" ")} Available and Paid are USD 0.00 because collection and payout are not implemented.`}
      />
      <PledgeForm />
      <p className="sm">
        <Link href="/funding/collection">Why nothing is collected</Link> · <Link href="/funding/payouts">What a payout would need</Link> ·{" "}
        <Link href="/funding/requests">Your requests and pledges</Link>
      </p>
    </section>
  );
}

/** G09-S04 draft pledge: a preview kept in this tab. It changes no total and records nothing. */
function PledgeForm() {
  const [values, setValues] = useState({ sponsor: PLEDGE_SPONSORS[0] as string, amount: "", agreement: "draft" });
  const [outcome, setOutcome] = useState<PledgeOutcome | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusTick && outcome && outcome.kind !== "draft") summary.current?.focus();
  }, [focusTick, outcome]);
  const room = stillUncommitted();
  const errors = outcome?.kind === "invalid" ? outcome.errors : {};
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));
  return (
    <form
      className="card col"
      noValidate
      aria-labelledby="fp-pledge"
      onSubmit={(e) => {
        e.preventDefault();
        const next = evaluatePledge(values);
        setOutcome(next);
        if (next.kind === "draft") keepDraftPledge({ sponsor: values.sponsor, cents: next.cents, agreement: values.agreement as "draft" | "none", to: `${SPONSORSHIP.id} ${SPONSORSHIP.title}` });
        setFocusTick((n) => n + 1);
      }}
    >
      <h5 className="b" id="fp-pledge">Draft a pledge · kept in this tab</h5>
      <p className="xs mu">A draft pledge is not recorded and changes no total. No pledge service exists, and nothing is collected.</p>
      {outcome && outcome.kind !== "draft" && (
        <div ref={summary} tabIndex={-1} role="alert" className="call bad col" style={{ alignItems: "stretch" }} data-testid="pledge-refused">
          <h6 className="sm b">{outcome.kind === "refused" ? outcome.title : `${Object.keys(outcome.errors).length === 1 ? "1 problem" : `${Object.keys(outcome.errors).length} problems`} to fix`}</h6>
          <p className="sm">{outcome.kind === "refused" ? outcome.message : Object.values(outcome.errors).join(" ")}</p>
        </div>
      )}
      <label className="sm b" htmlFor="pl-sponsor">Pledging as</label>
      <select id="pl-sponsor" className="btn" value={values.sponsor} onChange={(e) => set("sponsor", e.target.value)} aria-invalid={!!errors.sponsor}>
        {PLEDGE_SPONSORS.map((s) => <option key={s}>{s}</option>)}
      </select>
      <label className="sm b" htmlFor="pl-amount">Pledge amount (USD)</label>
      <p className="xs mu" id="pl-amount-hint">Enter an amount above 0 and at most {formatUsdCents(room)}, the amount still uncommitted, for example 2500 or 2,500.00.</p>
      <input id="pl-amount" className="btn" inputMode="decimal" maxLength={20} value={values.amount} aria-describedby="pl-amount-hint"
        aria-invalid={!!errors.pamount || outcome?.kind === "refused"} onChange={(e) => set("amount", e.target.value)} style={{ textAlign: "left" }} />
      <label className="sm b" htmlFor="pl-agreement">Agreement</label>
      <select id="pl-agreement" className="btn" value={values.agreement} onChange={(e) => set("agreement", e.target.value)} aria-invalid={!!errors.agreement}>
        {Object.entries(PLEDGE_AGREEMENTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button type="submit" className="btn p wrap" style={{ alignSelf: "flex-start", minHeight: 44 }}>Keep a draft pledge</button>
      <div role="status" data-testid="pledge-status">
        {outcome?.kind === "draft" && (
          <div className="call inf col" style={{ alignItems: "stretch" }}>
            <p className="sm b">Draft pledge kept in this tab. The totals above did not change.</p>
            <p className="sm">{outcome.message}</p>
            <Link href="/funding/requests" className="btn s wrap" style={{ alignSelf: "flex-start", minHeight: 44 }}>See your pledges</Link>
          </div>
        )}
      </div>
    </form>
  );
}

function BountyList({ demo, offline: offlineState, onOpen }: { demo: BoardState | null; offline?: BoardState; onOpen: (id: string, mode: "draft" | "review") => void }) {
  // The board's "Closed only" and "Empty filter" states are the real filter outcomes.
  const [filter, setFilter] = useState<BountyFilter>(demo?.key === "closed" ? "closed" : demo?.key === "nomatch" ? "disputed" : "all");
  const [query, setQuery] = useState("");
  const filterControl = useRef<HTMLSelectElement>(null);
  const filtered = bountyTotals(BOUNTIES, filter);
  const shownRows = searchBounties(filtered.shown, query);
  const t = { ...filtered, shown: shownRows, hiddenCount: filtered.platformCount - shownRows.length, shownPledgedCents: shownRows.reduce((sum, b) => sum + b.budgetCents, 0) };
  const isOffline = useBrowserOffline();
  const notice = demo && !["closed", "nomatch", "all"].includes(demo.key) ? demo : isOffline ? offlineState : undefined;
  return (
    <section className="col" aria-labelledby="fp-bl" style={{ gap: 10 }}>
      <h4 className="b" id="fp-bl" tabIndex={-1}>Bounties on Atlas Runway Plan</h4>
      {notice && (
        <BoardStateNotice state={notice} demo={!!demo} headingLevel={5} testId="bounties-state"
          href={notice.key === "ineligible" ? "/funding?bounty=BNT-0007&state=claim.ineligible#fp-j" : null} />
      )}
      <p className="sm" data-testid="bounty-platform-total">
        Platform: {t.platformCount} bounties. {t.liveCount} are open, claimed or in review, with{" "}
        {formatUsdCents(t.livePledgedCents)} in demo pledges. None is escrowed.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="sm b" htmlFor="fp-filter">Show</label>
        <select ref={filterControl} id="fp-filter" className="btn" value={filter} onChange={(e) => setFilter(e.target.value as BountyFilter)}>
          {Object.entries(BOUNTY_FILTERS).map(([value, f]) => <option key={value} value={value}>{f.label}</option>)}
        </select>
        <label className="sm b" htmlFor="fp-search">Search bounties</label>
        <input id="fp-search" className="btn" type="search" value={query} autoComplete="off" style={{ textAlign: "left", minHeight: 44 }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setQuery(""); } }} />
        <span className="sm mu" role="status" data-testid="bounty-shown">
          Showing {t.shown.length} of {t.platformCount}
        </span>
      </div>
      {t.shown.length === 0 ? (
        <div className="st" data-testid="bounty-filter-empty">
          <h5 className="sm b">No bounty matches “{query.trim() && filtered.shown.length ? query.trim() : BOUNTY_FILTERS[filter].label}”</h5>
          <p className="sm mu">
            {t.hiddenCount} bounties exist outside this filter. This is an empty filter, not an empty platform.
          </p>
          <button className="btn s" type="button" onClick={() => { setFilter("all"); setQuery(""); filterControl.current?.focus(); }}>Show all bounties</button>
        </div>
      ) : (
        <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-bl">
          <table className={`tbl ${styles.stack}`}>
            <caption id="cap-bl">{BOUNTY_FILTERS[filter].label} · {formatUsdCents(t.shownPledgedCents)} in budgets shown</caption>
            <thead>
              <tr><th scope="col">Bounty</th><th scope="col">Status</th><th scope="col">Budget</th><th scope="col">Deadline</th><th scope="col">Claim</th><th scope="col">Notes</th><th scope="col">Action</th></tr>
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
                  <td data-label="Action">
                    {b.id === "BNT-0007" ? (
                      <div className={g09.actionsCol}>
                        <button type="button" className="btn s wrap" aria-label={`Open review, ${b.id}`} onClick={() => onOpen(b.id, "review")}>Open review</button>
                        <button type="button" className="btn s wrap" aria-label={`Try the simulated journey, ${b.id}`} onClick={() => onOpen(b.id, "draft")}>Try the simulated journey</button>
                      </div>
                    ) : (
                      <span className="xs mu">{b.id === "BNT-0009" ? "Shown in the journey below" : "None"}</span>
                    )}
                  </td>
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

function BountyJourney({ target, demo, offline: offlineState }: { target: JourneyTarget; demo: BoardState | null; offline?: BoardState }) {
  const source = BOUNTIES.find((b) => b.id === target.bountyId)!;
  const begin = () => (target.mode === "review" ? replayToReview(source) : startJourney(source, "draft"));
  const [journey, setJourney] = useState<Journey>(begin);
  const [actor, setActor] = useState(target.mode === "review" ? "tomas" : "sponsor");
  const [artifact, setArtifact] = useState(ARTIFACTS[0].id);
  // Bumped after every action so focus moves to the result even when two actions land in one render.
  const [focusTick, setFocusTick] = useState(0);
  const result = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const isOffline = useBrowserOffline();
  useEffect(() => {
    if (focusTick) result.current?.focus();
  }, [focusTick]);
  useEffect(() => {
    // Opened from a row action: focus lands on the heading of the opened screen.
    if (!target.nonce) return;
    (target.mode === "review" ? reviewHeading.current : heading.current)?.focus();
  }, [target]);
  const b = journey.bounty;
  const last = journey.log.at(-1);
  const actions = availableActions(journey);
  const reward = rewardState(journey);
  const current = STEPS.findIndex((s) => !s.reached.includes(journey.status));
  const chosen = ARTIFACTS.find((a) => a.id === artifact)!;
  const inReview = ["submitted", "changes_requested", "accepted", "rejected", "disputed"].includes(journey.status);
  const round = journey.submissions.length;
  const notice = demo ?? (isOffline ? offlineState : undefined);

  function run(type: (typeof actions)[number]) {
    const action = type === "submit" ? { type, artifact } : { type };
    setJourney((j) => act(j, actor, action as Parameters<typeof act>[2]));
    setFocusTick((n) => n + 1);
  }

  return (
    <section className="card col" aria-labelledby="fp-j" style={{ gap: 12 }} data-testid="bounty-journey" data-bounty={b.id}>
      <h4 className="b" id="fp-j" ref={heading} tabIndex={-1}>Simulated journey · {b.id} {b.title}</h4>
      <div className="call sim">
        <Icon name="info" size={14} />
        <span className="sm">
          <b>Simulation in this tab.</b> “Act as” chooses which demo participant the simulation speaks for. It does
          not change your own access. Nothing is sent, escrowed or paid, and refreshing starts again.
        </span>
      </div>
      {notice && <BoardStateNotice state={notice} demo={!!demo} headingLevel={5} testId="journey-state" href={null} />}
      {target.mode === "review" && (
        <p className="xs mu" data-testid="journey-replayed">
          Opened at the review: steps 1 to 4 were replayed in this simulation under the same rules, so the log shows how
          submission 1 got here. Nothing was recorded or sent.
        </p>
      )}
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
      {reward && <p className="sm" data-testid="journey-reward"><b>{reward}</b> This is a review outcome in a simulation, not an award. <Link href="/funding/payouts">What a payout would need</Link>.</p>}
      {inReview && (
        <section className="col" aria-labelledby="fp-review" style={{ gap: 8 }} data-testid="journey-review">
          <h5 className="b" id="fp-review" ref={reviewHeading} tabIndex={-1}>Review the submission · {b.id}</h5>
          <dl className="kvs sm">
            <dt>Status</dt><dd>{STATUS_LABEL[journey.status]} · round {round}</dd>
            <dt>Reviewer</dt><dd>{journey.reviewer ?? "Tomás Weber (demo)"} · {journey.reviewer === "Second reviewer (demo)" ? "assigned for disputes" : "model owner for MDL-0007"}</dd>
            <dt>Change requests</dt><dd data-testid="journey-changes">{changeRequestsUsed(journey)} of {MAX_CHANGE_REQUESTS} used</dd>
            <dt>Reward</dt><dd className="mono">{formatUsdCents(b.budgetCents)} demo pledge · not escrowed</dd>
          </dl>
          {journey.submissions.some((sub) => sub.artifact.startsWith("PR #212")) && (
            <div className="tw" role="region" tabIndex={0} aria-labelledby="fp-checks-cap">
              <table className={`tbl fit ${g09.stack}`}>
                <caption id="fp-checks-cap" className={g09.caption}>Checks on PR #212 @ 5be0d14</caption>
                <thead><tr><th scope="col">Check</th><th scope="col">Bound to</th><th scope="col">Result</th></tr></thead>
                <tbody>
                  {REVIEW_CHECKS.map((c) => (
                    <tr key={c.check}><th scope="row">{c.check}</th><td data-label="Bound to">{c.boundTo}</td><td data-label="Result">{c.result}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="xs mu">An accepted submission records a review outcome only. Award and payment are held decisions; nothing is paid here.</p>
        </section>
      )}
      <div className={styles.controls}>
        <div className="col">
          <label className="sm b" htmlFor="fp-actor">Act as (demo participant)</label>
          <select id="fp-actor" className="btn" value={actor} aria-describedby="fp-actor-hint" onChange={(e) => setActor(e.target.value)}>
            {PARTICIPANTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <p className="xs mu" id="fp-actor-hint">{PARTICIPANTS.find((p) => p.id === actor)?.detail}</p>
        </div>
      </div>
      {actions.includes("submit") && (
        <fieldset className={g09.journeyCards}>
          <legend>Artifact to submit</legend>
          {ARTIFACTS.map((a) => {
            const card = EVIDENCE_CARDS[a.id];
            return (
              <label key={a.id} className={g09.evidenceCard}>
                <input type="radio" name="fp-artifact" value={a.id} checked={artifact === a.id} onChange={() => setArtifact(a.id)} aria-describedby={`fp-art-${a.id}`} />
                <span className="col" style={{ gap: 4 }}>
                  <span className="sm b">{a.label}</span>
                  <span className={`chip ${a.reachable ? "ok" : "bad"}`} style={{ alignSelf: "flex-start" }}>{a.reachable ? "Readable" : "Not readable"}</span>
                  <span className="xs" id={`fp-art-${a.id}`}>
                    Covers: {card.covers}. Bound to: {card.boundTo}. Check: {card.check}.{card.off ? ` ${card.off}` : ""}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {actions.includes("submit") && (
        <p className="sm" data-testid="journey-evidence">
          {chosen.reachable
            ? <><b>Evidence attached · not yet submitted.</b> {chosen.label} is selected and readable. The reviewer has not been asked yet.{journey.claimant ? ` The claim by ${journey.claimant} is exclusive until ${date(b.deadline)}.` : ""}</>
            : <><b>Not readable.</b> {chosen.label} can be selected, but submitting it will be refused. Your claim is kept.</>}
        </p>
      )}
      <div className={`acts ${g09.actionsCol}`} role="group" aria-label="Simulated actions">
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
          <div className="tw" role="region" tabIndex={0} aria-labelledby="fp-log-cap">
            <table className={`tbl fit ${g09.stack}`} data-testid="journey-log">
              <caption id="fp-log-cap" className={g09.caption}>Every simulated action in order, with who took it and the status after it</caption>
              <thead><tr><th scope="col">Step</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Outcome</th><th scope="col">Status after</th></tr></thead>
              <tbody>
                {journey.log.map((e) => (
                  <tr key={e.seq}>
                    <th scope="row">{e.seq}</th>
                    <td data-label="Who">{e.actor}</td>
                    <td data-label="Action">{ACTION_LABEL[e.action]}</td>
                    <td data-label="Outcome">{e.outcome === "done" ? "Done" : `Refused (${e.outcome.replace("_", " ")})`} · {e.message}</td>
                    <td data-label="Status after">{STATUS_LABEL[e.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
