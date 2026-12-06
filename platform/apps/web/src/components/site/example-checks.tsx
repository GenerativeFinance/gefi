import Link from "next/link";
import { EXAMPLE_SCOPE, checkResults, checkSummary } from "@/lib/site/runway-example";
import { SiteIcon } from "./icon";

const LIST = { marginTop: "10px", paddingLeft: "0", listStyle: "none", display: "flex", flexDirection: "column", gap: "8px" } as const;

/** The published consistency checks for the runway example, evaluated on its sample runs (#328). */
export function ExampleChecks({ id }: { id?: string }) {
  const summary = checkSummary();
  return (
    <div id={id} data-testid="example-checks">
      <p className="xs mu" style={{ marginTop: "6px" }}>{summary.text} passed on {EXAMPLE_SCOPE}. A run with your own numbers is reconciled and range-checked when you calculate it.</p>
      <ul className="sm" style={LIST}>
        {checkResults().map((c) => (
          <li key={c.id} className="row" data-check={c.id} style={{ gap: "8px", flexWrap: "nowrap", alignItems: "flex-start" }}>
            <span style={{ color: c.passed ? "#047857" : "#B42318" }}><SiteIcon name={c.passed ? "check" : "dash"} size={16} /></span>
            <span>{c.label}<span className="sr-only">{c.passed ? " (passed)" : " (failed)"}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Badge text for the example's checks, scoped to the example and linked to the list. */
export function ExampleChecksBadge() {
  const summary = checkSummary();
  return (
    <Link className="st out" href="/explore/models/cash-flow-runway#checks" data-testid="checks-badge">
      Consistency checks {summary.text} · Atlas sample runs
    </Link>
  );
}
