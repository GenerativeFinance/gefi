"use client";
// G04-S09 to S11 on /portfolio#pf-steps: drift preview with a one-off threshold, manual override of one holding, and the
// review / simulated receipt states. The threshold and the override recalculate in this tab from the frozen PF-01
// snapshot; every other state is a labelled demo fixture. Nothing is submitted, stored or sent to a broker.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { BoardRow, BoardScreen } from "@/lib/m8/paper-portfolio-board";
import { applyOverride, driftTableRows, overrideTableRows, previewWithBand, recalcId, recalcSummary, type Recalc } from "@/lib/m8/paper-portfolio-tools";
import { usd } from "@/lib/m8/fixtures";
import { PaperBoardScreen, useBoardState, type FormOutcome } from "./paper-board-screen";
import styles from "./paper-board.module.css";

type Step = "drift" | "override" | "receipt";
/** A result calculated in this tab, shown only while its state is the one selected. */
type Computed = { forState: string; rows: BoardRow[]; kv: [string, string][]; title: string; text: string } | null;

/** Which step a URL opens: ?receipt= or ?step=receipt opens the review, ?override= or ?step=override the override. */
export function stepFromParams(get: (name: string) => string | null): Step {
  const named = get("step");
  if (named === "drift" || named === "override" || named === "receipt") return named;
  return get("receipt") ? "receipt" : get("override") ? "override" : "drift";
}

export function PortfolioSteps({ screens, initial }: { screens: Record<Step, BoardScreen>; initial: { step: Step; drift: string; override: string; receipt: string } }) {
  const params = useSearchParams();
  const urlStep = stepFromParams(name => params.get(name));
  const [step, setStep] = useState<Step>(urlStep || initial.step);
  // A link on this page to another step (for example "Adjust by hand" or "Review simulated orders") changes the URL
  // without remounting this component, so the open step follows the URL.
  const seen = useRef(urlStep);
  useEffect(() => {
    if (seen.current === urlStep) return;
    seen.current = urlStep;
    setStep(urlStep);
  }, [urlStep]);
  function openStep(next: Step) {
    setStep(next);
    const url = new URL(window.location.href);
    for (const name of ["step", "drift", "override", "receipt"]) if (name !== next) url.searchParams.delete(name);
    if (next !== "drift") url.searchParams.set("step", next);
    seen.current = next;
    window.history.replaceState(window.history.state, "", url);
  }
  const tabs = useRef<Record<Step, HTMLButtonElement | null>>({ drift: null, override: null, receipt: null });
  const labels: Record<Step, string> = { drift: "Drift preview", override: "Manual override", receipt: "Review and simulated receipt" };
  return <section className="card col" id="pf-steps" tabIndex={-1} aria-labelledby="pf-steps-h">
    <h2 className="b" id="pf-steps-h">Drift preview, manual override and review</h2>
    <p className="sm mu">Paper / research example on the frozen PF-01 snapshot. The threshold and override below recalculate in this tab; the other states are labelled demo fixtures. No order is sent and nothing is stored.</p>
    <div className={styles.actions} role="group" aria-label="Rebalance step">
      {(Object.keys(labels) as Step[]).map(s => <button key={s} ref={el => { tabs.current[s] = el; }} type="button" className={`btn ${step === s ? "p" : "s"}`}
        aria-pressed={step === s} onClick={() => openStep(s)}>{labels[s]}</button>)}
    </div>
    {step === "drift" && <DriftStep screen={screens.drift} initial={initial.drift} />}
    {step === "override" && <OverrideStep screen={screens.override} initial={initial.override} />}
    {step === "receipt" && <ReceiptStep screen={screens.receipt} initial={initial.receipt} />}
  </section>;
}

function DriftStep({ screen, initial }: { screen: BoardScreen; initial: string }) {
  const [key, setKey] = useBoardState(screen, initial, "drift");
  const [computed, setComputed] = useState<Computed>(null);
  const shown = computed?.forState === key ? computed : null;
  function submit(values: Record<string, string>): FormOutcome {
    const r = previewWithBand({ fee: values.fee, reserve: values.reserve, band: values.band });
    if (!r.ok) {
      setComputed(null);
      if (r.reason === "reserve") return { ok: false, field: "reserve", message: `${r.message.replace("Cash after would be", "The proposal would end at")} Lower the cash to keep, or adjust a holding by hand.`, state: "shortfall" };
      return { ok: false, field: r.field ?? undefined, message: r.message, state: r.field === "fee" ? "invalidfee" : undefined };
    }
    const band = Number(values.band);
    const left = r.rows.filter(x => x.source === "Left alone").map(x => x.symbol);
    setComputed({ forState: band > 0 ? "threshold" : "full", rows: driftTableRows(r), kv: summary(r), title: `Your preview · ${r.orders} whole-share order${r.orders === 1 ? "" : "s"} at ${r.feeBps} bps`,
      text: `Calculated in this tab. Total drift goes from 20.16 to ${(r.totalAbsDrift * 100).toFixed(2)} points with fees ${usd(r.fees, 4)} and cash after ${usd(r.endCash, 4)}.${band > 0 ? ` Threshold ${values.band} pp: ${left.length ? `${left.join(", ")} left alone` : "no holding left alone"}. This is a one-off preview setting, not a stored rule.` : ""} Cash + holdings + fees = ${usd(r.reconciliation.sum, 4)}.` });
    return { ok: true, message: "Preview calculated in this tab. It is a paper proposal; nothing was submitted.", state: band > 0 ? "threshold" : "full" };
  }
  return <PaperBoardScreen screen={screen} screenKey="drift" stateKey={key} level={2} onSubmit={submit}
    onStateChange={setKey} rows={shown?.rows} kv={shown?.kv}
    statusOverride={shown ? { title: shown.title, text: shown.text } : null}
    afterStatus={<p className="xs mu">The accepted rebalance flow, with its snapshot choices, review and simulated receipt, is <Link href="#pf-rebalance">above</Link>.</p>} />;
}

function summary(r: Recalc): [string, string][] {
  const kv = recalcSummary(r).filter(([k]) => k !== "Override");
  return [["Drift now, all positions", "20.16 pp in total · largest BND −9.19 pp"], ...kv];
}

function OverrideStep({ screen, initial }: { screen: BoardScreen; initial: string }) {
  const [key, setKey] = useBoardState(screen, initial, "override");
  const [computed, setComputed] = useState<Computed>(null);
  const shown = computed?.forState === key ? computed : null;
  function submit(values: Record<string, string>): FormOutcome {
    const r = applyOverride({ symbol: values.sym, change: values.chg, reason: values.why });
    if (!r.ok) {
      setComputed(null);
      return { ok: false, field: r.field ?? undefined, message: r.message, state: r.reason === "oversell" ? "oversell" : r.reason === "reserve" ? "reserve" : "invalid" };
    }
    const changed = r.rows.find(x => x.source === "Manual override");
    setComputed({ forState: changed ? "applied" : "none", rows: overrideTableRows(r), kv: recalcSummary(r),
      title: changed ? `${changed.symbol}: ${changed.qtyAfter} shares after your change · proposal ${recalcId(r)}` : "The proposal is as calculated",
      text: `Recalculated in this tab. ${changed ? `${changed.symbol} is marked “Manual override” in text. Reason: “${values.why.trim()}”. ` : ""}${r.orders} orders, fees ${usd(r.fees, 4)}, cash after ${usd(r.endCash, 4)}, drift left ${(r.totalAbsDrift * 100).toFixed(2)} pp in total. The override applies to this proposal only; targets are unchanged and nothing was submitted.` });
    return { ok: true, message: "Recalculated in this tab. The proposal now has a new ID; nothing was submitted.", state: changed ? "applied" : "none" };
  }
  return <PaperBoardScreen screen={screen} screenKey="override" stateKey={key} level={2} onSubmit={submit}
    onStateChange={setKey} rows={shown?.rows} kv={shown?.kv}
    statusOverride={shown ? { title: shown.title, text: shown.text } : null} />;
}

function ReceiptStep({ screen, initial }: { screen: BoardScreen; initial: string }) {
  const [key, setKey] = useBoardState(screen, initial, "receipt");
  return <PaperBoardScreen screen={screen} screenKey="receipt" stateKey={key} level={2} onStateChange={setKey}
    afterStatus={<p className="xs mu">Labelled examples of the review and receipt. To produce a simulated receipt from your own inputs, use the rebalance <Link href="#pf-rebalance">above</Link>. A simulated receipt is not a broker confirmation.</p>} />;
}
