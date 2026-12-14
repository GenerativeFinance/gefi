import Form from "next/form";
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { SpinOffReference } from "@/components/m8/spin-off-reference";
import { RecordedMetric } from "@/components/m8/recorded-metric";
import { OptionsResearchEvidence } from "@/components/m8/options-research-evidence";
import { EvaluationSelectedRun } from "@/components/m8/evaluation-selected-run";
import { MortgageOutcomeEvidence } from "@/components/m8/mortgage-outcome-evidence";
import { YieldCurveEvidence } from "@/components/m8/yield-curve-evidence";
import evidence from "@/lib/m8/evaluation-evidence.json";
import { MergerDealTimeline } from "@/components/m8/merger-deal-timeline";
import mergerArchive from "@/lib/m8/merger-timeline-evidence.json";
import { readMergerTimeline } from "@/lib/m8/merger-timeline";
import { SpinOffAssumptions } from "@/components/m8/spin-off-assumptions";
import { readSpinOffAssumptions } from "@/lib/m8/spin-off-assumptions";
import separation from "@/lib/m8/spin-off-assumptions-evidence.json";
import { filterPublishedStudies, studyFilterOptions } from "@/lib/m8/evaluation-evidence-list";

export const metadata = { title: "Evaluation evidence — GeFi" };
const REPO = "https://github.com/GenerativeFinance/gefi/blob/main/";
const { study, experiment } = evidence.runway;
const generator = evidence.generator;
const path = "/evaluation/evidence";
const filterLabels = { family: "Model family", outcome: "Recorded outcome", period: "Forecast origin year" } as const;
const filterNames = Object.keys(filterLabels) as (keyof typeof filterLabels)[];

function StudyPeriod({ family, origins }: { family: string; origins: readonly string[] }) {
  return <p className="xs mu">{family} · {origins.length
    ? `Forecast origins: ${origins.join(", ")}`
    : "No dated forecast origins"}</p>;
}

const fixed = (value: number, digits = 3) => (value < 0 ? "−" : "") + Math.abs(value).toFixed(digits);
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
/** A minor-unit value of a case, with its decimal reading where the path names minor units. */
function money(path: string, value: unknown, currency: string | null, digits: number | null) {
  if (!/Minor$/.test(path) || typeof value !== "string" || currency === null || digits === null) return show(value);
  const negative = value.startsWith("-");
  const raw = (negative ? value.slice(1) : value).padStart(digits + 1, "0");
  return `${value} (${negative ? "−" : ""}${raw.slice(0, -digits)}.${raw.slice(-digits)} ${currency})`;
}
function Source({ file }: { file: { path: string; sha256: string } }) {
  return (
    <li className="xs">
      <a href={REPO + file.path}>{file.path.replace(/^platform\//, "")}</a> · SHA-256 <code>{file.sha256.slice(0, 12)}…</code>
    </li>
  );
}
const operator = (op: string, threshold: unknown) =>
  op === "eq" ? `= ${show(threshold)}` : op === "le" ? `≤ ${show(threshold)}` : op === "within" ? `within [${(threshold as number[]).join(", ")}]`
    : op === "interval_below_zero" ? "95% interval upper bound < 0" : `${op} ${show(threshold)}`;

export default async function EvaluationEvidence({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const runId = typeof params.run === "string" ? params.run : undefined;
  const { filters, invalid, matches, total } = filterPublishedStudies(params);
  const included = new Map(matches.map((study) => [study.id, study]));
  const runway = included.get(experiment.experimentId);
  const cashGenerator = included.get(generator.experimentId);
  const reset = runId ? { pathname: path, query: { run: runId } } : path;
  return (
    <Shell project="Atlas Runway Plan" active="eval" crumbs={["Northwind Analytics", "Experiments", "Evaluation", "Evidence"]}
      axes={[
        { icon: "db", label: "Data", value: "Recorded studies + local run" },
        { icon: "cpu", label: "Compute", value: "Recorded; nothing re-run here" },
        { icon: "shield", label: "Verification", value: "No proof" },
        { icon: "flag", label: "Environment", value: "Research" },
      ]}>
      <div className="ph">
        <div>
          <h1>Evaluation evidence</h1>
          <p>
            Your selected run comes first, with what has been checked on that exact result. The published studies below ran on
            their own recorded inputs; they describe a model, not your run.
          </p>
        </div>
      </div>

      <EvaluationSelectedRun runId={runId} />
      <p><Link href="/evaluation/factor-reference">Inspect recorded multifactor contributions, ties and missing-factor policies</Link></p>

      <section className="col" aria-labelledby="published-heading" style={{ gap: 16, minWidth: 0 }}>
        <h2 id="published-heading">Published study evidence · not computed from your run</h2>
        <MergerDealTimeline read={await readMergerTimeline(mergerArchive)} />
        <SpinOffAssumptions read={await readSpinOffAssumptions(separation)} />
        <OptionsResearchEvidence study={params.optionsStudy} attempt={params.optionsAttempt} runId={runId} />

        <SpinOffReference />

        <YieldCurveEvidence />

        <Form action={path} className="card col" aria-label="Filter published studies">
          {runId && <input type="hidden" name="run" value={runId} />}
          <div className="row" style={{ flexWrap: "wrap", alignItems: "end", gap: 10 }}>
            {filterNames.map((name) => (
              <label className="col sm" key={name}>
                {filterLabels[name]}
                <select className="btn" name={name} key={filters[name]} defaultValue={filters[name]}>
                  <option value="">Any</option>
                  {studyFilterOptions[name].map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            ))}
            <button className="btn p" type="submit">Apply filters</button>
            <Link className="btn" href={reset}>Clear filters</Link>
          </div>
          <p className="xs mu">Year matches any recorded forecast origin. Studies without dated origins have their own option.</p>
        </Form>

        {invalid && <p className="sm">Unrecognized or repeated filter values were ignored.</p>}
        <p role="status" className="sm">Showing {matches.length} of {total} published studies</p>
        {!matches.length && <p className="sm">No published studies match these filters. Change or clear a filter to see more.</p>}

        {runway && <section data-study-id={runway.id} className="card col" aria-labelledby="m38-heading" data-testid="study-gf-m38" style={{ minWidth: 0 }}>
          <h3 id="m38-heading">{experiment.experimentId} startup runway · reference study {study.study}</h3>
          <p className="sm" data-testid="m38-outcome">
            <span className="chip ok">{experiment.status}</span> {study.matched} of {study.total} hand-derived checks match the recorded
            engine output across {study.cases.length} cases; every registered invariant is exactly 0.
          </p>
          <p className="sm" data-testid="m38-limitation"><b>Limitation:</b> {study.limitations.join(". ")}. {experiment.dataRights}.</p>
          <StudyPeriod family={runway.family} origins={runway.originMonths} />
          <dl className="kvs xs">
            <dt>Baseline</dt><dd>{experiment.baseline.kind}: {experiment.baseline.source}</dd>
            <dt>Population</dt><dd>{experiment.population}; grid: {experiment.perturbationGrid}</dd>
            <dt>Data split</dt><dd>{experiment.dataSplit}</dd>
            <dt>Information cutoff</dt><dd>{experiment.informationCutoff}</dd>
            <dt>Registered</dt><dd>{experiment.protocolVersion} · {experiment.registeredAt} · {experiment.registeredBy}</dd>
          </dl>
          <div className="tw" tabIndex={0} role="region" aria-label="GF-M38 registered criteria" style={{ maxWidth: "100%", minWidth: 0 }}>
            <table className="tbl sm">
              <caption className="sm">Registered criteria and recorded values</caption>
              <thead><tr><th scope="col">Criterion</th><th scope="col">Rule</th><th scope="col">Recorded</th><th scope="col">n</th></tr></thead>
              <tbody>
                {experiment.criteria.map((criterion) => (
                  <tr key={criterion.id}>
                    <th scope="row"><code>{criterion.id}</code></th>
                    <td>{operator(criterion.operator, criterion.threshold)} {criterion.unit}</td>
                    <td>{criterion.value === null ? `Unavailable · ${criterion.unavailable}` : `${criterion.value} ${criterion.unit}`}</td>
                    <td>{criterion.n ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details data-testid="m38-checks">
            <summary className="sm b">The {study.total} checks and the cases they covered</summary>
            <p className="xs mu">Expected values were written by hand before the engine ran; observed values are read from the recorded output at each path.</p>
            {study.cases.map((item) => (
              <section key={item.id} className="col" aria-label={`Case ${item.id}`} style={{ minWidth: 0, marginTop: 10 }}>
                <h4 className="sm b">{item.id} · {item.outcome} · {item.checks.filter((check) => check.matches).length}/{item.checks.length} checks match</h4>
                <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0, gap: 4 }}>
                  {item.checks.map((check) => (
                    <li key={check.path} className="xs" style={{ overflowWrap: "anywhere" }} data-testid={`m38-check-${item.id}-${check.path}`}>
                      <span className={`chip ${check.matches ? "ok" : "bad"}`}>{check.matches ? "matches" : check.present ? "differs" : "absent"}</span>{" "}
                      <code>{check.path}</code> · expected {money(check.path, check.expected, item.currency, item.minorDigits)} · observed{" "}
                      {check.present ? money(check.path, check.observed, item.currency, item.minorDigits) : "not in the recorded output"}
                    </li>
                  ))}
                </ul>
                <details><summary className="xs">Hand derivation</summary><p className="xs mu">{item.reference}</p></details>
              </section>
            ))}
          </details>
          <ul className="col" aria-label="GF-M38 sources" style={{ margin: 0, paddingLeft: 18 }}>
            {[study.source.inputs, study.source.observed, experiment.source.protocol, experiment.source.results].map((file) => <Source key={file.path} file={file} />)}
          </ul>
          <p className="xs"><Link href="/evaluation/runway-reference">Inspect the recorded numerical cases</Link></p>
        </section>}

        {cashGenerator && <section data-study-id={cashGenerator.id} className="card col" aria-labelledby="eng28-heading" data-testid="study-eng-28" style={{ minWidth: 0 }}>
          <h3 id="eng28-heading">{generator.experimentId} cash-flow generator · {generator.generator} · {generator.stage} attempt {generator.attempt}</h3>
          <p className="sm" data-testid="eng28-outcome">
            <span className="chip ok">{generator.status}</span> On the {generator.horizonMonths}-month cumulative net operating cash flow, the
            generator&apos;s scaled CRPS is {fixed(generator.primary.value)} {generator.primary.unit} relative to the baseline (95%
            entity-cluster interval {fixed(generator.primary.interval.lower)} to {fixed(generator.primary.interval.upper)}, {generator.primary.interval.clusters} entities).
            Negative favours the generator.
          </p>
          <p className="sm" data-testid="eng28-limitation"><b>Limitation:</b> {generator.claimsScope} {generator.dataRights}.</p>
          <StudyPeriod family={cashGenerator.family} origins={cashGenerator.originMonths} />
          <dl className="kvs xs">
            <dt>Population</dt>
            <dd>{generator.population.units} scored units from {generator.population.entities} entities at {generator.population.origins.length} origins
              ({generator.population.origins[0]} to {generator.population.origins.at(-1)}). {generator.population.holdout}</dd>
            <dt>Baseline</dt><dd><code>{generator.baseline.id}</code>: {generator.baseline.kind}. {generator.baseline.information}.</dd>
            <dt>Metric unit</dt><dd>{generator.primary.unit}: {generator.primary.reading}</dd>
            <dt>Interval</dt>
            <dd>{generator.primary.interval.level * 100}% entity-cluster percentile bootstrap, {generator.primary.interval.replications} replications, seed {generator.primary.interval.seed}.
              Model CRPS {fixed(generator.primary.crpsModel)}, baseline {fixed(generator.primary.crpsBaseline)} {generator.primary.unit}.</dd>
            <dt>Excluded</dt>
            <dd>{Object.entries(generator.population.excludedByReason).map(([reason, count]) => `${count} ${reason}`).join(", ")}. {generator.population.eligibility}</dd>
            <dt>Registered</dt><dd>{generator.protocolId} {generator.protocolVersion} · {generator.registeredAt} · protocol commit <code>{generator.protocolCommit.slice(0, 7)}</code> · clean tree {generator.treeDirty ? "no" : "yes"}</dd>
          </dl>
          <div className="tw" tabIndex={0} role="region" aria-label="ENG-28 registered criteria" style={{ maxWidth: "100%", minWidth: 0 }}>
            <table className="tbl sm">
              <caption className="sm">Registered criteria, final attempt</caption>
              <thead><tr><th scope="col">Criterion</th><th scope="col">Rule</th><th scope="col">Recorded</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {generator.criteria.map((criterion) => (
                  <tr key={criterion.id}>
                    <th scope="row"><code>{criterion.id}</code></th>
                    <td>{operator(criterion.operator, criterion.threshold)}{criterion.operator === "interval_below_zero" ? "" : ` ${criterion.unit}`}</td>
                    <td>{criterion.value === null ? "Unavailable" : `${Number.isInteger(criterion.value) ? criterion.value : fixed(criterion.value)} ${criterion.unit}`}
                      {criterion.denominator ? ` (n=${criterion.denominator})` : ""}</td>
                    <td>{criterion.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4 className="sm b">Unavailable values and their recorded reasons</h4>
          <ul className="sm" data-testid="eng28-unavailable">
            {generator.unavailable.map((item) => <li key={item.metric}><b>{item.metric}</b> · {item.detail}. {item.reason}</li>)}
          </ul>
          <p className="xs mu">
            Zero-cash crossings: {generator.descriptive.zeroCash.observedCrossings} observed; Brier score model {generator.descriptive.zeroCash.model.toFixed(5)},
            baseline {generator.descriptive.zeroCash.baseline.toFixed(5)} ({generator.descriptive.zeroCash.unit}). Baseline 90% coverage {percent(generator.descriptive.baselineCoverage90)}.
            Secondary comparison ({generator.secondary.method}) {generator.secondary.status}: {generator.secondary.statusReason}
          </p>
          <h4 className="sm b">Earlier attempts</h4>
          <p className="xs mu">Retained development attempts before registration; the holdout was not read.</p>
          <ol className="col" data-testid="eng28-attempts" aria-label="ENG-28 development attempts" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
            {generator.attempts.map((attempt) => (
              <li key={attempt.attempt} className="sm" data-testid={`eng28-attempt-${attempt.attempt}`} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <b>Attempt {attempt.attempt} · {attempt.generator}</b>{" "}
                <span className={`chip ${attempt.status === "passed" ? "ok" : attempt.status === "failed" ? "bad" : "wa"}`}>{attempt.status}</span>
                <br />
                Failed criteria: {attempt.failed.join(", ") || "none"} · scaled CRPS {fixed(attempt.primary.value)} ({fixed(attempt.primary.lower)} to{" "}
                {fixed(attempt.primary.upper)}), n={attempt.units} · 90% coverage {percent(attempt.coverage90)}
                <br />
                <span className="mu">Recorded finding: {attempt.finding}.</span>
                {attempt.unavailable.length > 0 && (
                  <span className="mu"> Unavailable: {attempt.unavailable.map((item) => `${item.metric} (${item.detail})`).join("; ")}.</span>
                )}
              </li>
            ))}
          </ol>
          <details data-testid="eng28-excluded">
            <summary className="sm b">The {generator.excluded.length} excluded units and their recorded reasons</summary>
            <ul className="xs" style={{ columns: "16rem" }}>
              {generator.excluded.map((unit) => <li key={unit.id}><code>{unit.id}</code> · {unit.reason} · {unit.detail}</li>)}
            </ul>
          </details>
          <ul className="col" aria-label="ENG-28 sources" style={{ margin: 0, paddingLeft: 18 }}>
            {Object.values(generator.source).map((file) => <Source key={file.path} file={file} />)}
          </ul>
        </section>}
        {evidence.supplemental.map((item) => {
          const study = included.get(item.experimentId);
          if (!study) return null;
          const key = item.experimentId.toLowerCase();
          return (
            <section key={item.experimentId} data-study-id={study.id} className="card col" aria-labelledby={`${key}-heading`} data-testid={`${key}-study`} style={{ minWidth: 0 }}>
              <h3 id={`${key}-heading`}>{item.experimentId} supplemental study · #{item.issue} · {item.stage} attempt {item.attempt}</h3>
              <p className="sm">
                <span className={`chip ${item.status === "passed" ? "ok" : "bad"}`}>{item.status}</span> {item.question}
              </p>
              <p className="sm" data-testid={`${key}-scope`}><b>Scope:</b> {item.scope} This is a registered study of a declared synthetic population, not an authorized run or a capability release.</p>
              <StudyPeriod family={study.family} origins={study.originMonths} />
              <dl className="kvs sm">
                <dt>Model</dt><dd><code>{item.producer.module}</code> {item.producer.version}</dd>
                <dt>Registered</dt><dd>{item.protocolId} {item.protocolVersion} · {item.registeredAt} · protocol commit <code>{item.protocolCommit.slice(0, 7)}</code> · clean tree {item.treeDirty ? "no" : "yes"}</dd>
                <dt>Status rule</dt><dd>{item.statusRule}</dd>
              </dl>
              <div className="tw" tabIndex={0} role="region" aria-label={`${item.experimentId} criteria`}>
                <table className="tbl">
                  <caption className="xs mu" style={{ textAlign: "left", padding: "8px 12px" }}>Registered criteria and the final attempt&apos;s recorded values</caption>
                  <thead><tr><th scope="col">Criterion</th><th scope="col">Rule</th><th scope="col">Recorded value and population</th><th scope="col">Outcome</th></tr></thead>
                  <tbody>{item.criteria.map((c) => (
                    <tr key={c.id}><th scope="row">{c.id}</th>
                      <td>{c.operator === "interval_below_zero" ? "model − baseline interval below 0" : operator(c.operator, c.threshold)} {c.unit}</td>
                      <td>
                        <RecordedMetric metric={c} />
                        {c.interval && <span> ({percent(c.interval.level)} interval {fixed(c.interval.lower, 0)} to {fixed(c.interval.upper, 0)} {c.unit})</span>}
                      </td>
                      <td><span className={`chip ${c.status === "passed" ? "ok" : "bad"}`}>{c.status}</span></td></tr>
                  ))}</tbody>
                </table>
              </div>
              {item.unavailable.length > 0 && (
                <ul className="xs mu" aria-label={`${item.experimentId} unavailable metrics`}>
                  {item.unavailable.map((u) => <li key={u.metric}><b>Not measured: {u.metric}.</b> {u.reason}</li>)}
                </ul>
              )}
              <h4 className="sm b">Retained attempts</h4>
              <ol className="sm" data-testid={`${key}-attempts`}>
                {item.attempts.map((a) => <li key={`${a.stage}-${a.attempt}`}>{a.stage} attempt {a.attempt}: <b>{a.status}</b>{a.failed.length ? ` · ${a.failed.join(", ")}` : ""}</li>)}
              </ol>
              <ul className="col" aria-label={`${item.experimentId} sources`} style={{ margin: 0, paddingLeft: 18 }}>
                {Object.values(item.source).map((file) => <Source key={file.path} file={file} />)}
              </ul>
            </section>
          );
        })}
        <section className="card col" aria-labelledby="fx-bridge-heading">
          <h3 id="fx-bridge-heading">GF-M62 · recorded currency cash bridge</h3>
          <p>Trace exact synthetic leg debits, output-currency fees, ending cash and unmarked residual exposure from the retained #820 study. No new scan or execution.</p>
          <Link href="/evaluation/fx-reference">Inspect the recorded FX cash bridge</Link>
        </section>
      </section>
      <MortgageOutcomeEvidence />
    </Shell>
  );
}
