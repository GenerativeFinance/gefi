import { StatePanel } from "@/components/m8/state-panel";
import fixture from "@/lib/m8/development-assumption-fixture.json";

const path = "/models/re-development-modeler/compare";
const scenarios = fixture.scenarios;
type Scenario = (typeof scenarios)[number];

function Source({ source, children }: {
  source: { revision: string; path: string };
  children: React.ReactNode;
}) {
  return <a href={`https://github.com/GenerativeFinance/gefi/blob/${source.revision}/${source.path}`}>{children}</a>;
}

function Snapshot({ scenario, side }: { scenario: Scenario; side: string }) {
  const { result, sales, funding } = scenario;
  return (
    <article className="card col" style={{ minWidth: 0 }} aria-labelledby={`development-${side}`}>
      <h3 id={`development-${side}`}>{side}: {scenario.title}</h3>
      <p className="sm" data-testid={`development-${side.toLowerCase()}-status`}>
        {result ? result.status === "blocked_funding" ? "Retained run · funding stopped" : "Retained run · computed"
          : "Draft assumptions · no retained run"}
      </p>
      <dl className="kvs">
        <dt>Assumption version</dt><dd><code title={scenario.assumptionsRevision}>{scenario.assumptionsRevision.slice(0, 12)}</code></dd>
        <dt>Phase completion plan</dt>
        <dd>
          <ul>{scenario.phaseSchedule.map((phase) => (
            <li key={phase.id}>Phase {phase.id.toUpperCase()} · planned completion <time dateTime={phase.completionDate}>{phase.completionDate}</time></li>
          ))}</ul>
        </dd>
        <dt>Sales assumptions</dt>
        <dd>
          <div>Completed units only, with no presales or terminal inventory value.</div>
          {sales.shiftedPhase
            ? <div>Phase {sales.shiftedPhase.toUpperCase()}: {sales.completionDelayMonths} month completion delay and {sales.absorptionDelayMonths} month absorption delay.</div>
            : <div>Original contract timing.</div>}
        </dd>
        <dt>Funding policy</dt>
        <dd>
          <div>Facility-priority fees, interest and principal, then sweep.</div>
          {funding.facilities.map((loan) => (
            <div key={loan.id}>{loan.id}: draws up to commitment, stop on missed mandatory payment, maturity <time dateTime={loan.maturityDate}>{loan.maturityDate}</time>.</div>
          ))}
          {!result && <div>Original facility terms carried forward for comparison. Extended funding periods are unconfirmed.</div>}
        </dd>
        <dt>Planned horizon</dt>
        <dd><time dateTime={scenario.forecastStart}>{scenario.forecastStart}</time> to <time dateTime={scenario.forecastEndExclusive}>{scenario.forecastEndExclusive}</time> (exclusive)</dd>
        <dt>Last observed financing boundary</dt>
        <dd>{result ? <time dateTime={result.financingEndExclusive}>{result.financingEndExclusive}</time> : "Unavailable until a run is recorded"}</dd>
      </dl>
      {result && (
        <div className="col">
          <Source source={result.source}>Open retained result receipt</Source>
          <p className="xs" style={{ overflowWrap: "anywhere" }}>Result SHA-256 <code>{result.sha256}</code></p>
        </div>
      )}
      <details>
        <summary>Recorded input revisions and contract assumptions</summary>
        <h4 className="sm">Contract schedule before scenario delays</h4>
        <ul className="sm">
          {sales.baseContracts.map((contract) => (
            <li key={contract.id}>{contract.id} · Phase {contract.phaseId.toUpperCase()} · <time dateTime={contract.baseMonth}>{contract.baseMonth}</time></li>
          ))}
        </ul>
        <dl className="kvs xs" style={{ overflowWrap: "anywhere" }}>
          <dt>Assumptions</dt><dd><code>{scenario.assumptionsRevision}</code></dd>
          <dt>Phase schedule</dt><dd><code>{scenario.phaseRevision}</code></dd>
          <dt>Sales assumptions</dt><dd><code>{scenario.salesRevision}</code></dd>
          <dt>Funding policy and schedule</dt><dd><code>{scenario.fundingRevision}</code></dd>
        </dl>
      </details>
    </article>
  );
}

export function DevelopmentAssumptionComparison({ leftId, rightId }: {
  leftId?: string | string[];
  rightId?: string | string[];
}) {
  const left = scenarios.find(({ id }) => id === (leftId ?? scenarios[0].id));
  const right = scenarios.find(({ id }) => id === (rightId ?? scenarios[1].id));

  return (
    <section className="card col" aria-labelledby="development-compare">
      <h2 id="development-compare">Development assumption comparison</h2>
      <p>Public synthetic scenarios. Retained runs keep the assumptions recorded when they ran.</p>
      <nav className="row" aria-label="Left scenario">
        <b className="sm">Left scenario</b>
        {scenarios.map(({ id, title }) => (
          <a className={id === left?.id ? "btn p" : "btn"} key={id} aria-current={id === left?.id ? "true" : undefined}
            href={`${path}?${new URLSearchParams({ developmentLeft: id, developmentRight: right?.id ?? scenarios[1].id })}`}>{title}</a>
        ))}
      </nav>
      <nav className="row" aria-label="Right scenario">
        <b className="sm">Right scenario</b>
        {scenarios.map(({ id, title }) => (
          <a className={id === right?.id ? "btn p" : "btn"} key={id} aria-current={id === right?.id ? "true" : undefined}
            href={`${path}?${new URLSearchParams({ developmentLeft: left?.id ?? scenarios[0].id, developmentRight: id })}`}>{title}</a>
        ))}
      </nav>
      {left && right ? (
        <>
          <p data-testid="development-assumption-differences" className="sm">
            {left.assumptionsRevision !== right.assumptionsRevision ? "Distinct assumption versions." : "Same assumption version."}
            {" "}Phase schedule {left.phaseRevision === right.phaseRevision ? "matches" : "differs"}.
            {" "}Sales assumptions {left.salesRevision === right.salesRevision ? "match" : "differ"}.
            {" "}Funding policy and schedule {left.fundingRevision === right.fundingRevision ? "match" : "differ"}.
            {" "}Planned horizon {left.forecastEndExclusive === right.forecastEndExclusive ? "matches" : "differs"}.
          </p>
          <div className="col">
            <Snapshot scenario={left} side="Left" />
            <Snapshot scenario={right} side="Right" />
          </div>
        </>
      ) : (
        <StatePanel title="Recorded scenario unavailable" tone="warning">
          Choose two scenarios to compare their recorded assumptions.
        </StatePanel>
      )}
      <Source source={fixture.datedReadback}>Inspect the pinned financing-boundary evidence</Source>
    </section>
  );
}
