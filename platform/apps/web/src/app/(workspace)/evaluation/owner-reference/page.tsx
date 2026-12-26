import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { EvaluationResultKinds } from "@/components/m8/evaluation-result-kinds";
import { CarveOutReferenceResult } from "@/components/m8/carve-out-reference-result";
import { carveOutProfile } from "@/lib/m8/carve-out-reference";
import { OwnerCaseValues } from "@/components/m8/owner-case-values";
import { PurchaseReview } from "@/components/m8/purchase-review";
import { purchaseReviewHref } from "@/lib/m8/purchase-review";
import {
  criterionLabels,
  ownerEvaluation,
  profileLabels,
} from "@/lib/m8/owner-evaluation";
import {
  caseReading,
  compareStudies,
  studyAvailability,
  studyReading,
} from "@/lib/m8/owner-evaluation-readable";
import styles from "./owner-reference.module.css";
import { IpoRecordedReview } from "@/components/m8/ipo-recorded-review";

export const metadata = { title: "Recorded financial validation — GeFi" };
const route = "/evaluation/owner-reference";

function recordedValue(value: unknown) {
  if (value === undefined) return "See the original receipt";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export default async function OwnerReference({
  searchParams,
}: {
  searchParams: Promise<{
    profile?: string | string[];
    observation?: string | string[];
    compare?: string | string[];
    ipoScenario?: string | string[];
    ipoTerms?: string | string[];
    comparison?: string | string[];
    carveContext?: string | string[];
    carveReceipt?: string | string[];
    carveLine?: string | string[];
    view?: string | string[];
    revision?: string | string[];
  }>;
}) {
  const {
    profile, observation, compare, ipoScenario, ipoTerms,
    comparison: allocationComparison, carveContext, carveReceipt, carveLine,
    view, revision,
  } = await searchParams;
  if (ipoScenario !== undefined) {
    return (
      <Shell active="eval" crumbs={["Evaluation", "Recorded financial validation", "IPO offering"]}>
        <IpoRecordedReview scenarioId={ipoScenario} terms={ipoTerms} />
        <Link className="btn" href={route}>Back to recorded financial validation</Link>
      </Shell>
    );
  }
  if (profile === "purchase-price-allocation") {
    return <Shell active="eval" crumbs={["Evaluation", "Purchase price allocation"]} axes={[
      { icon: "db", label: "Data", value: "Public synthetic fixtures" },
      { icon: "cpu", label: "Compute", value: "Recorded owner observations" },
      { icon: "shield", label: "Verification", value: "Financial reference checks" },
      { icon: "flag", label: "Environment", value: "Research" },
    ]}>
      <PurchaseReview view={view} observation={observation} revision={revision} />
    </Shell>;
  }
  const isCarveOut = profile === carveOutProfile;
  const study = ownerEvaluation.profiles.find(
    (item) => item.profile === (profile ?? ownerEvaluation.profiles[0].profile),
  );
  const selected = study?.observations.find(
    (item) => item.id === (observation ?? study.observations[0].id),
  );
  const other = compare
    ? ownerEvaluation.profiles.find((item) => item.profile === compare)
    : undefined;
  const reading = study ? studyReading(study, criterionLabels) : undefined;
  const comparison =
    study && other ? compareStudies(study, other, criterionLabels) : undefined;
  const caseView =
    study && selected
      ? caseReading(selected, study, criterionLabels)
      : undefined;
  const source =
    "https://github.com/GenerativeFinance/gefi/blob/" +
    ownerEvaluation.source_revision +
    "/platform";
  return (
    <Shell
      active="eval"
      crumbs={["Evaluation", "Recorded financial validation"]}
      axes={[
        { icon: "db", label: "Data", value: "Public synthetic fixtures" },
        { icon: "cpu", label: "Compute", value: "Recorded owner observations" },
        {
          icon: "shield",
          label: "Verification",
          value: "Financial reference checks",
        },
        { icon: "flag", label: "Environment", value: "Research" },
      ]}
    >
      <div className="ph">
        <div>
          <h1>Recorded financial validation</h1>
          <p>
            Inspect published reference checks against frozen cash-flow,
            venture-portfolio and carve-out examples.
          </p>
        </div>
      </div>
      <EvaluationResultKinds />
      <nav aria-label="Reference studies" className="card row">
        <Link className="btn" href={purchaseReviewHref}>Purchase price allocation</Link>
        {ownerEvaluation.profiles.map((item) => (
          <Link
            key={item.profile}
            className="btn"
            aria-current={study === item ? "page" : undefined}
            href={{ pathname: route, query: { profile: item.profile } }}
          >
            {profileLabels[item.profile] ?? item.profile}
          </Link>
        ))}
        <Link
          className="btn"
          aria-current={isCarveOut ? "page" : undefined}
          href={{ pathname: route, query: { profile: carveOutProfile } }}
        >
          Carve-out
        </Link>
      </nav>
      {isCarveOut ? (
        <CarveOutReferenceResult key={JSON.stringify([observation, allocationComparison, carveContext, carveReceipt, carveLine])} observation={observation} comparison={allocationComparison} context={carveContext} receipt={carveReceipt} line={carveLine} route={route} />
      ) : study && reading ? (
        <>
          <section
            className={"card col " + styles.reading}
            aria-labelledby="h-covers"
            data-testid="study-reading"
          >
            <h2 id="h-covers">What this result covers</h2>
            <p className={styles.headline} data-testid="study-headline">
              {reading.headline}
            </p>
            <p>{reading.countMeaning}</p>
            <ul
              className={styles.availability}
              aria-label="Availability"
              data-testid="study-availability"
            >
              {studyAvailability(study).map((item) => (
                <li key={item.id} data-testid={"availability-" + item.id}>
                  <span className="b">{item.label}</span>{" "}
                  <span className={"chip " + item.tone}>{item.state}</span>
                  <span className="xs mu">{item.detail}</span>
                </li>
              ))}
            </ul>
            <div className="g2">
              <div>
                <h3>Covered</h3>
                <ul data-testid="study-covers">
                  {reading.covers.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>Not covered</h3>
                <ul data-testid="study-not-covered">
                  {reading.notCovered.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
          <section className="card col" aria-label="Recorded study summary">
            <h2>{profileLabels[study.profile] ?? study.profile}</h2>
            <dl className="kvs">
              <dt>Numerical reference study</dt>
              <dd>{study.status.replaceAll("_", " ")}</dd>
              <dt>Full model experiment</dt>
              <dd>{study.experiment_status.replaceAll("_", " ")}</dd>
              <dt>Proof</dt>
              <dd>{study.proof_status.replaceAll("_", " ")}</dd>
              <dt>Privacy</dt>
              <dd>{study.privacy_status.replaceAll("_", " ")}</dd>
              <dt>Reference cases</dt>
              <dd>
                {study.protocol.splits.test.length} tested ·{" "}
                {study.protocol.excluded.length} excluded
              </dd>
              <dt>Horizon</dt>
              <dd>{study.horizon}</dd>
              <dt>Baseline</dt>
              <dd>
                <code>{study.baseline_id}</code>
              </dd>
              <dt>Cost basis</dt>
              <dd>{study.cost_basis}</dd>
              <dt>Uncertainty</dt>
              <dd>Unavailable for these reference checks</dd>
              <dt>Method</dt>
              <dd>{study.design}</dd>
            </dl>
            <div
              className="tw"
              tabIndex={0}
              role="region"
              aria-label="Reference check coverage"
            >
              <table className={"tbl " + styles.coverage}>
                <caption>
                  Matched observations and tested samples by criterion
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Criterion</th>
                    <th scope="col">Units</th>
                    <th scope="col">Matched</th>
                    <th scope="col">Tested</th>
                    <th scope="col">Scope</th>
                  </tr>
                </thead>
                <tbody>
                  {reading.criteria.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.label}</th>
                      <td data-label="Units">{row.unit}</td>
                      <td data-label="Matched">{row.matched}</td>
                      <td data-label="Tested">{row.applies}</td>
                      <td data-label="Scope">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section
            className="card col"
            aria-labelledby="h-compare"
            data-testid="study-compare"
          >
            <h2 id="h-compare" tabIndex={-1}>Compare with another study</h2>
            <Form className="row" action={route + "#h-compare"}>
              <input type="hidden" name="profile" value={study.profile} />
              {selected && <input type="hidden" name="observation" value={selected.id} />}
              <label className="col">
                Other study
                <select
                  className="btn"
                  name="compare"
                  defaultValue={other?.profile ?? ""}
                  required
                >
                  <option value="" disabled>
                    Select a study
                  </option>
                  {ownerEvaluation.profiles.map((item) => (
                    <option key={item.profile} value={item.profile}>
                      {profileLabels[item.profile] ?? item.profile}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn">Check comparison</button>
              <FieldsFollowPage values={{ compare: other?.profile ?? "" }} />
            </Form>
            {compare && !other && (
              <StatePanel title="Study to compare unavailable" tone="warning">
                Choose a published reference study.
              </StatePanel>
            )}
            {comparison?.kind === "same" && (
              <StatePanel title="Same study selected twice" tone="warning">
                Choose a different study to compare.
              </StatePanel>
            )}
            {other && other.profile !== study.profile && (
              <nav className="row" aria-label="Compared study sources">
                <Link className="btn" href={{ pathname: route, query: { profile: study.profile, observation: selected?.id }, hash: "case-result" }}>
                  Open source · {profileLabels[study.profile] ?? study.profile}
                </Link>
                <Link className="btn" href={{ pathname: route, query: { profile: other.profile }, hash: "case-result" }}>
                  Open source · {profileLabels[other.profile] ?? other.profile}
                </Link>
              </nav>
            )}
            {comparison?.kind === "compatible" && other && (
              <StatePanel title="Studies are comparable" tone="info">
                The recorded criteria, units, reference baseline, period basis and information cutoffs match.
              </StatePanel>
            )}
            {comparison?.kind === "incompatible" && other && (
              <>
                <StatePanel
                  title="These studies cannot be compared"
                  tone="warning"
                >
                  {profileLabels[study.profile] ?? study.profile} and{" "}
                  {profileLabels[other.profile] ?? other.profile} differ in the
                  fields below. Inspect each source for its own match counts.
                </StatePanel>
                <div
                  className="tw"
                  tabIndex={0}
                  role="region"
                  aria-label="Comparison differences"
                >
                  <table className={"tbl " + styles.coverage}>
                    <caption>Differences between the two studies</caption>
                    <thead>
                      <tr>
                        <th scope="col">Field</th>
                        <th scope="col">
                          {profileLabels[study.profile] ?? study.profile}
                        </th>
                        <th scope="col">
                          {profileLabels[other.profile] ?? other.profile}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.differences.map((row) => (
                        <tr key={row.field}>
                          <th scope="row">{row.field}</th>
                          <td
                            data-label={
                              profileLabels[study.profile] ?? study.profile
                            }
                          >
                            {row.base}
                          </td>
                          <td
                            data-label={
                              profileLabels[other.profile] ?? other.profile
                            }
                          >
                            {row.other}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
          <section className="card col" aria-label="Recorded case evidence">
            <Form
              className="row"
              action={route + "#case-result"}
            >
              <input type="hidden" name="profile" value={study.profile} />
              <label className="col">
                Reference case
                <select
                  className="btn"
                  name="observation"
                  defaultValue={selected?.id ?? ""}
                  required
                >
                  {!selected && (
                    <option value="" disabled>
                      Select a case
                    </option>
                  )}
                  {study.observations.map((item) => (
                    <option key={item.id}>{item.id}</option>
                  ))}
                </select>
              </label>
              <button className="btn p">Read case</button>
              <FieldsFollowPage values={{ observation: selected?.id ?? "" }} />
            </Form>
            {selected ? (
              <>
                <h2 id="case-result" tabIndex={-1}>{selected.id}</h2>
                <p>
                  Information cutoff (UTC) ·{" "}
                  <time dateTime={selected.information_cutoff}>
                    {selected.information_cutoff}
                  </time>
                </p>
                {caseView && (
                  <>
                    <div
                      className="tw"
                      tabIndex={0}
                      role="region"
                      aria-label="Case result by criterion"
                    >
                      <table className={"tbl " + styles.coverage}>
                        <caption>
                          Result of each criterion for {selected.id}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Criterion</th>
                            <th scope="col">Result</th>
                            <th scope="col">Units</th>
                            <th scope="col">Recorded values</th>
                          </tr>
                        </thead>
                        <tbody>
                          {caseView.rows.map((row) => (
                            <tr key={row.id}>
                              <th scope="row">{row.label}</th>
                              <td data-label="Result">{row.result}</td>
                              <td data-label="Units">{row.unit}</td>
                              <td data-label="Recorded values">{row.values}</td>
                            </tr>
                          ))}
                          {caseView.notApplicable.map((label) => (
                            <tr key={label}>
                              <th scope="row">{label}</th>
                              <td data-label="Result">Not applicable</td>
                              <td data-label="Units">—</td>
                              <td data-label="Recorded values">
                                Not recorded for this case
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <OwnerCaseValues observation={selected} study={study} labels={criterionLabels} tableClassName={"tbl " + styles.coverage} />
                    {caseView.blocked.length > 0 && (
                      <StatePanel
                        title={
                          "Values unavailable for " +
                          caseView.blocked.map((row) => row.label).join(", ")
                        }
                        tone="warning"
                      >
                        This page holds only the recorded match flag. The
                        expected and observed bytes were not imported and cannot
                        be read here; the original receipt is identified by
                        digest <code>{ownerEvaluation.receipt_sha256}</code> in
                        the source details below.
                      </StatePanel>
                    )}
                  </>
                )}
                <details
                  key={study.profile + "/" + selected.id}
                  className={styles.raw}
                  data-testid="case-raw-values"
                >
                  <summary>Expected and observed values (raw JSON)</summary>
                  <div
                    className={"col " + styles.caseValues}
                    tabIndex={0}
                    role="region"
                    aria-label="Case values against baseline"
                  >
                    {Object.entries(selected.criteria).map(
                      ([id, item], index) =>
                        item.expected === undefined &&
                        item.actual === undefined ? (
                          <p key={id}>
                            {criterionLabels[id] ?? id} ·{" "}
                            {item.matches ? "Matched" : "Mismatch"} · values not
                            available on this page
                          </p>
                        ) : (
                          <details key={id} open={index === 0}>
                            <summary>
                              {criterionLabels[id] ?? id} ·{" "}
                              {item.matches ? "Matched" : "Mismatch"}
                            </summary>
                            <dl className={"g2 " + styles.values}>
                              <div>
                                <dt>Expected</dt>
                                <dd>
                                  <pre className="wrap-json">
                                    {recordedValue(item.expected)}
                                  </pre>
                                </dd>
                              </div>
                              <div>
                                <dt>Observed</dt>
                                <dd>
                                  <pre className="wrap-json">
                                    {recordedValue(item.actual)}
                                  </pre>
                                </dd>
                              </div>
                            </dl>
                          </details>
                        ),
                    )}
                  </div>
                </details>
              </>
            ) : (
              <StatePanel title="Reference case unavailable" tone="warning">
                Select an available case to see its recorded result.
              </StatePanel>
            )}
          </section>
          <details className="card">
            <summary>Source and method details</summary>
            <dl className="kvs">
              <dt>Producer</dt>
              <dd>
                <a href={source + "/evaluation/owner_references.py"}>
                  <code>{study.producer}</code>
                </a>
              </dd>
              <dt>Input fixture</dt>
              <dd>
                <a
                  href={
                    source + "/services/quant-engine/tests/" + study.fixture
                  }
                >
                  {study.fixture}
                </a>
                <br />
                <code>{study.fixture_sha256}</code>
              </dd>
              <dt>Source revision</dt>
              <dd>
                <code>{ownerEvaluation.source_revision}</code>
              </dd>
              <dt>Source tree digest</dt>
              <dd>
                <code>{ownerEvaluation.source_tree_sha256}</code>
              </dd>
              <dt>Original receipt digest</dt>
              <dd>
                <code>{ownerEvaluation.receipt_sha256}</code>
              </dd>
              <dt>Protocol digest</dt>
              <dd>
                <code>{study.protocol.protocol_digest}</code>
              </dd>
              <dt>Runtime</dt>
              <dd>Python {ownerEvaluation.python_version}</dd>
            </dl>
          </details>
        </>
      ) : (
        <StatePanel
          title="Reference study unavailable"
          tone="warning"
          action={{ href: route, label: "Open the default study" }}
        >
          Choose a published reference study.
        </StatePanel>
      )}
      <Link className="btn" href="/evaluation">
        Back to Evaluation
      </Link>
    </Shell>
  );
}
