// Recorded synthetic registry corrections on /models/kyb-graph (GF-M15). Server-rendered and read-only: no control here
// starts a check, records a review or changes a record.
import { readKybCorrections, type KybCorrections } from "@/lib/m8/kyb-correction-view";
import { REGISTER_STUDY_STATES } from "@/lib/site/model-evidence";

const wrap = { whiteSpace: "normal", verticalAlign: "top", overflowWrap: "normal", wordBreak: "normal" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const REPOSITORY = "https://github.com/GenerativeFinance/gefi/blob/main/platform";

function Correction({ item, dates }: { item: KybCorrections["cases"][number]; dates: KybCorrections["dates"] }) {
  const { before, after } = item;
  const rows = [
    { label: "Records A and B", before: before.grouping, after: after.grouping },
    { label: "Records in the entity called A", before: before.members, after: after.members },
    { label: "Claims on the equity of S", before: before.claims, after: after.claims },
    { label: "Share of S with no attributed owner", before: [before.unattributed, before.reason], after: [after.unattributed, after.reason] },
    { label: "Ownership evidence", before: "Incomplete", after: "Incomplete" },
    { label: "Review", before: "Unreviewed", after: "Unreviewed: needs a new review" },
  ];
  const cell = (value: string | string[]) => typeof value === "string" ? value
    : <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{value.map((line) => <li key={line}>{line}</li>)}</ul>;
  return (
    <div className="col" style={{ gap: 6, minWidth: 0 }} data-testid={`kyb-correction-${item.id}`}>
      <h3 className="b" id={`kyb-correction-${item.id}`}>{item.title}</h3>
      <div className="tw" tabIndex={0} role="region" aria-labelledby={`kyb-correction-${item.id}`} style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>What was known first, and after the correction</caption>
          <thead><tr>
            <th scope="col">Fact</th>
            <th scope="col">Version {before.revision}, known from {dates.first}</th>
            <th scope="col">Version {after.revision}, known from {dates.correction}</th>
          </tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.label}><th scope="row" style={wrap}>{row.label}</th><td style={wrap}>{cell(row.before)}</td><td style={wrap}>{cell(row.after)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

export function KybCorrectionView() {
  const read = readKybCorrections();
  return (
    <section className="card col" aria-labelledby="kyb-corrections-heading" data-testid="kyb-corrections">
      <h2 id="kyb-corrections-heading">Synthetic registry corrections: what was known then, and what changed later</h2>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span className="chip ol">Synthetic registry records</span>
        <span className="chip ol">Not a KYB check, no person reviewed it</span>
        <span className="chip ol">Does not trace reports or recipients</span>
      </div>
      {read.kind === "unavailable" ? (
        <section className="st err" aria-labelledby="kyb-corrections-unavailable">
          <h3 className="sm b" id="kyb-corrections-unavailable">Recorded corrections unavailable</h3>
          <p className="sm mu">{read.message} No figures are shown.</p>
        </section>
      ) : (
        <>
          <p className="sm" style={{ maxWidth: "72ch" }} data-testid="kyb-correction-dates">
            In two invented cases, a registry corrects who is who. The first version was available on {read.value.dates.first}. A synthetic follow-up note was added on {read.value.dates.note}.
            The correction became available on <b>{read.value.dates.correction}</b> and says it applies from {read.value.dates.effective}. That earlier start date does not mean anyone could have known it earlier.
          </p>
          {read.value.cases.map((item) => <Correction key={item.id} item={item} dates={read.value.dates} />)}
          <div className="col sm" style={{ gap: 6, maxWidth: "72ch" }} data-testid="kyb-correction-rules">
            <h3 className="b">How the earlier version is kept</h3>
            <p>Version 1 can still be read back exactly as it was. It is history only, and it says nothing about version 2.</p>
            <p>The recorded code refused two things in both cases:</p>
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              <li>Attaching the old note to version 2. The note belongs to version 1 only.</li>
              <li>Using the correction for {read.value.dates.first}, before it was available.</li>
            </ul>
          </div>
          <p className="sm mu" style={{ maxWidth: "72ch" }} data-testid="kyb-correction-register-note">
            This section reads the retained result file directly. The register reader does not index that file, so the evidence register record on this page says
            &ldquo;{REGISTER_STUDY_STATES.results_unread.label}&rdquo; for the study <code>gfm15-kyb-registry-corrections</code>. The file records a check that the code follows its rules. It holds no accuracy result.
          </p>
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Correction source and digest</summary>
            <dl className="kvs">
              <dt>Retained result</dt><dd><a href={`${REPOSITORY}/${read.value.source.path}`}>{read.value.source.path}</a> · <code>{read.value.source.sha256}</code></dd>
              <dt>Code version</dt><dd><code>{read.value.modelVersion}</code></dd>
              <dt>Method and limits</dt><dd><a href={`${REPOSITORY}/evaluation/KYB-REGISTRY-CORRECTIONS.md`}>evaluation/KYB-REGISTRY-CORRECTIONS.md</a></dd>
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
