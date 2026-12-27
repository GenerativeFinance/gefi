"use client";

// My workspace (#1256): one saved run. Its versions, the stored inputs and the service's result with the check that
// the service got the same result when it calculated again, the four independent labels, the difference from the
// version before, "Change an input", which saves a new version and never rewrites an earlier one, and "Erase this run".
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ASM_0007_V4, runCashFlow } from "@/lib/m8/fixtures";
import { readRunwayInput } from "@/lib/m8/model-workspace";
import {
  INPUT_LABELS, NOTICE_TEXT, PERSONAL_ROUTE, RUN_LABELS, SAVE_UNSURE, firstNegativeText, inputRows, isPageRefusal, readRun, readRunVersion, runHref, runwayText,
  sameResult, saveProblem, saveRun, savedAtText, savedLabel, usdAmount, versionDifference, type Fetcher, type Refusal, type RunVersionView, type SixInputs,
} from "@/lib/m8/personal-workspace";
import type { RunErasure } from "@/lib/m8/personal-erasure";
import { reportHref } from "@/lib/m8/personal-report";
import { EraseRun, ErasedRun, type Busy } from "./erase-run";
import css from "./personal.module.css";

const IDS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"] as const;
type InputId = (typeof IDS)[number];
const isRate = (id: InputId) => INPUT_LABELS[id].unit.startsWith("%");
const FIELD_LABEL: Record<InputId, string> = {
  "A-01": "Opening cash (USD)",
  "A-02": "Revenue, first month (USD)",
  "A-03": "Revenue growth (% a month)",
  "A-04": "Gross margin (% of revenue)",
  "A-05": "Operating expenses, first month (USD)",
  "A-06": "Expense growth (% a month)",
};
/** The text a field starts with: percentage points for rates (0.04 is shown as 4), plain USD otherwise. */
const fieldText = (id: InputId, value: number) => (isRate(id) ? String(Number((value * 100).toPrecision(12))) : String(value));

type Loaded = { versions: RunVersionView[]; record: RunVersionView };
type State = { kind: "loaded"; data: Loaded } | { kind: "missing" } | { kind: "problem"; reason: string } | null;

/** Month-end cash drawn in this tab from the stored inputs, with the same rows as a table. */
function CashChart({ record }: { record: RunVersionView }) {
  const periods = useMemo(() => runCashFlow(ASM_0007_V4, record.inputs), [record.inputs]);
  const firstNegative = periods.find((p) => p.cash < 0) ?? null;
  const tab = { runwayMonths: firstNegative ? firstNegative.month - 1 : null, firstNegativeLabel: firstNegative?.label ?? null, closingCash: periods[periods.length - 1].cash };
  const same = sameResult(tab, record.summary);
  const W = 640, H = 240, L = 8, R = 632, T = 12, B = 228;
  const high = Math.max(0, ...periods.map((p) => p.cash)), low = Math.min(0, ...periods.map((p) => p.cash));
  const y = (value: number) => B - ((value - low) / (high - low || 1)) * (B - T);
  const slot = (R - L) / periods.length;
  const finding = firstNegative ? `first below zero in ${firstNegative.label}` : "never below zero";
  const title = `Month-end cash, Jan 2027 to Dec 2028: ${finding}`;
  return (
    <section className={css.panel} aria-labelledby="personal-chart" data-testid="personal-chart">
      <h3 id="personal-chart" className={css.h3}>{title}</h3>
      <div className={css.chart}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`${title}. USD, 24 monthly bars from ${usdAmount(periods[0].cash)} in Jan 2027 to ${usdAmount(tab.closingCash)} in Dec 2028. The exact values are in the table below.`}>
          {periods.map((p, i) => {
            const top = Math.min(y(p.cash), y(0)), height = Math.max(1, Math.abs(y(p.cash) - y(0)));
            return <rect key={p.month} x={L + slot * i + slot * 0.18} y={top} width={slot * 0.64} height={height} fill={p.cash < 0 ? "#F87171" : "#6D5BFF"} />;
          })}
          <line x1={L} x2={R} y1={y(0)} y2={y(0)} stroke="#A3AAC2" strokeWidth="1" />
        </svg>
      </div>
      <p className={css.muted}>
        USD. The vertical scale starts at <span className={css.whole}>{usdAmount(low)}</span> and ends at {usdAmount(high)}; the line is zero. Bars below the line are months with cash below zero.
        Drawn in this tab from the stored inputs of {record.displayId} v{record.version}. The figures above the chart are the service&rsquo;s.
      </p>
      {!same && (
        <p className={`${css.message} ${css.warn}`} data-testid="personal-chart-differs">
          This tab calculates a different result from the stored inputs: runway {runwayText(tab.runwayMonths)}, first month below zero {firstNegativeText(tab.firstNegativeLabel)},
          cash at the end of Dec 2028 <span className={css.whole}>{usdAmount(tab.closingCash)}</span>. The service&rsquo;s record says {runwayText(record.summary.runwayMonths)}, {firstNegativeText(record.summary.firstNegativeLabel)} and <span className={css.whole}>{usdAmount(record.summary.closingCash)}</span>. Both are shown; neither replaces the other.
        </p>
      )}
      <details className={css.details}>
        <summary>Exact values</summary>
        <div className={css.scroll} role="region" tabIndex={0} aria-label={`Month-end cash of ${record.displayId} version ${record.version}, 24 months`}>
          <table className={css.table}>
            <thead><tr><th scope="col">Month</th><th scope="col" className={css.num}>Month-end cash (USD)</th></tr></thead>
            <tbody>{periods.map((p) => <tr key={p.month}><th scope="row">{p.label}</th><td className={css.num}>{usdAmount(p.cash)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

/** The number this page reads in a field, before it is saved: "540.000" is five hundred and forty, not a thousand times that. */
function reading(id: InputId, text: string): string {
  const read = readRunwayInput({ id, unit: INPUT_LABELS[id].unit }, text);
  if (!read.ok) return "Not read as a number yet.";
  return `Read as ${isRate(id) ? `${Number((read.value * 100).toPrecision(12)).toLocaleString("en-US", { maximumFractionDigits: 10 })}%` : `$${read.value.toLocaleString("en-US", { maximumFractionDigits: 10 })}`}.`;
}

function ChangeForm({ asks, latest, busy, setBusy, onSaved, onRefusal }: {
  asks: Fetcher; latest: RunVersionView; busy: Busy; setBusy: (busy: Busy) => void; onSaved: (record: RunVersionView) => void; onRefusal: (refusal: Refusal, said: string) => void;
}) {
  const [text, setText] = useState<Record<InputId, string>>(() => Object.fromEntries(IDS.map((id) => [id, fieldText(id, latest.inputs[id])])) as Record<InputId, string>);
  const [errors, setErrors] = useState<Partial<Record<InputId, string>>>({});
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // True once an answer was lost: that save may have been stored, so from then on nothing here reads "not saved".
  const [unsure, setUnsure] = useState(false);
  const tick = useRef<HTMLInputElement>(null);
  const next = `v${latest.version + 1}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const found: Partial<Record<InputId, string>> = {};
    const inputs = {} as Record<InputId, number>;
    for (const id of IDS) {
      const read = readRunwayInput({ id, unit: INPUT_LABELS[id].unit }, text[id]);
      // A field left as it was keeps the stored number exactly; the text shows at most 12 significant digits.
      if (text[id] === fieldText(id, latest.inputs[id])) inputs[id] = latest.inputs[id];
      else if (read.ok) inputs[id] = read.value;
      else found[id] = read.message;
    }
    setErrors(found);
    const firstBad = IDS.find((id) => found[id]);
    if (firstBad) {
      setProblem(saveProblem("Correct the marked inputs. Nothing was sent and nothing was saved.", unsure));
      event.currentTarget.querySelector<HTMLInputElement>(`#personal-change-${firstBad}`)?.focus();
      return;
    }
    if (IDS.every((id) => inputs[id] === latest.inputs[id])) return setProblem(saveProblem(`These inputs equal ${latest.displayId} v${latest.version}. Change at least one input to make ${next}. Nothing was sent.`, unsure));
    if (!consent) {
      setProblem(saveProblem("Tick the box to confirm the copy. Nothing was sent and nothing was saved.", unsure));
      tick.current?.focus();
      return;
    }
    setBusy("save");
    setProblem(null);
    const outcome = await saveRun(inputs as SixInputs, consent, { runId: latest.displayId, version: latest.version }, undefined, asks);
    setBusy(null);
    if (outcome.kind === "ok") return onSaved(outcome.data);
    if (isPageRefusal(outcome)) return onRefusal(outcome, unsure ? SAVE_UNSURE : `${latest.displayId} ${next} was not saved.`);
    if (outcome.kind === "unconfirmed") setUnsure(true);
    setProblem(saveProblem(outcome.kind === "not_found" ? "The workspace service did not find this run. Nothing was saved." : outcome.reason, unsure));
  }

  return (
    <form className={css.panel} onSubmit={submit} noValidate aria-labelledby="personal-change" data-testid="personal-change">
      <h3 id="personal-change" className={css.h3}>Change an input</h3>
      <p>Saving makes {latest.displayId} {next} from these six inputs. {latest.displayId} v{latest.version} and every earlier version stay as they are.</p>
      <div className={css.fields}>
        {IDS.map((id) => (
          <div key={id} className={css.field}>
            <label htmlFor={`personal-change-${id}`}>{FIELD_LABEL[id]}</label>
            <input id={`personal-change-${id}`} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={text[id]}
              aria-invalid={errors[id] ? true : undefined} aria-describedby={errors[id] ? `personal-change-${id}-error` : `personal-change-${id}-reading`}
              onChange={(event) => { setText((before) => ({ ...before, [id]: event.target.value })); setProblem(null); }} />
            {errors[id] && <span id={`personal-change-${id}-error`} className={css.muted}>Error: {errors[id]}</span>}
            <span id={`personal-change-${id}-reading`} className={css.muted} data-testid={`personal-change-${id}-reading`}>{reading(id, text[id])}</span>
          </div>
        ))}
      </div>
      <dl className={css.facts}>
        <dt>Destination</dt><dd>My workspace · Only you</dd>
        <dt>What is copied</dt><dd>The six inputs in this form. The service calculates and stores its own result.</dd>
        <dt>Version to be created</dt><dd>{latest.displayId} {next}</dd>
      </dl>
      <p className={css.notice}>{NOTICE_TEXT}</p>
      <label className={css.check}>
        <input ref={tick} type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); setProblem(null); }} />
        <span>Copy these six inputs to My workspace as {latest.displayId} {next}. They are synthetic, not real company figures.</span>
      </label>
      <div className={css.row}>
        <button type="submit" className={`${css.button} ${css.primary}`} aria-disabled={busy !== null}>{busy === "save" ? "Saving…" : `Save as ${next}`}</button>
      </div>
      {problem && <p className={`${css.message} ${css.bad}`} role="alert" data-testid="personal-change-problem"><b>{unsure ? "Not confirmed." : "Not saved."}</b> {problem}</p>}
    </form>
  );
}

function Missing({ runId }: { runId: string | null }) {
  return (
    <section className={css.panel} aria-labelledby="personal-missing" data-testid="personal-run-missing">
      <h2 id="personal-missing" className={css.h2}>This run is not in your workspace</h2>
      <p>{runId ? <>My workspace has no saved run <span className={css.mono}>{runId}</span> with this version for the person signed in. A run you erased is not shown either.</> : "This address does not name a saved run."} Nothing is shown.</p>
      <div className={css.row}><Link className={`${css.button} ${css.primary}`} href={PERSONAL_ROUTE}>All saved runs</Link></div>
    </section>
  );
}

export function RunVersions({ asks, runId, version, onChanged, onRefusal }: {
  asks: Fetcher; runId: string | null; version: number | null; onChanged: () => void; onRefusal: (refusal: Refusal, said?: string) => void;
}) {
  const router = useRouter();
  // False once this view is gone: the person chose another one, or the page was closed for another account.
  const shown = useRef(true);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  // What was read, with the address it was read for: an answer for another run or version is never shown.
  const [held, setHeld] = useState<{ key: string; state: State }>({ key: "", state: null });
  const [attempt, setAttempt] = useState(0);
  const key = `${runId}/${version}/${attempt}`;
  const state = held.key === key ? held.state : null;
  const [justSaved, setJustSaved] = useState<RunVersionView | null>(null);
  const [erased, setErased] = useState<RunErasure | null>(null);
  // Saving a version and erasing the run never overlap. A version saved after the erasure would keep its figures while the page says that every version was erased.
  const [busy, setBusy] = useState<Busy>(null);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    const setState = (next: State) => setHeld({ key, state: next });
    void (async () => {
      const list = await readRun(runId, controller.signal, asks);
      if (controller.signal.aborted) return;
      if (isPageRefusal(list)) return onRefusal(list);
      if (list.kind === "not_found") return setState({ kind: "missing" });
      if (list.kind !== "ok") return setState({ kind: "problem", reason: list.reason });
      const versions = [...list.data.runs].sort((a, b) => a.version - b.version);
      if (versions.some((row, i) => row.displayId !== runId || (i > 0 && row.version === versions[i - 1].version)))
        return setState({ kind: "problem", reason: "The service returned records of another run, or one version twice. Nothing is shown." });
      const wanted = version ?? versions.at(-1)?.version;
      if (wanted === undefined || !versions.some((row) => row.version === wanted)) return setState({ kind: "missing" });
      // The one version on screen is read by itself, so the "calculated again" check is from this moment.
      const one = await readRunVersion(runId, wanted, controller.signal, asks);
      if (controller.signal.aborted) return;
      if (isPageRefusal(one)) return onRefusal(one);
      if (one.kind === "not_found") return setState({ kind: "missing" });
      if (one.kind !== "ok") return setState({ kind: "problem", reason: one.reason });
      if (one.data.displayId !== runId || one.data.version !== wanted) return setState({ kind: "problem", reason: "The service returned another record than the one asked for. Nothing is shown." });
      setState({ kind: "loaded", data: { versions, record: one.data } });
    })();
    return () => controller.abort();
  }, [asks, runId, version, key, onRefusal]);

  if (!runId) return <Missing runId={null} />;
  if (erased?.displayId === runId) return <ErasedRun record={erased} />;
  const current = state?.kind === "loaded" ? state.data : null;
  if (state?.kind === "missing") return <Missing runId={runId} />;
  if (state?.kind === "problem") return (
    <section className={`${css.panel} ${css.warn}`} aria-labelledby="personal-run-problem" data-testid="personal-run-problem">
      <h2 id="personal-run-problem" className={css.h2}>This run could not be read</h2>
      <p role="alert">{state.reason}</p>
      <div className={css.row}>
        <button type="button" className={css.button} onClick={() => setAttempt((n) => n + 1)}>Read again</button>
        <Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link>
      </div>
    </section>
  );
  if (!current) return <p className={css.message} role="status">Reading {runId} from My workspace.</p>;

  const { versions, record } = current;
  const latest = versions[versions.length - 1];
  const earlier = record.previousVersion === null ? null : versions.find((row) => row.version === record.previousVersion) ?? null;
  const difference = earlier ? versionDifference(earlier, record) : null;
  const saved = justSaved && justSaved.recordId === record.recordId;
  return (
    <>
      <div className={css.row}><Link className={css.link} href={PERSONAL_ROUTE}>All saved runs</Link></div>
      {saved && (
        <p className={`${css.message} ${css.ok}`} role="status" data-testid="personal-version-saved">
          <b>{savedLabel(record)}</b> at {savedAtText(record.savedAt)} (the service&rsquo;s time). {record.displayId} v{record.previousVersion} was not changed.
        </p>
      )}
      <section className={css.panel} aria-labelledby="personal-run" data-testid="personal-run">
        <div className={css.row}>
          <h2 id="personal-run" className={css.h2}>{record.displayId} · version {record.version}</h2>
          <span className={`${css.pill} ${css.pillSaved}`} data-testid="personal-save-state">{savedLabel(record)}</span>
        </div>
        <p className={css.muted}>Saved {savedAtText(record.savedAt)} (the service&rsquo;s time). {record.version === latest.version ? "This is the latest version." : `The latest version is v${latest.version}.`}</p>
        <nav aria-label={`Versions of ${record.displayId}`}>
          <ul className={css.versions}>
            {versions.map((row) => (
              <li key={row.recordId}>
                <Link className={css.button} href={runHref(row.displayId, row.version)} aria-current={row.version === record.version ? "page" : undefined}>
                  v{row.version}<span className="sr-only">, saved {savedAtText(row.savedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <ul className={css.figures} aria-label="Result stored by the service" data-testid="personal-run-figures">
          <li><span className={css.muted}>Runway</span><span className={css.value}>{runwayText(record.summary.runwayMonths)}</span></li>
          <li><span className={css.muted}>First month below zero</span><span className={css.value}>{firstNegativeText(record.summary.firstNegativeLabel)}</span></li>
          <li><span className={css.muted}>Cash, end of Dec 2028</span><span className={css.value}>{usdAmount(record.summary.closingCash)}</span></li>
        </ul>
        {record.summary.runwayMonths === null && <p className={css.muted}>&ldquo;24+&rdquo; means no month-end below zero inside the 24 months. It is not a promise beyond them.</p>}
        <p className={css.muted}>This example checks the arithmetic of six inputs. It does not predict future performance.</p>
        {record.reproduced
          ? <p className={`${css.message} ${css.ok}`} data-testid="personal-reproduced">Calculated again when this page opened: the service used the stored inputs and got the stored result.</p>
          : <p className={`${css.message} ${css.bad}`} data-testid="personal-reproduced">Warning: when the service calculated the stored inputs again, it did not get the stored result. Do not rely on this record.</p>}
        <div className={css.row}><Link className={css.link} href={reportHref(record.displayId, record.version)}>Make a private report from v{record.version}</Link></div>
        {!record.summary.reconciles && <p className={`${css.message} ${css.warn}`}>Warning: closing cash does not equal opening cash plus the monthly net cash flow in this record.</p>}
      </section>

      <section className={css.panel} aria-labelledby="personal-inputs">
        <h3 id="personal-inputs" className={css.h3}>Stored inputs</h3>
        <div className={css.scroll} role="region" tabIndex={0} aria-label={`The six stored inputs of ${record.displayId} version ${record.version}`}>
          <table className={css.table}>
            <thead><tr><th scope="col">Input</th><th scope="col" className={css.num}>Value</th></tr></thead>
            <tbody>{inputRows(record.inputs).map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td className={css.num}>{row.text}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <CashChart record={record} />

      {earlier && difference && (
        <section className={css.panel} aria-labelledby="personal-difference" data-testid="personal-difference">
          <h3 id="personal-difference" className={css.h3}>What changed from v{earlier.version} to v{record.version}</h3>
          <div className={css.scroll} role="region" tabIndex={0} aria-label={`Version ${earlier.version} beside version ${record.version}`}>
            <table className={css.table}>
              <thead><tr><th scope="col">Item</th><th scope="col" className={css.num}>v{earlier.version}</th><th scope="col" className={css.num}>v{record.version}</th></tr></thead>
              <tbody>
                {difference.inputs.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td className={css.num}>{row.earlier}</td><td className={css.num}>{row.later}</td></tr>)}
                <tr><th scope="row">Runway</th><td className={css.num}>{runwayText(earlier.summary.runwayMonths)}</td><td className={css.num}>{runwayText(record.summary.runwayMonths)}</td></tr>
                <tr><th scope="row">First month below zero</th><td className={css.num}>{firstNegativeText(earlier.summary.firstNegativeLabel)}</td><td className={css.num}>{firstNegativeText(record.summary.firstNegativeLabel)}</td></tr>
                <tr><th scope="row">Cash, end of Dec 2028</th><td className={css.num}>{usdAmount(earlier.summary.closingCash)}</td><td className={css.num}>{usdAmount(record.summary.closingCash)}</td></tr>
              </tbody>
            </table>
          </div>
          <p>Cash at the end of Dec 2028 is {usdAmount(Math.abs(difference.closingChange))} {difference.closingChange < 0 ? "lower" : "higher"} in v{record.version} than in v{earlier.version}.</p>
          <div className={css.row}><Link className={css.link} href={runHref(earlier.displayId, earlier.version)}>Open v{earlier.version}</Link></div>
        </section>
      )}

      <section className={css.panel} aria-labelledby="personal-labels" data-testid="personal-labels">
        <h3 id="personal-labels" className={css.h3}>What this record is</h3>
        <dl className={css.facts}>
          {RUN_LABELS.map((row) => (
            <div key={row.label} style={{ display: "contents" }}>
              <dt>{row.label}</dt><dd><b>{row.value}</b><br /><span className={css.muted}>{row.detail}</span></dd>
            </div>
          ))}
        </dl>
        <details className={css.details}>
          <summary>Details</summary>
          <dl className={css.facts}>
            <dt>Record</dt><dd className={css.mono}>{record.recordId}</dd>
            <dt>Input digest</dt><dd className={css.mono}>{record.inputDigest}</dd>
            <dt>Result digest</dt><dd className={css.mono}>{record.resultDigest}</dd>
          </dl>
        </details>
      </section>

      {record.version === latest.version
        ? <ChangeForm key={record.recordId} asks={asks} latest={record} busy={busy} setBusy={setBusy} onRefusal={onRefusal} onSaved={(made) => {
            setJustSaved(made);
            onChanged();
            // The address names the new version; the earlier one keeps its own address. An answer that comes after the person
            // left this view moves nobody.
            if (shown.current) router.push(runHref(made.displayId, made.version));
          }} />
        : (
          <section className={css.panel} aria-labelledby="personal-older">
            <h3 id="personal-older" className={css.h3}>Change an input</h3>
            <p>A new version is always made from the latest one, so this version cannot be changed or built on.</p>
            <div className={css.row}><Link className={css.link} href={runHref(latest.displayId, latest.version)}>Open the latest version, v{latest.version}</Link></div>
          </section>
        )}
      <EraseRun asks={asks} versions={versions} busy={busy} setBusy={setBusy} onErased={(record) => { setErased(record); onChanged(); }} onRefusal={onRefusal} />
    </>
  );
}
