"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usd } from "@/lib/m8/fixtures";
import {
  ACTION_LABEL,
  availableLicenceActions,
  capitalAllocation,
  dateText,
  ENTITLEMENT_LABEL,
  ENTITLEMENT_TAXONOMY,
  executionState,
  licenceAct,
  type Licence,
  type LicenceAction,
} from "@/lib/m8/demo-licence";

const TONE: Record<Licence["state"], string> = { none: "", trial: "ok", paused: "wa", canceled_at_period_end: "wa", expired: "wa" };

function Can({ label, allowed, reason, testId }: { label: string; allowed: boolean; reason: string; testId: string }) {
  return (
    <li className="sm" data-testid={testId} data-allowed={allowed}>
      <b>{label}: {allowed ? "Yes" : "No"}.</b> {reason}
    </li>
  );
}

/**
 * Demo licence for the selected version (#106). Entitlement, execution and capital are shown as
 * three separate answers, so an entitlement in force never reads as "it runs" or "money moved".
 */
export function DemoLicence({ name, licence, onChange, newUseRestriction }: { name: string; licence: Licence; onChange: (next: Licence) => void; newUseRestriction: string | null }) {
  const [latest, setMessage] = useState<{ modelId: string; done: boolean; text: string } | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const result = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (focusTick) result.current?.focus();
  }, [focusTick]);
  // A message belongs to the version it was about. The effect runs after the first paint, so the display checks it too.
  const message = latest?.modelId === licence.modelId ? latest : null;
  useEffect(() => setMessage(null), [licence.modelId]);

  const exec = executionState(licence);
  const capital = capitalAllocation();
  // Offer only what can succeed; when a trial cannot start, say why in place of the button.
  const trialCheck = licence.state === "none" || licence.state === "expired" ? licenceAct(licence, "start_trial") : null;
  const blocked = newUseRestriction || (trialCheck && !trialCheck.done ? trialCheck.message.replace(/^Refused: /, "") : null);
  const actions: LicenceAction[] = availableLicenceActions(licence).filter((a) => a !== "start_trial" || !blocked);
  const act = (action: LicenceAction) => {
    if (action === "start_trial" && newUseRestriction) {
      setMessage({ modelId: licence.modelId, done: false, text: newUseRestriction });
      setFocusTick((n) => n + 1);
      return;
    }
    const r = licenceAct(licence, action);
    onChange(r.licence);
    setMessage({ modelId: licence.modelId, done: r.done, text: r.message });
    setFocusTick((n) => n + 1);
  };

  return (
    <section className="col" aria-label={`Licence facts for ${name}`} data-testid="demo-licence" data-state={licence.state} style={{ gap: 10 }}>
      <h3 className="b sm">Licence facts</h3>
      <dl className="kvs sm">
        <dt>Price</dt>
        <dd><span className="chip">Unavailable</span> No approved price or term exists for this version. Nothing can be charged.</dd>
        <dt>Entitlement</dt>
        <dd data-testid="licence-entitlement">
          {licence.state === "none" && licence.previous ? (
            <><span className="chip wa">Expired</span> Demo record {licence.previous.id} ended {licence.previous.ended}. A draft does not renew it.</>
          ) : licence.state === "none" ? (
            <><span className="chip">None</span> This demo session holds no entitlement for this version.</>
          ) : (
            <>
              <span className={`chip ${TONE[licence.state]}`}>{ENTITLEMENT_LABEL[licence.state]}</span>{" "}
              <span className="mono">{licence.id}</span> · {dateText(licence.start!)} to {dateText(licence.end!)}
              {licence.state === "paused" && " · no use while paused"}
              {licence.state === "canceled_at_period_end" && " · use stops at the end date"}
            </>
          )}
        </dd>
        <dt>Demo date</dt>
        <dd>{dateText(licence.today)}</dd>
      </dl>

      {actions.length > 0 && (
        <div className="acts" role="group" aria-label={`Demo licence actions for ${name}`}>
          {actions.map((a) => (
            <button key={a} type="button" className={`btn${a === "start_trial" ? " p" : ""}`} onClick={() => act(a)}>{ACTION_LABEL[a]}</button>
          ))}
        </div>
      )}
      <p
        ref={result}
        tabIndex={-1}
        role="status"
        className={`sm ${message && !message.done ? "bad-t" : ""}`}
        data-testid="licence-result"
        data-outcome={message ? (message.done ? "done" : "refused") : "none"}
      >
        {message
          ? `${message.done ? "Done" : "Refused"}: ${message.text}${blocked && message.done ? ` ${blocked}` : ""}`
          : blocked ?? "No licence action yet. A demo trial charges nothing and grants research use only."}
      </p>

      <div className="g3" data-testid="licence-separation">
        <div className="card col" style={{ gap: 6 }}>
          <h4 className="sec">1 · Entitlement</h4>
          <p className="sm">May this workspace use v{licence.version}?</p>
          <p className="sm b" data-testid="sep-entitlement">
            {licence.state === "trial" || licence.state === "canceled_at_period_end"
              ? `Yes, until ${dateText(licence.end!)}`
              : licence.state === "paused" ? "Not while paused" : "No"}
          </p>
          <p className="xs mu">A demo record. No payment, invoice or refund exists.</p>
        </div>
        <div className="card col" style={{ gap: 6 }}>
          <h4 className="sec">2 · Execution</h4>
          <p className="sm">Where can it run? <span className="mu">{exec.runtime}.</span></p>
          <ul className="col" style={{ margin: 0, paddingLeft: 18, gap: 4 }}>
            <Can label="Research workspace" testId="exec-research" {...exec.research} />
            <Can label="Paper portfolio" testId="exec-paper" {...exec.paper} />
            <Can label="Live trading" testId="exec-live" {...exec.live} />
          </ul>
          {exec.research.allowed && (
            <Link className="btn s" href={`/models/builder?model=${licence.modelId}`} data-testid="open-research">
              Open in research workspace
            </Link>
          )}
        </div>
        <div className="card col" style={{ gap: 6 }}>
          <h4 className="sec">3 · Capital</h4>
          <p className="sm">How much money does it put to work?</p>
          <p className="sm b" data-testid="sep-capital">USD {usd(capital.allocated)} allocated</p>
          <p className="xs mu">
            {capital.statement} The paper account PF-01 keeps its fixture cash of USD {usd(capital.paperCash, 2)};{" "}
            <Link href="/portfolio">funding it is a separate step</Link>.
          </p>
        </div>
      </div>

      <details>
        <summary className="sm">What each entitlement state means</summary>
        <div className="tw" role="region" aria-label="Entitlement states" tabIndex={0}>
          <table className="tbl fit sm">
            <thead><tr><th scope="col">State</th><th scope="col">Access</th><th scope="col">In this demo</th></tr></thead>
            <tbody>
              {ENTITLEMENT_TAXONOMY.map((t) => (
                <tr key={t.state}>
                  <th scope="row">{t.label}</th>
                  <td>{t.access}</td>
                  <td>{t.supported ? "Simulated" : "Not available"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
