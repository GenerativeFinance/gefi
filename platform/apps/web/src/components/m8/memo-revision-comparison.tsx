"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  DocumentError, DocumentSelection, documentRecovery, factLabel, factValue, type VerifiedDocument,
} from "@/lib/m8/grounded-document";
import { readMemoComparison, type MemoRevisionPair } from "@/lib/m8/memo-revision-comparison";

type Side = MemoRevisionPair["changes"][number]["earlier"];
const status = { approved: "Review approved", rejected: "Review rejected", draft: "Awaiting review" } as const;

function Claim({ side }: { side: Side }) {
  if (!side) return <span>Absent from this memo revision</span>;
  const { fact, source } = side;
  const parameters = source.manifest.body.parameters;
  const declaredVersion = typeof parameters.currentVersionId === "string" ? parameters.currentVersionId
    : typeof parameters.fixtureRevision === "string" ? parameters.fixtureRevision : null;
  return <>
    <b>{factValue(fact)}</b>
    <p className="xs mu">{fact.basis} · {fact.period.start} to {fact.period.end}</p>
    <details className="xs">
      <summary>Source citation · {source.sourceId} / {fact.id}</summary>
      <dl className="col" style={{ overflowWrap: "anywhere" }}>
        {declaredVersion && <div><dt>Declared source version</dt><dd>{declaredVersion}</dd></div>}
        <div><dt>Source model version</dt><dd>{source.manifest.body.modelVersionId}</dd></div>
        <div><dt>Source receipt</dt><dd>{source.receipt.id}</dd></div>
        <div><dt>Artifact SHA-256</dt><dd><code>{source.receipt.artifact.sha256}</code></dd></div>
        <div><dt>Implementation revision</dt><dd><code>{source.manifest.body.sourceRevision}</code></dd></div>
      </dl>
    </details>
  </>;
}

export function MemoRevisionComparison({ document, tenantId, refresh }: {
  document: VerifiedDocument; tenantId: string; refresh: () => void;
}) {
  const [earlierId, setEarlierId] = useState(document.data.parentDraftId ?? "");
  const [pair, setPair] = useState<MemoRevisionPair | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const requests = useRef(new DocumentSelection());
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const selection = requests.current;
    return () => selection.clear();
  }, []);
  useEffect(() => { if (pair || error) feedback.current?.focus(); }, [pair, error]);

  async function compare(event: FormEvent) {
    event.preventDefault();
    const operation = requests.current.begin();
    setPair(null);
    setError("");
    if (!z.uuid().safeParse(earlierId.trim()).success || earlierId.trim() === document.data.id) {
      setChecking(false);
      setError("Enter a different saved memo revision UUID.");
      return;
    }
    setChecking(true);
    let verifiedCurrent = false;
    try {
      const comparison = await readMemoComparison(document, earlierId.trim(), tenantId, operation.signal);
      verifiedCurrent = true;
      const result = await comparison.readEarlier();
      if (operation.current()) setPair(result);
    } catch (cause) {
      if (!operation.current()) return;
      if (!verifiedCurrent) { refresh(); return; }
      setError(cause instanceof DocumentError && cause.code === "stale_source_citation"
        ? "Earlier revision unavailable. The service reports a superseded or changed source. Comparison values were cleared."
        : cause instanceof DocumentError && cause.code === "memo_revision_pair_mismatch"
          ? "Choose a linked revision of this memo for the same model and reporting period."
          : documentRecovery(cause).title + ". Comparison values were cleared.");
    } finally {
      if (operation.current()) setChecking(false);
    }
  }

  return <section className="card col" aria-labelledby="memo-comparison-heading" style={{ minWidth: 0 }}>
    <h2 id="memo-comparison-heading">Compare memo revisions</h2>
    <form className="row" style={{ flexWrap: "wrap", alignItems: "end" }} onSubmit={compare}>
      <label className="col" style={{ minWidth: 0 }}>Earlier memo revision ID
        <input className="btn" value={earlierId} onChange={event => {
          requests.current.clear(); setEarlierId(event.target.value); setPair(null); setError(""); setChecking(false);
        }} autoComplete="off" spellCheck={false} />
      </label>
      <button className="btn" disabled={checking}>Compare revisions</button>
    </form>
    <p ref={feedback} tabIndex={-1} role={error ? "alert" : "status"} className="sm">
      {error || (checking ? "Checking both saved revisions and their sources…" :
        pair ? `${pair.changes.length} changed or one-sided claims.` : "Enter an earlier linked revision to inspect its claims alongside this memo.")}
    </p>
    {pair && <>
      <dl className="kvs sm" style={{ overflowWrap: "anywhere" }}>
        <dt>Earlier revision</dt><dd>{pair.before.data.id} · {status[pair.before.data.status]}</dd>
        <dt>Selected revision</dt><dd>{pair.after.data.id} · {status[pair.after.data.status]}</dd>
      </dl>
      {pair.changes.length > 0 && <div className="tw" role="region" aria-label="Changed memo claims" tabIndex={0}>
        <table className="tbl" style={{ tableLayout: "fixed", width: "100%", minWidth: 480, overflowWrap: "anywhere" }}>
          <caption>Source-linked claims by saved revision</caption>
          <thead><tr><th scope="col">Claim</th><th scope="col">Earlier revision</th><th scope="col">Selected revision</th></tr></thead>
          <tbody>{pair.changes.map(row => <tr key={row.key}>
            <th scope="row">{factLabel((row.later ?? row.earlier)!.fact)}</th>
            <td><Claim side={row.earlier} /></td><td><Claim side={row.later} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
  </section>;
}
