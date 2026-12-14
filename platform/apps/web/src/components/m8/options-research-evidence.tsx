import { Fragment } from "react";
import Link from "next/link";
import { optionsStudies, selectOptionsStudy } from "@/lib/m8/gfm64-research";

type Request = string | string[] | undefined;

export function OptionsResearchEvidence({ study, attempt, runId }: { study: Request; attempt: Request; runId?: string }) {
  const selected = selectOptionsStudy(study, attempt);
  return (
    <section className="card col" aria-labelledby="options-research" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <h3 id="options-research" tabIndex={-1}>GF-M64 options research</h3>
      <p className="sm mu">Recorded synthetic studies. Choose the evidence you want to inspect.</p>
      <nav aria-label="Options research studies" className="row" style={{ flexWrap: "wrap" }}>
        {optionsStudies.map(({ id, title }) => {
          const query = new URLSearchParams({ optionsStudy: id });
          if (runId) query.set("run", runId);
          return <Link key={id} className="btn" href={`/evaluation/evidence?${query}#options-research`} prefetch={false}
            aria-current={selected.status === "recorded" && selected.id === id ? "page" : undefined}>{title}</Link>;
        })}
      </nav>
      {selected.status === "unsupported" && (
        <p role="status"><b>Combined claim unsupported.</b> There is no retained attempt that measures dated hedge P&amp;L from a calibrated surface.</p>
      )}
      {selected.status === "unavailable" && (
        <p role="status"><b>Research result unavailable.</b> The requested study and attempt have no matching recorded artifact here.</p>
      )}
      {selected.status === "recorded" && (
        <section aria-label={selected.record.title + " result"} className="col" style={{ minWidth: 0 }}>
          <h4>{selected.record.title} · recorded result</h4>
          <p className="sm">
            <b>{selected.record.experimentId} · {selected.record.version} · final attempt {selected.record.attempt}</b>
            {" · "}{selected.record.status}. {selected.record.description}
          </p>
          <p className="sm mu">{selected.record.limit}</p>
          <dl className="kvs sm" aria-label="Recorded observations">
            {selected.record.observations.map(({ label, value }) => (
              <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>
            ))}
          </dl>
          <details>
            <summary className="b">Configuration and assumptions</summary>
            <dl className="kvs sm" style={{ marginTop: 8 }}>
              {selected.record.settings.map(({ label, value }) => (
                <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>
              ))}
            </dl>
          </details>
          <dl className="kvs xs">
            <dt>Measurement source revision</dt><dd><code>{selected.record.sourceRevision}</code></dd>
          </dl>
          <ul className="col sm" aria-label="Pinned research sources" style={{ margin: 0, paddingLeft: 18 }}>
            {selected.record.artifacts.map(({ label, href, sha256 }) => (
              <li key={label}><a href={href}>{label}</a> · SHA-256 <code>{sha256}</code></li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
