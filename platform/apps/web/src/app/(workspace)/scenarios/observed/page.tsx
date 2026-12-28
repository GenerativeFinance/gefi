import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { CashNeedView } from "@/components/m8/cash-need-view";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import {
  breachLines,
  cashObservations,
  incompatibleCashObservations,
  type CashObservation,
} from "@/lib/m8/observed-cash";

const route = "/scenarios/observed";
const artifact =
  "https://github.com/GenerativeFinance/gefi/blob/2b5676e39506bdcbddedf26dc79450622fdbec73/platform/packages/calc/fixtures/cash-flow-observed.json";
export const metadata = { title: "Compare recorded cash scenarios — GeFi" };

const inputs = [
  ["Opening cash (minor units)", "openingCashMinor"],
  ["Threshold (minor units)", "thresholdMinor"],
  ["Monthly receipts (minor units)", "monthlyReceiptsMinor"],
  ["Monthly payments (minor units)", "monthlyPaymentsMinor"],
  ["Monthly growth (ppm)", "growthPpm"],
  ["Collection delay (days)", "collectionDelayDays"],
  ["Dated events", "events"],
] as const;

function staticRunway(run: CashObservation) {
  const value = run.staticRunway;
  return value.status === "finite"
    ? `${value.numerator} / ${value.denominator} months`
    : "Unbounded under recorded static assumptions";
}
function compareDate(
  run: CashObservation,
  key: "thresholdCrossing" | "zeroCashCrossing",
) {
  return run[key].status === "observed"
    ? (run[key].date ?? "Date unavailable")
    : "Not reached in horizon";
}

export default async function ObservedScenarios({
  searchParams,
}: {
  searchParams: Promise<{
    baseline?: string | string[];
    comparison?: string | string[];
    runtime?: string | string[];
    need?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const {
    baseline = "constant-burn",
    comparison = "growth-differs-from-static",
    runtime = "typescript",
  } = params;
  const first = cashObservations.cases.find((entry) => entry.id === baseline);
  const second = cashObservations.cases.find(
    (entry) => entry.id === comparison,
  );
  const runtimeKey =
    runtime === "typescript"
      ? "observedTypeScript"
      : runtime === "python"
        ? "observedPython"
        : null;
  const left = runtimeKey && first?.[runtimeKey];
  const right = runtimeKey && second?.[runtimeKey];
  const incompatibility =
    left && right ? incompatibleCashObservations(left, right) : null;
  const selectedRuntime =
    runtime === "typescript"
      ? cashObservations.nodeVersion
      : cashObservations.pythonVersion;
  return (
    <Shell
      active="scenario"
      crumbs={["Scenario Studio", "Recorded cash scenarios"]}
      axes={[
        { icon: "db", label: "Data", value: "Numerical conformance fixtures" },
        {
          icon: "cpu",
          label: "Compute",
          value: "Recorded deterministic output",
        },
        { icon: "shield", label: "Verification", value: "No proof" },
        { icon: "flag", label: "Environment", value: "Research" },
      ]}
    >
      <div className="ph">
        <div>
          <h1>Compare recorded cash scenarios</h1>
          <p>
            Compare Session 03’s recorded numerical cases. The experiment status
            is {cashObservations.experimentStatus.replaceAll("_", " ")}. These
            deterministic fixtures contain individual paths and no probability
            distribution.
          </p>
        </div>
      </div>
      <Form
        action={route}
        className="card row"
      >
        {/* Keeps the cash need case chosen further down the page (#1550). */}
        {typeof params.need === "string" && (
          <input type="hidden" name="need" value={params.need} />
        )}
        {(
          [
            ["Baseline case", "baseline", first],
            ["Comparison case", "comparison", second],
          ] as const
        ).map(([label, name, selected]) => (
          <label className="col" key={name}>
            {label}
            <select
              className="btn"
              name={name}
              defaultValue={selected?.id ?? ""}
            >
              {!selected && (
                <option value="" disabled>
                  Choose a recorded case
                </option>
              )}
              {cashObservations.cases.map((item) => (
                <option key={item.id}>{item.id}</option>
              ))}
            </select>
          </label>
        ))}
        <label className="col">
          Recorded runtime
          <select
            className="btn"
            name="runtime"
            defaultValue={runtimeKey ? String(runtime) : ""}
          >
            {!runtimeKey && (
              <option value="" disabled>
                Choose a runtime
              </option>
            )}
            <option value="typescript">TypeScript</option>
            <option value="python">Python</option>
          </select>
        </label>
        <button className="btn p">Compare recorded cases</button>
        <FieldsFollowPage values={{ baseline: first?.id ?? "", comparison: second?.id ?? "", runtime: runtimeKey ? String(runtime) : "" }} />
      </Form>
      {left && right && first && second ? (
        <section className="card col" aria-label="Recorded cash comparison">
          <div className="row">
            <h2>
              {first.id} and {second.id}
            </h2>
            <a className="btn" href={artifact}>
              Open source report
            </a>
          </div>
          <p>
            Recorded {runtime === "typescript" ? "TypeScript" : "Python"} ·{" "}
            {selectedRuntime} · Source revision{" "}
            <code>{cashObservations.sourceRevision}</code>.
          </p>
          <div className="col" data-testid="first-breach">
            <h3 className="b">When cash first falls below the threshold</h3>
            <ul className="col" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {breachLines(
                { id: first.id, run: left, thresholdMinor: first.input.thresholdMinor },
                { id: second.id, run: right, thresholdMinor: second.input.thresholdMinor },
              ).map((line) => (
                <li key={line.role} className="any">
                  <b>
                    {line.role}, {line.id}:
                  </b>{" "}
                  {line.text}
                </li>
              ))}
            </ul>
            <p className="sm mu">
              Cash equal to the threshold is not below it. The zero-cash date is
              a separate test, shown in the table. These are numerical test
              cases, not a treasury plan.
            </p>
          </div>
          <div
            className="tw"
            tabIndex={0}
            role="region"
            aria-label="Recorded assumptions and outcomes"
          >
            <table className="tbl">
              <caption>
                Input assumptions, currency, dates, and recorded outcomes ·{" "}
                {left.currency} minor units
              </caption>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">{first.id}</th>
                  <th scope="col">{second.id}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Currency and minor digits</th>
                  <td>
                    {left.currency} · {left.minorDigits}
                  </td>
                  <td>
                    {right.currency} · {right.minorDigits}
                  </td>
                </tr>
                <tr>
                  <th scope="row">UTC horizon (end exclusive)</th>
                  <td>
                    {left.startDate} to {left.endExclusive}
                  </td>
                  <td>
                    {right.startDate} to {right.endExclusive}
                  </td>
                </tr>
                {inputs.map(([label, key]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    {[first.input[key], second.input[key]].map(
                      (value, index) => (
                        <td key={index}>
                          <pre className="wrap-json">
                            {typeof value === "object"
                              ? JSON.stringify(value, null, 2)
                              : String(value)}
                          </pre>
                        </td>
                      ),
                    )}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Static runway (exact ratio)</th>
                  <td>{staticRunway(left)}</td>
                  <td>{staticRunway(right)}</td>
                </tr>
                <tr>
                  <th scope="row">Threshold breach (UTC)</th>
                  <td>{compareDate(left, "thresholdCrossing")}</td>
                  <td>{compareDate(right, "thresholdCrossing")}</td>
                </tr>
                <tr>
                  <th scope="row">Zero-cash crossing (UTC)</th>
                  <td>{compareDate(left, "zeroCashCrossing")}</td>
                  <td>{compareDate(right, "zeroCashCrossing")}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {incompatibility ? (
            <StatePanel title="Period comparison unavailable" tone="warning">
              {incompatibility} The input and outcome table above preserves both
              cases.
            </StatePanel>
          ) : (
            <div
              className="tw"
              tabIndex={0}
              role="region"
              aria-label="Matched closing cash by period"
            >
              <table className="tbl">
                <caption data-testid="observed-period-caption">
                  Recorded closing cash in {left.currency} minor units ·{" "}
                  {left.periods.length} periods, UTC {left.startDate} to{" "}
                  {left.endExclusive} (end exclusive) · Delta is comparison
                  minus baseline
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Period start (UTC)</th>
                    <th scope="col">{first.id}</th>
                    <th scope="col">{second.id}</th>
                    <th scope="col">Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {left.periods.map((row, index) => {
                    const alternate = right.periods[index];
                    return (
                      <tr key={row.startDate}>
                        <th scope="row">{row.startDate}</th>
                        <td>{row.closingMinor}</td>
                        <td>{alternate.closingMinor}</td>
                        <td>
                          {(
                            BigInt(alternate.closingMinor) -
                            BigInt(row.closingMinor)
                          ).toString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <a
            className="btn"
            download={`${first.id}-vs-${second.id}-recorded.json`}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(
                JSON.stringify(
                  {
                    source: artifact,
                    sourceRevision: cashObservations.sourceRevision,
                    experimentStatus: cashObservations.experimentStatus,
                    scope: cashObservations.scope,
                    runtime,
                    runtimeVersion: selectedRuntime,
                    compatibility: incompatibility,
                    baseline: {
                      id: first.id,
                      input: first.input,
                      observation: left,
                    },
                    comparison: {
                      id: second.id,
                      input: second.input,
                      observation: right,
                    },
                  },
                  null,
                  2,
                ),
              )
            }
          >
            Download selected observations
          </a>
        </section>
      ) : (
        <StatePanel
          title="Recorded case unavailable"
          tone="error"
          action={{ href: route, label: "Reopen the default cases" }}
        >
          Select two known cases and a recorded runtime.
        </StatePanel>
      )}
      <CashNeedView params={params} action={route} />
      <Link className="btn" href="/scenarios">
        Back to Scenario Studio
      </Link>
    </Shell>
  );
}
