import type { EvidenceBundle } from "@gefi/schemas/domain/evidence-bundle";
import { ITEM_GROUPS, kindText, printedItem } from "@/lib/m8/run-bundle";

/** The twelve evidence items under four headings, each with its records or the reason it is missing (board G11-S12). */
export function EvidenceItems({ bundle, note }: { bundle: EvidenceBundle; note?: Partial<Record<keyof EvidenceBundle["items"], string>> }) {
  return (
    <div className="col" style={{ gap: 18 }} data-testid="evidence-items">
      {ITEM_GROUPS.map((group) => (
        <section key={group.title} className="split" aria-label={group.title}>
          <h3 className="sec" style={{ flex: "0 1 180px", paddingTop: 12 }}>{group.title}</h3>
          <dl style={{ flex: "999 1 420px", minWidth: 0, margin: 0 }}>
            {group.items.map((name) => {
              const item = printedItem(name, bundle.items[name]);
              return (
                <div key={name} id={`item-${item.number}`} className="ev" style={{ display: "block" }}>
                  <dt className="b">{item.number}. {item.label}</dt>
                  <dd className="any" style={{ margin: "4px 0 0" }}>
                    {item.missing ? <span className="mu">{item.missing}</span> : <>
                      {note?.[name] && <p>{note[name]}</p>}
                      <p className="mu">{[...new Set(item.records.map((record) => kindText(record.kind)))].join(", ")}</p>
                      <details>
                        <summary style={{ padding: "6px 0", cursor: "pointer" }}>Show record ids<span className="sr-only"> for {item.label}</span></summary>
                        <ul className="mono xs" style={{ margin: 0, paddingLeft: 16 }}>
                          {item.records.map((record) => <li key={`${record.kind}:${record.id}:${record.sha256}`}>{kindText(record.kind)} · {record.id} · SHA-256 {record.sha256}</li>)}
                        </ul>
                      </details>
                    </>}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}
