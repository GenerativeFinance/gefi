"use client";

import { useRef, useState } from "react";
import { ServiceRecoveryPanel } from "./service-recovery-panel";
import { serviceRecovery, type Operation, type ServiceRecovery } from "@/lib/m8/service-recovery";

/** GF-P14 (#94) fixture form for the recovery check route: one note, a read and a keyed write. */
export function ServiceRecoveryCheck({ run, status, retryAfter }: { run: string; status: number; retryAfter: string | null }) {
  const [note, setNote] = useState("Draft written before the request failed");
  const [recovery, setRecovery] = useState<{ value: ServiceRecovery; operation: Operation } | null>(null);
  const [result, setResult] = useState("");
  const [latest, setLatest] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = useRef(`${run}-${Math.random().toString(36).slice(2)}`);
  const query = `/api/recovery-check?run=${encodeURIComponent(run)}&status=${status}${retryAfter ? `&retryAfter=${encodeURIComponent(retryAfter)}` : ""}`;

  async function send(operation: Operation) {
    setPending(true);
    setResult("");
    let response: Response | null = null;
    try {
      response = await fetch(query, operation === "read" ? { cache: "no-store" } : {
        method: "POST", cache: "no-store", headers: { "content-type": "application/json", "idempotency-key": key.current }, body: JSON.stringify({ note }),
      });
    } catch { response = null; }
    setPending(false);
    const failure = serviceRecovery({ status: response ? response.status : null, operation, retryAfter: response?.headers.get("retry-after"), idempotent: true, online: navigator.onLine });
    if (failure) { setRecovery({ value: failure, operation }); setAttempt(value => value + 1); return; }
    const body = await response!.json();
    setRecovery(null);
    if (operation === "read") { setLatest(body.note); setResult(`Loaded version ${body.version}. Your entries are unchanged; submit again when ready.`); }
    else setResult(`Saved as version ${body.version}.`);
  }

  return <section className="card col" aria-labelledby="service-check-heading" data-service-check={status}>
    <h2 id="service-check-heading">Owner response fixture · {status}</h2>
    <label className="col sm" style={{ width: "100%" }}>Note
      <textarea name="note" rows={3} value={note} onChange={event => setNote(event.target.value)} style={{ width: "100%", maxWidth: "100%" }} />
    </label>
    {latest && <p className="sm" data-latest>Latest on the service: {latest}</p>}
    <div className="acts">
      <button type="button" className="btn p" onClick={() => send("write")} disabled={pending}>Save note</button>
      <button type="button" className="btn" onClick={() => send("read")} disabled={pending}>Load record</button>
    </div>
    <p className="sm" role="status" data-result>{result}</p>
    {recovery && <ServiceRecoveryPanel recovery={recovery.value} pending={pending} attempt={attempt}
      onRetry={() => send(recovery.value.kind === "conflict" ? "read" : recovery.operation)} />}
  </section>;
}
