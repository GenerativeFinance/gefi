"use client";
// G04-S07 (#1545): the risk page with a loss calculation from falls the reader types. Local arithmetic, nothing stored.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { usd } from "@/lib/m8/fixtures";
import type { BoardScreen } from "@/lib/m8/paper-portfolio-board";
import { CURRENCY, PRICE_DATE_LABEL } from "@/lib/m8/paper-rebalance";
import { STRESS_NO_ACCESS, parseFall, stressLoss, stressUnavailable, type FallField, type StressResult } from "@/lib/m8/paper-risk-stress";
import { BoardTableView, PaperBoardScreen, useBoardState, type BoardNavItem } from "./paper-board-screen";
import styles from "./paper-board.module.css";

const FIELDS: { id: FallField; label: string; hint: string }[] = [
  { id: "shares", label: "Fall in shares: VTI and the four stocks (%)", hint: "From 0 to 100. Use a period for decimals." },
  { id: "bond", label: "Fall in the bond fund: BND (%)", hint: "From 0 to 100. Use a period for decimals." },
];
const CHANGED = "Inputs changed, so the earlier result was removed.";

export function PaperRiskPage({ screen, initialState, nav }: { screen: BoardScreen; initialState: string; nav: BoardNavItem[] }) {
  const [key, setKey] = useBoardState(screen, initialState, "state");
  return <PaperBoardScreen screen={screen} screenKey="risk" stateKey={key} onStateChange={setKey} nav={nav}
    afterCards={<StressSection unavailable={stressUnavailable(key)} />} />;
}

function StressSection({ unavailable }: { unavailable: string | null }) {
  const [values, setValues] = useState<Record<FallField, string>>({ shares: "", bond: "" });
  const [errors, setErrors] = useState<Partial<Record<FallField, string>>>({});
  const [result, setResult] = useState<Extract<StressResult, { ok: true }> | null>(null);
  const [notice, setNotice] = useState("");
  const inputs = useRef<Partial<Record<FallField, HTMLInputElement | null>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (result) heading.current?.focus(); }, [result]);

  function change(field: FallField, value: string) {
    setValues(v => ({ ...v, [field]: value }));
    setErrors(e => ({ ...e, [field]: undefined }));
    // Kept while typing goes on, so the next keystroke does not cut the announcement off.
    setNotice(n => result || n === CHANGED ? CHANGED : "");
    setResult(null);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable) return;
    const shares = parseFall(values.shares, "shares"), bond = parseFall(values.bond, "bond");
    if (!shares.ok || !bond.ok) {
      setErrors({ shares: shares.ok ? undefined : shares.message, bond: bond.ok ? undefined : bond.message });
      setResult(null);
      setNotice(`Nothing was calculated. Correct the marked field${shares.ok || bond.ok ? "" : "s"}.`);
      inputs.current[shares.ok ? "bond" : "shares"]?.focus();
      return;
    }
    const next = stressLoss({ shares: shares.pct, bond: bond.pct });
    setErrors({});
    setResult(next.ok ? next : null);
    setNotice(next.ok ? `Calculated loss: ${CURRENCY} ${usd(next.loss, 2)}, ${(next.share * 100).toFixed(2)}% of the portfolio.` : next.reason);
  }

  // Without access the page shows no holding, and the text and labels below would name them.
  if (unavailable === STRESS_NO_ACCESS) return <section className="card col" aria-labelledby="pf-stress-h" data-testid="risk-stress">
    <h2 className="b" id="pf-stress-h">Loss if prices fall by amounts you choose</h2>
    <p className="sm"><b>Not available in this example.</b> {unavailable}</p>
  </section>;

  return <section className="card col" aria-labelledby="pf-stress-h" data-testid="risk-stress">
    <h2 className="b" id="pf-stress-h">Loss if prices fall by amounts you choose</h2>
    <p className="sm">This multiplies the demo holdings at the {PRICE_DATE_LABEL} by the falls you type. Cash does not change. It is not a forecast or an approved risk study, and it is not compared with any limit. Nothing is sent or saved.</p>
    {unavailable && <p className="sm" id="pf-stress-off"><b>Not available in this example.</b> {unavailable}</p>}
    <form className={styles.form} noValidate onSubmit={submit} aria-label="Falls to calculate">
      {FIELDS.map(f => {
        const error = unavailable ? undefined : errors[f.id], reading = parseFall(values[f.id], f.id);
        return <div key={f.id} className="col">
          <label htmlFor={`pf-fall-${f.id}`}>{f.label}</label>
          <input id={`pf-fall-${f.id}`} ref={el => { inputs.current[f.id] = el; }} className="btn" style={{ minHeight: 44 }} inputMode="decimal" autoComplete="off" value={values[f.id]}
            disabled={!!unavailable} aria-invalid={!!error} aria-describedby={`${unavailable ? "pf-stress-off " : ""}pf-fall-${f.id}-help${reading.ok ? ` pf-fall-${f.id}-reading` : ""}`}
            onChange={event => change(f.id, event.target.value)} />
          <p id={`pf-fall-${f.id}-help`} className={`xs ${error ? styles.err : "mu"}`}>{error ? `Error: ${error}` : f.hint}</p>
          {reading.ok && <p id={`pf-fall-${f.id}-reading`} className="xs">Read as {reading.pct.toFixed(2)}%</p>}
        </div>;
      })}
      <div className={styles.actions}><button type="submit" className="btn p" style={{ minHeight: 44 }} disabled={!!unavailable} aria-describedby={unavailable ? "pf-stress-off" : undefined}>Calculate the loss</button></div>
      <p role="status" aria-live="polite" className="sm">{unavailable ? "" : notice}</p>
    </form>
    {result && !unavailable && <section className="col" aria-labelledby="pf-stress-result">
      <h3 className="b" id="pf-stress-result" ref={heading} tabIndex={-1}>Loss of {CURRENCY} {usd(result.loss, 2)}, {(result.share * 100).toFixed(2)}% of the portfolio</h3>
      <p className="sm">Modelled from the falls you entered, not a forecast. The share is the loss divided by the {CURRENCY} {usd(result.value, 2)} total.</p>
      <BoardTableView label={`Loss by group (${CURRENCY})`} minW="560px" cols={["Group", "Value now", "Fall entered", "Loss", "Value after"]} rows={[
        ...result.rows.map(r => [r.name, usd(r.value, 2), r.name === "Cash" ? "None, cash is unchanged" : `${r.pct.toFixed(2)}%`, usd(r.loss, 2), usd(r.after, 2)]),
        ["Total", usd(result.value, 2), "—", usd(result.loss, 2), usd(result.after, 2)],
      ]} />
    </section>}
  </section>;
}
