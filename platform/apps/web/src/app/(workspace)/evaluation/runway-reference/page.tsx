import { FieldsFollowPage } from "@/components/fields-follow-page";
import Link from "next/link";
import Form from "next/form";
import { Shell } from "@/components/m8/shell";
import { RunwayRehearsal } from "@/components/m8/runway-rehearsal";
import { StatePanel } from "@/components/m8/state-panel";
import { SUPPORTED } from "@/lib/m8/runway-rehearsal-view";
import report from "../../../../../../../packages/calc/fixtures/runway-observed.json";

export const metadata = { title: "Recorded runway cases — GeFi" };
const path = "/evaluation/runway-reference";
const artifact =
  "https://github.com/GenerativeFinance/gefi/blob/f1e5ef461f45da24eff2f569488d5bdab8690ab7/platform/packages/calc/fixtures/runway-observed.json";

export default async function RunwayReference({
  searchParams,
}: {
  searchParams: Promise<{ case?: string | string[]; rehearsal?: string | string[] }>;
}) {
  const { case: selected = "base-recurring", rehearsal = SUPPORTED } = await searchParams;
  const record = report.cases.find((item) => item.id === selected);
  const ts = record?.observedTypeScript;
  const py = record?.observedPython;
  return (
    <Shell
      active="eval"
      crumbs={["Evaluation", "Recorded runway cases"]}
      axes={[
        { icon: "db", label: "Data", value: "Conformance fixtures" },
        {
          icon: "cpu",
          label: "Compute",
          value: "Recorded TypeScript / Python",
        },
        { icon: "shield", label: "Verification", value: "No proof" },
        { icon: "flag", label: "Environment", value: "Research" },
      ]}
    >
      <h1>Recorded runway cases</h1>
      <p>
        Session 03’s {report.model} numerical conformance report covers{" "}
        {report.cases.length} cases under {report.modelVersion}. Full experiment
        status · {report.experimentStatus.replaceAll("_", " ")}.
      </p>
      <Link href="/evaluation">Return to model evaluation</Link>
      <Form action={path} className="card row">
        <label className="col">
          Reference case
          <select
            className="btn"
            name="case"
            defaultValue={record?.id ?? ""}
          >
            {!record && (
              <option value="" disabled>
                Choose a recorded case
              </option>
            )}
            {report.cases.map((item) => (
              <option key={item.id}>{item.id}</option>
            ))}
          </select>
        </label>
        <button className="btn p">Open recorded case</button>
        <FieldsFollowPage values={{ case: record?.id ?? "" }} />
      </Form>
      {record && ts && py ? (
        <section className="card col" aria-label="Selected numerical evidence">
          <h2>{record.id}</h2>
          <p>
            Engine revision <code>{report.sourceRevision}</code> ·{" "}
            {ts.projection.numericsVersion} · {ts.projection.startDate} to{" "}
            {ts.projection.endExclusive} (end exclusive).
          </p>
          <p>
            Source observed {ts.dataFreshness.sourceObservedOn} ·{" "}
            {ts.dataFreshness.status}. Recorded warnings ·{" "}
            {ts.warnings.join(", ") || "none"}.
          </p>
          <p>
            First posted threshold breach ·{" "}
            {ts.projection.thresholdCrossing.date ??
              ts.projection.thresholdCrossing.status.replaceAll("_", " ")}
            . Zero-cash crossing ·{" "}
            {ts.projection.zeroCashCrossing.date ??
              ts.projection.zeroCashCrossing.status.replaceAll("_", " ")}
            .
          </p>
          <div
            className="tw"
            tabIndex={0}
            role="region"
            aria-label="Observed closing balances"
          >
            <table className="tbl">
              <caption>
                Exact closing cash in {ts.projection.currency} minor units ·{" "}
                {ts.projection.minorDigits} decimal places · tolerance{" "}
                {report.toleranceMinor}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Period start (UTC)</th>
                  <th scope="col">TypeScript</th>
                  <th scope="col">Python</th>
                </tr>
              </thead>
              <tbody>
                {ts.projection.periods.map((period) => (
                  <tr key={period.startDate}>
                    <th scope="row">{period.startDate}</th>
                    <td>{period.closingMinor}</td>
                    <td>
                      {py.projection.periods.find(
                        (other) => other.startDate === period.startDate,
                      )?.closingMinor ?? "Missing observation"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Source assumptions and configuration</summary>
            <pre className="wrap-json">
              {JSON.stringify(record.input, null, 2)}
            </pre>
          </details>
          <p>
            Reported reconciliation residual ·{" "}
            {ts.projection.reconciliationResidualMinor} minor units. These
            results belong to this fixture and revision. They carry no workspace
            approval.
          </p>
          <div className="row">
            <a className="btn" href={artifact}>
              Open repository evidence
            </a>
            <a
              className="btn"
              download={record.id + "-runway-evidence.json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(
                  JSON.stringify(
                    {
                      model: report.model,
                      modelVersion: report.modelVersion,
                      sourceRevision: report.sourceRevision,
                      scope: report.scope,
                      experimentStatus: report.experimentStatus,
                      source: artifact,
                      record,
                    },
                    null,
                    2,
                  ),
                )
              }
            >
              Download this observed case (JSON)
            </a>
          </div>
        </section>
      ) : (
        <StatePanel
          title="Reference case unavailable"
          action={{ href: path, label: "Open the baseline reference" }}
        >
          The requested case does not appear in this report.
        </StatePanel>
      )}
      <RunwayRehearsal path={path} selected={String(rehearsal)} recordedCase={record?.id ?? "base-recurring"} />
    </Shell>
  );
}
