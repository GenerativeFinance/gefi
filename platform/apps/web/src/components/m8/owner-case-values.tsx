import type { Observation, Study } from "@/lib/m8/owner-evaluation-readable";
import { readableReferenceValues } from "@/lib/m8/owner-evaluation-values";

export function OwnerCaseValues({ observation, study, labels, tableClassName }: {
  observation: Observation;
  study: Study;
  labels: Record<string, string>;
  tableClassName: string;
}) {
  const sections = Object.entries(observation.criteria).flatMap(([id, item]) => {
    const unit = study.metrics[id]?.unit ?? "Not recorded";
    const rows = readableReferenceValues(id, item, unit);
    return rows?.length ? [{ id, unit, label: labels[id] ?? id, rows }] : [];
  });
  if (!sections.length) return null;
  return <section className="col" aria-labelledby="readable-case-values">
    <h3 id="readable-case-values" className="b sm">Expected and observed · readable values</h3>
    <p className="xs mu">Recorded values from this case. Monetary amounts retain exact integer minor units; no exchange rate is applied. Period numbers follow the extract’s order; period-end dates are not supplied here. Static runway uses current monthly net burn: zero or negative burn is tagged unbounded. Crossing dates cover the modeled horizon. Beyond-horizon receipts are scheduled at or after its exclusive end.</p>
    {sections.map(section => <section className="col" key={section.id} aria-labelledby={`values-${section.id}`}>
      <h4 id={`values-${section.id}`} className="b sm">{section.label}</h4>
      <div className="tw" tabIndex={0} role="region" aria-label={`${section.label} expected and observed`}>
        <table className={tableClassName}>
          <caption>{section.label} · {section.unit} · {observation.id}</caption>
          <thead><tr><th scope="col">Recorded field</th><th scope="col">Expected</th><th scope="col">Observed</th></tr></thead>
          <tbody>{section.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td data-label="Expected">{row.expected}</td><td data-label="Observed">{row.observed}</td></tr>)}</tbody>
        </table>
      </div>
    </section>)}
    <p className="xs mu">Match flags, full-experiment status and project availability remain the recorded states shown above. Fields without imported values remain unavailable; the complete raw extract is still inspectable below.</p>
  </section>;
}
