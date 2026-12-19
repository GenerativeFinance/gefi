"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { demoState, g07Href, stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import { dayText, daysBetween, daysLeft, entitlementEndIso, entitlementSplit } from "@/lib/m8/marketplace-board";
import { ACTION_LABEL, availableLicenceActions, executionState, licenceAct, startLicence, type Licence, type LicenceAction } from "@/lib/m8/demo-licence";
import { MODELS } from "@/lib/m8/model-workspace";
import { useWorkspace } from "./workspace-provider";
import {
  BoardActions, BoardCards, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles, boardStyles,
} from "./g07-board";

const HERE = "/marketplace/entitlements";
const LIVE = ["active", "none", "paused", "cancelling", "expired"];
const STATE_KEY: Record<Licence["state"], string> = { none: "none", trial: "active", paused: "paused", canceled_at_period_end: "cancelling", expired: "expired" };
const STATE_TEXT: Record<Licence["state"], string> = {
  none: "No entitlement", trial: "Demo trial · in force", paused: "Paused", canceled_at_period_end: "Cancelled at period end · in force", expired: "Expired",
};

/**
 * G07-S09 · Your entitlements. Lists every model version with its entitlement in this tab, using
 * the existing browser-memory demo licence (start, pause, resume, cancel, reach the end date).
 * Requests, decisions, revocations and acknowledgement IDs need an entitlement service that does
 * not exist; those states are demo states.
 */
export function EntitlementLedger({ screen, defs, requested }: { screen: BoardScreen; defs: readonly Definition[]; requested: string }) {
  const { marketplaceLicences: licences, keepMarketplaceLicence } = useWorkspace();
  const [message, setMessage] = useState<{ done: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const result = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (tick) result.current?.focus(); }, [tick]);
  const demo = demoState(screen, requested, LIVE);
  const trial = licences["MDL-0007"] ?? startLicence("MDL-0007");
  const liveKey = STATE_KEY[trial.state];
  const split = entitlementSplit(licences);
  const readOnly = demo?.key === "denied";
  const offline = demo?.key === "offline";
  // Any demo state stands for a record this tab does not hold, so the tab's own trial is not changed from it.
  const actionsOff = !!demo;

  const base = stateOf(screen, liveKey);
  const liveState = trial.state === "trial" ? { ...base, text: `Demo trial ${trial.id} started for v${trial.version}. It ends ${dayText(trial.end!)}. Nothing was charged. May this workspace use v${trial.version}? Yes, until ${dayText(trial.end!)}. Research workspace: Yes. Paper portfolio: No. Live trading: No. Capital: USD 0 allocated.` }
    : trial.state === "paused" ? { ...base, title: `${trial.id} is paused · the end date stays ${dayText(trial.end!)}`, text: `Paused in this browser tab. Research use stops until you resume; the end date stays ${dayText(trial.end!)}. May this workspace use v${trial.version}? Not while paused. Pausing does not extend the period. No acknowledgement ID exists because no entitlement service was contacted.` }
      : trial.state === "canceled_at_period_end" ? { ...base, title: `Cancelled at period end · use continues until ${dayText(trial.end!)}`, text: `Cancelled at period end in this browser tab. Research use continues until ${dayText(trial.end!)}, then stops. Because no paid period exists, nothing is refunded and nothing is charged. You can keep the trial (undo cancel) before the end date. No acknowledgement ID exists because no entitlement service was contacted.` }
        : trial.state === "expired" ? { ...base, text: `On ${dayText(trial.end!)} ${trial.id} reached its end date and expired; results already made are kept. A second demo trial for v${trial.version} is not offered; ask the publisher about terms.` }
          : { ...base, text: `No entitlement is in force: ${split.none} models have none and ${split.expired} has expired. This is the record in this browser tab, not a failure to load, and it is not a price.` };

  function act(action: LicenceAction) {
    if (actionsOff) return;
    const r = licenceAct(trial, action);
    keepMarketplaceLicence(r.licence);
    setMessage({ done: r.done, text: r.message });
    setTick((n) => n + 1);
  }

  const rows = MODELS.map((record) => {
    const licence = licences[record.id] ?? startLicence(record.id);
    const exec = executionState(licence);
    const previous = licence.state === "none" ? licence.previous : null;
    const endIso = licence.end ?? (previous ? entitlementEndIso(previous.ended) : null);
    return {
      record, licence, exec,
      id: licence.id ?? previous?.id ?? "None",
      state: previous ? "Expired" : STATE_TEXT[licence.state],
      start: licence.start ? dayText(licence.start) : previous ? "Not recorded" : "None",
      end: endIso ? dayText(endIso) : "None",
      research: previous
        ? `No · the entitlement ended${record.capability === "local_fixture" ? "" : ", and no runtime is connected"}`
        : `${exec.research.allowed ? "Yes" : "No"} · ${exec.research.reason || "no entitlement for this version"}`,
      left: !endIso ? "Not applicable" : offline ? "Unavailable while offline"
        : licence.state === "expired" || previous ? `0 · ended ${daysBetween(endIso, licence.today)} days earlier`
          : String(daysLeft(endIso, licence.today)),
    };
  });
  const actions = availableLicenceActions(trial).filter((a) => a !== "start_trial");
  const hideRows = demo?.noRows;

  return (
    <div className="col">
      <BoardNav current="entitlements" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? (trial.id
        ? `Northwind Analytics (demo) · ${trial.id} · MDL-0007 v1.3 · ${dayText(trial.start!)} to ${dayText(trial.end!)} · ${STATE_TEXT[trial.state].toLowerCase()} · demo date ${dayText(trial.today)} · browser tab only`
        : "Northwind Analytics (demo) · no entitlement started in this tab · demo date 7 Dec 2026")} />
      {demo ? <BoardStateBanner state={demo} demo here={HERE} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={liveKey === "none" ? <Link className="btn p" href={g07Href("request")}>Request for MDL-0007 v1.3</Link>
            : liveKey === "expired" ? <Link className="btn p" href="/marketplace/developers">Find the publisher</Link> : <span />} />
      )}
      <BoardTiles kv={demo?.kv ?? [
        ["In force", split.inForce ? `${split.inForce} · ${trial.id}` : "0"],
        ["Paused", String(split.paused)],
        ["Expired", `${split.expired} · ${["ENT-DEMO-0012", ...(trial.state === "expired" ? [trial.id] : [])].join(", ")}`],
        ["No entitlement", `${split.none} of 6 models`],
        ["Days left (in force)", split.inForce && trial.end ? `${daysLeft(trial.end, trial.today)} of 14` : "Not applicable"],
        ["Charged", "Nothing · no price exists"],
      ]} />
      {!hideRows && demo?.rows && (
        <BoardTable label={`${screen.tableLabel} · demo state “${demo.label}”`} cols={screen.cols ?? []} rows={demo.rows} minW="1100px" testId="entitlement-table" />
      )}
      {!hideRows && !demo?.rows && (
        <div className="tw" role="region" aria-label={screen.tableLabel} tabIndex={0} data-testid="entitlement-table">
          <table className={`tbl sm ${boardStyles.wrapTable}`} style={{ minWidth: 1100 }}>
            <thead><tr>{screen.cols?.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.record.id} aria-current={row.record.id === "MDL-0007" && row.licence.id ? "true" : undefined} data-testid={`ent-${row.record.id}`}>
                  <th scope="row" className="mono">{row.id}</th>
                  <td>{row.record.id} v{row.record.version} · {row.record.name}</td>
                  <td data-testid={`ent-state-${row.record.id}`}>{row.state}</td>
                  <td>{row.start}</td>
                  <td>{row.end}</td>
                  <td>{row.left}</td>
                  <td>{row.research}</td>
                  <td>No · {row.exec.paper.reason} {row.exec.live.reason}</td>
                  <td><Link className="btn s" href={`/marketplace?model=${row.record.id}#marketplace-selection`}>Open model<span className="sr-only"> {row.record.id} v{row.record.version}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {trial.id && actions.length > 0 && !hideRows && (
        <div role="group" aria-label={`Demo licence actions for ${trial.id}`} className={boardStyles.actions}>
          {actions.map((a) => (
            <button key={a} type="button" className="btn" aria-disabled={actionsOff || undefined}
              aria-describedby={actionsOff ? "ent-actions-off" : undefined} onClick={() => act(a)}>
              {ACTION_LABEL[a]}<span className="sr-only"> {trial.id}</span>
            </button>
          ))}
        </div>
      )}
      {actionsOff && trial.id && <p id="ent-actions-off" className="sm">{readOnly ? "Only the project owner (Ana Ribeiro) can change an entitlement." : offline ? "You are offline" : "Changes are off in this demo state: the table shows the spec’s record, not the trial in this tab."} Nothing was changed and nothing is queued.</p>}
      {!trial.id && <p className="sm mu">To start the 14-day demo trial for research use, open <Link href="/marketplace?model=MDL-0007#marketplace-selection">Atlas cash-flow &amp; runway v1.3</Link>. Nothing is charged.</p>}
      <p ref={result} tabIndex={-1} role="status" className="sm" data-testid="ent-result">
        {message ? `${message.done ? "Done" : "Refused"}: ${message.text}` : ""}
      </p>
      {!demo?.noCards && (
        <details className="card">
          <summary className="sm">{screen.cardsTitle} · design fixture</summary>
          <p className="xs mu">An example from the spec. In this build the trial lives in this browser tab and no acknowledgement IDs exist, because no entitlement service is connected.</p>
          <BoardCards cards={screen.cards ?? []} headingLevel={3} />
        </details>
      )}
      {screen.tables?.map((t) => <BoardTable key={t.title} label={t.title} cols={t.cols} rows={t.rows} minW={t.minW} />)}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={HERE} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
