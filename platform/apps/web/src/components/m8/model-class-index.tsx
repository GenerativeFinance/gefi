import Link from "next/link";
import type { ModelClassIndex } from "@/lib/m8/model-class-index";

const STATUS_CHIP: Record<string, string> = { passed: "ok", failed: "bad" };

/** #103: recorded studies grouped by model-class protocol. Server-rendered from the checked-in extract. */
export function ModelClassIndexView({ index }: { index: ModelClassIndex }) {
  if (index.state === "unavailable")
    return (
      <section className="st err" role="alert" data-testid="model-class-index-unavailable">
        <h2 className="sm b">Evidence index unavailable</h2>
        <div className="sm mu">{index.reason}</div>
      </section>
    );
  return (
    <section className="col" aria-labelledby="model-class-index-title" data-testid="model-class-index">
      <h2 id="model-class-index-title" className="b">Recorded studies by model class</h2>
      <p className="sm mu">
        Source: <code>{index.source}</code>: the drift-checked extract that the evaluation evidence page reads, and any
        retained study reader named there. Statuses are copied from them; nothing runs or is re-scored when you open this page.
      </p>
      {index.classes.map((c) => (
        <section key={c.id} className="card col" aria-labelledby={`class-${c.id}`} data-testid={`class-${c.id}`}>
          <h3 id={`class-${c.id}`} className="b">
            {c.label} · {c.studies.length} recorded {c.studies.length === 1 ? "study" : "studies"}
          </h3>
          <p className="sm mu">{c.asks}</p>
          {c.studies.length === 0 ? (
            <p className="sm" data-testid={`class-${c.id}-empty`}>
              <span className="chip wa">Evidence unavailable</span> {c.emptyNote}
            </p>
          ) : (
            <ul className="col" style={{ listStyle: "none", padding: 0, gap: 8 }}>
              {c.studies.map((s) => (
                <li key={s.experimentId} className="col" data-testid={`study-${s.experimentId}`}>
                  <span>
                    <Link href={s.resultHref} aria-label={`${s.experimentId} recorded result`}><b>{s.experimentId}</b></Link> · {s.title} ·{" "}
                    <span className={`chip ${STATUS_CHIP[s.status] ?? "wa"}`}>{s.status}</span> · {s.attempt}
                  </span>
                  <span className="xs mu" style={{ overflowWrap: "anywhere" }}>
                    Protocol: {s.protocol} · <a href={s.protocolHref} aria-label={`${s.experimentId} protocol file ${s.protocolFile}`}>{s.protocolFile}</a>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </section>
  );
}
