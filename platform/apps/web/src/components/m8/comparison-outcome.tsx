import { usd } from "@/lib/m8/fixtures";
import { comparisonOutcome } from "@/lib/m8/comparison-outcome";
import { signedUsd, type RunSnapshot } from "@/lib/m8/model-workspace";
import { comparisonResultKind, RESULT_KINDS, runResultKind } from "@/lib/m8/result-kind";
import { withRunNames } from "@/lib/m8/run-name";
import { RunLabel } from "./run-label";
import { StatePanel } from "./state-panel";
import { ResultKindLabel } from "./result-kind-label";

/** #99: each run's outcome, currency and horizon first, then when cash first goes below zero and which inputs differ. */
export function ComparisonOutcome({
  base,
  comparison,
  sameRunAction,
}: {
  base: RunSnapshot;
  comparison: RunSnapshot;
  sameRunAction?: { href: string; label: string };
}) {
  const outcome = comparisonOutcome(base, comparison);
  if (outcome.sameRun)
    return (
      <StatePanel title="Same run selected twice" tone="warning" headingLevel={3} action={sameRunAction}>
        {withRunNames(outcome.shortfall, [base, comparison])}
      </StatePanel>
    );
  return (
    <div className="col" data-testid="comparison-outcome">
      <h3 id="h-comparison-outcome">Outcome of each run · USD · Jan 2027–Dec 2028</h3>
      <p data-testid="comparison-shortfall">{withRunNames(outcome.shortfall, [base, comparison])}</p>
      <p className="sm" data-testid="comparison-kind">
        This comparison is labelled{" "}
        <ResultKindLabel kind={comparisonResultKind(runResultKind(base), runResultKind(comparison))} />: a comparison
        takes the more private label of its two runs.
      </p>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="h-comparison-outcome">
        <table className="tbl fit" style={{ minWidth: 860 }}>
          <caption>Closing cash, runway and first month below zero for the compared runs</caption>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Run</th>
              <th scope="col" className="r">Closing cash, Dec 2028 (USD)</th>
              <th scope="col" className="r">Runway (months)</th>
              <th scope="col">First month below zero</th>
              <th scope="col">Kind</th>
              <th scope="col" className="r">{base.origin === "local_session" ? "Your run" : "Base"} minus this run (USD)</th>
            </tr>
          </thead>
          <tbody>
            {outcome.rows.map((r) => (
              <tr key={r.role} data-testid={`outcome-${r.role.toLowerCase()}`}>
                <th scope="row">{r.role}</th>
                <td style={{ overflowWrap: "break-word" }}>
                  <RunLabel run={r.role === "Base" ? base : comparison} /> · {r.scenario}
                </td>
                <td className="num r">{usd(r.closing)}</td>
                <td className="num r">{r.runway}</td>
                <td>{r.firstNegative ?? "None through Dec 2028"}</td>
                <td className="nw">{RESULT_KINDS[runResultKind(r.role === "Base" ? base : comparison)].label}</td>
                <td className="num r">
                  {r.role === "Base" ? (
                    <>
                      <span aria-hidden="true">—</span> <span className="xs mu">base</span>
                    </>
                  ) : (
                    signedUsd(outcome.rows[0].closing - r.closing)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
