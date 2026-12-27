import Link from "next/link";
import { RUN_CHECK_STATUS_LABEL, runChecks, type RunCheckStatus } from "@/lib/m8/run-checks";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { runName } from "@/lib/m8/run-name";
import { Icon } from "./icon";
import { RunLabel } from "./run-label";

const STATUS_ICON: Record<RunCheckStatus, { name: string; className: string }> = {
  passes: { name: "check", className: "ok-t" },
  fails: { name: "x", className: "bad-t" },
  not_checked: { name: "info", className: "mu" },
  not_applicable: { name: "info", className: "mu" },
};

/** G02-S11: what was checked for the selected run and what was not, computed from the run itself. */
export function RunChecksTable({
  run,
  reviewHref,
  builderHref,
  blocked,
}: {
  run: RunSnapshot;
  reviewHref: string;
  builderHref: string;
  /** True when C-01 fails: review is withheld for this run. */
  blocked: boolean;
}) {
  const checks = runChecks(run);
  return (
    <section className="card col" aria-labelledby="run-checks-h" data-testid="run-checks">
      <h2 className="b" id="run-checks-h">
        Financial validation · {run.modelId} v{run.modelVersion} · <RunLabel run={run} />
      </h2>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="run-checks-cap">
        <table className="tbl">
          <caption id="run-checks-cap">Checks for {runName(run)}</caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Result for this run</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.id} data-testid={`run-check-${check.id}`}>
                <th scope="row">{check.label}</th>
                <td className="nw">
                  <span className={STATUS_ICON[check.status].className} aria-hidden="true">
                    <Icon name={STATUS_ICON[check.status].name} size={13} />
                  </span>{" "}
                  {RUN_CHECK_STATUS_LABEL[check.status]}
                </td>
                <td style={{ overflowWrap: "anywhere", minWidth: 220 }}>{check.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sm">
        A calculation is checked for internal consistency. There is no accuracy score because there is no history to
        test against.
      </p>
      <p className="sm">Not checked: whether your assumptions are realistic. That is your judgement.</p>
      <p className="xs mu">
        “Passes” is an arithmetic statement about this run: opening cash plus 24 months of net cash flow equals closing
        cash. It is not approval, verification or a quality score.
      </p>
      <div className="row">
        {blocked ? (
          <button type="button" className="btn p" disabled aria-describedby="run-checks-blocked">
            Prepare a review draft · unavailable
          </button>
        ) : (
          <Link className="btn p" href={reviewHref}>Prepare a review draft</Link>
        )}
        <Link className="btn" href={builderHref}>Back to the selected result</Link>
      </div>
      {blocked && (
        <p className="xs mu" id="run-checks-blocked">
          Review is withheld for {runName(run)} because C-01 does not reconcile. Recalculate the run first.
        </p>
      )}
    </section>
  );
}
