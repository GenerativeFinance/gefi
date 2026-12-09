import { factLabel, factValue, sourceScopeDeclarations, type VerifiedDocument } from "@/lib/m8/grounded-document";
import type { narrativeBinding } from "@/lib/m8/scenario-narrative-lifecycle";

type Binding = ReturnType<typeof narrativeBinding>;

const audiences = {
  board: "Board",
  specialist: "Specialist",
  supervisory: "Supervisory",
} as const;

function upstreamRun(id: unknown) {
  return typeof id === "string" && id.length > 0 ? id : "Unavailable";
}

export function ScenarioNarrativeContext({ document, binding }: { document: VerifiedDocument; binding: Binding }) {
  const { data } = document;
  const declarations = sourceScopeDeclarations(data);
  const warnings = data.draft.facts.filter(fact => fact.severity === "critical");
  return (
    <>
      <dl className="kvs" aria-label="Audience and scenario">
        <dt>Recorded audience</dt><dd>{audiences[binding.register]}</dd>
        <dt>Reporting period</dt><dd>{data.context.period.start} to {data.context.period.end}</dd>
        <dt>Saved comparison</dt><dd>{binding.comparisonId}</dd>
        <dt>Comparison version SHA-256</dt><dd><code>{binding.comparisonManifestDigest}</code></dd>
        <dt>Baseline source</dt><dd>{upstreamRun(binding.upstreamBaselineRunId)} · projection run {binding.baselineRunId}</dd>
        <dt>Scenario described</dt><dd>{upstreamRun(binding.upstreamScenarioRunId)} · projection run {binding.scenarioRunId}</dd>
      </dl>
      {warnings.length > 0 && <section className="col" aria-labelledby="narrative-warnings">
        <h3 id="narrative-warnings">Source-linked warnings</h3>
        <ul className="col">
          {warnings.map(fact => {
            const { sourceId } = fact.citation;
            const sourceType = sourceId === binding.scenarioSourceId ? "Scenario projection"
              : sourceId === binding.baselineSourceId ? "Baseline projection" : "Included source";
            const scope = declarations.filter(item => item.sourceId === sourceId);
            const qualifier = fact.qualifiers.includes("breached_in_scenario") ? "Threshold breached in the scenario"
              : fact.qualifiers.includes("sign_reversal") ? "Sign reversal" : "Critical source finding";
            return (
              <li key={`${sourceId}/${fact.id}`} className="col">
                <b>{qualifier} · {factLabel(fact)} · {factValue(fact)}</b>
                <p className="sm mu">{sourceType} · {sourceId} · {fact.period.start} to {fact.period.end}</p>
                {scope.length > 0
                  ? <ul className="sm">{scope.map(item => <li key={item.value}>{item.value}</li>)}</ul>
                  : <p className="sm">Source data scope unavailable.</p>}
                <details>
                  <summary>Warning citation · {fact.id}</summary>
                  <dl className="kvs xs" style={{ marginTop: 8 }}>
                    <dt>Source run</dt><dd>{fact.runId}</dd>
                    <dt>Source receipt</dt><dd>{fact.receiptId}</dd>
                    <dt>Artifact SHA-256</dt><dd><code>{fact.artifactDigest}</code></dd>
                  </dl>
                </details>
              </li>
            );
          })}
        </ul>
      </section>}
    </>
  );
}
