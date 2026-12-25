"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { LESSON, LESSON_SCOPE, OUTCOME_TEXT, PARTS, UNSEEN, WORKED, balances, mark, missingParts, money, outcomeOf, remembered, type Answer, type CashCase, type Part } from "@/lib/m8/learning-case";
import { originParams, returnHref, type LearningOrigin } from "@/lib/m8/learning-context";
import { useWorkspace } from "./workspace-provider";

const EMPTY: Answer = { inputs: [], amount: "", unit: "", decision: "", limit: "" };
const row = { display: "flex", gap: 10, alignItems: "center", minHeight: 44 } as const;
const group = { border: 0, padding: 0, margin: 0, minWidth: 0 } as const;

function Facts({ item }: { item: CashCase }) {
  return <ul className="sm" style={{ paddingLeft: 20 }}>
    <li>{item.openingDate}: opening cash {money(item.openingMinor)}</li>
    {item.events.map((event) => <li key={event.id}>{event.date}: {event.label.toLowerCase()} {event.kind === "payment" ? "out" : "in"} {money(event.amountMinor)}</li>)}
    {item.distractors.map((fact) => <li key={fact.id}>{fact.label}</li>)}
  </ul>;
}

function Choice({ name, value, chosen, onChoose, children }: { name: string; value: string; chosen: string; onChoose: (value: string) => void; children: React.ReactNode }) {
  return <label className="sm" style={row}><input type="radio" style={{ flexShrink: 0 }} name={name} value={value} checked={chosen === value} onChange={() => onChoose(value)} />{children}</label>;
}

/** The way back is a link to the reader's own run. The lesson never writes to a project, a run or a working input. */
export function LearningCase({ origin, demo }: { origin?: LearningOrigin; demo: "changed" | "unavailable" | null }) {
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const [prediction, setPrediction] = useState(""), [shown, setShown] = useState(false), [hint, setHint] = useState(false);
  const [answer, setAnswer] = useState<Answer>(EMPTY), [tries, setTries] = useState<ReturnType<typeof mark>[]>([]), [missing, setMissing] = useState<Part[]>([]);
  const result = useRef<HTMLHeadingElement>(null), evidence = useRef<HTMLHeadingElement>(null);
  const before = demo === "changed" ? { changedFrom: "0" } : demo ? null : remembered(moduleDrafts);
  const worked = balances(WORKED), last = tries.at(-1), outcome = outcomeOf(tries, hint);
  const done = outcome === "independent" || outcome === "assisted";
  const keep = (next: string) => keepModuleDraft({ kind: "learning", scope: LESSON_SCOPE, payload: { version: LESSON.version, outcome: next, state: "Session-only practice; not a certificate or assessment" } });
  const set = (change: Partial<Answer>) => setAnswer((now) => ({ ...now, ...change }));

  function reveal() {
    setShown(true);
    if (!before || !("outcome" in before)) keep("viewed");
    requestAnimationFrame(() => evidence.current?.focus());
  }
  function check() {
    const gaps = missingParts(answer);
    setMissing(gaps);
    if (gaps.length) return;
    const all = [...tries, mark(UNSEEN, answer)];
    setTries(all);
    keep(outcomeOf(all, hint));
    requestAnimationFrame(() => result.current?.focus());
  }

  return <div className="col" style={{ gap: 20, maxWidth: 820, minWidth: 0 }}>
    {origin && <p className="call sm"><Link href={returnHref(origin)}>Back to your run {origin.run}</Link> Nothing here changes it.</p>}
    {demo === "unavailable" && <section className="call wa sm" role="note" data-testid="lesson-state"><strong>Your practice history is unavailable.</strong> You can still do the lesson. Its result stays in this tab only. <span className="chip ol">Demo state</span></section>}
    {before && "changedFrom" in before && <section className="call wa sm" role="note" data-testid="lesson-state"><strong>This lesson changed since you did it.</strong> You did version {before.changedFrom}; this is version {LESSON.version}. Your earlier result does not count for this version. {demo && <span className="chip ol">Demo state</span>}</section>}
    {before && "outcome" in before && tries.length === 0 && <p className="call sm" data-testid="lesson-state">Earlier in this session: {OUTCOME_TEXT[before.outcome!]}</p>}

    <section className="card col" aria-labelledby="predict"><h2 className="b" id="predict">1. Predict</h2>
      <Facts item={WORKED} />
      <fieldset style={group}><legend className="sm b">The last balance is {money(worked.closingMinor)}. Did the company have enough cash throughout?</legend>
        <Choice name="prediction" value="yes" chosen={prediction} onChoose={setPrediction}>Yes, it ends with cash</Choice>
        <Choice name="prediction" value="no" chosen={prediction} onChoose={setPrediction}>No, it ran short on the way</Choice>
      </fieldset>
      {!shown && <button type="button" className="btn p wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} disabled={!prediction} onClick={reveal}>Show the balances</button>}
    </section>

    {shown && <section className="card col" aria-labelledby="evidence"><h2 className="b" id="evidence" tabIndex={-1} ref={evidence}>2. {prediction === "no" ? "Yes, it ran short" : "It ran short in February"}</h2>
      <div className="tw" role="region" tabIndex={0} aria-label="Balance after each date"><table className="tbl fit"><thead><tr><th scope="col">Date</th><th scope="col">What happened</th><th scope="col">Balance</th></tr></thead>
        <tbody>{worked.rows.map((line) => <tr key={line.date}><th scope="row">{line.date}</th><td>{line.label}</td><td>{money(line.balanceMinor)}</td></tr>)}</tbody></table></div>
      <p className="sm">Cash falls to {money(worked.lowest.balanceMinor)} on {worked.lowest.date}. The March receipt comes too late to pay the supplier. The company needs {money(worked.neededMinor)} by {worked.lowest.date} to keep its balance from going below zero.</p>
    </section>}

    {shown && <section className="card col" aria-labelledby="unseen"><h2 className="b" id="unseen">3. Your turn, with new amounts</h2>
      <Facts item={UNSEEN} />
      <form className="col" style={{ gap: 16 }} noValidate onSubmit={(event) => { event.preventDefault(); check(); }}>
        <fieldset style={group}><legend className="sm b">Which amounts belong in the balance?</legend>
          {[{ id: "opening", label: `Opening cash ${money(UNSEEN.openingMinor)}` }, ...UNSEEN.events.map((event) => ({ id: event.id, label: `${event.label} ${money(event.amountMinor)}` })), ...UNSEEN.distractors].map((fact) =>
            <label key={fact.id} className="sm" style={row}><input type="checkbox" style={{ flexShrink: 0 }} checked={answer.inputs.includes(fact.id)} onChange={(event) => set({ inputs: event.target.checked ? [...answer.inputs, fact.id] : answer.inputs.filter((id) => id !== fact.id) })} />{fact.label}</label>)}
        </fieldset>
        <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label className="col sm"><span className="b">Smallest amount needed to stay at or above zero</span><input className="btn" style={{ textAlign: "left", minWidth: 0 }} inputMode="decimal" autoComplete="off" value={answer.amount} aria-invalid={missing.includes("amount") || undefined} onChange={(event) => set({ amount: event.target.value })} /></label>
          <label className="col sm"><span className="b">Unit</span><select className="btn" value={answer.unit} onChange={(event) => set({ unit: event.target.value })}><option value="">Choose</option><option value="dollars">US dollars</option><option value="cents">US cents</option><option value="thousands">Thousands of US dollars</option></select></label>
        </div>
        <fieldset style={group}><legend className="sm b">What should the company do?</legend>
          <Choice name="decision" value="none" chosen={answer.decision} onChoose={(decision) => set({ decision })}>Nothing. The June receipt covers it</Choice>
          <Choice name="decision" value="act" chosen={answer.decision} onChoose={(decision) => set({ decision })}>Arrange cash, or move a payment, before the balance goes below zero</Choice>
        </fieldset>
        <fieldset style={group}><legend className="sm b">What limits this answer?</legend>
          {LESSON.limits.map((limit) => <Choice key={limit.id} name="limit" value={limit.id} chosen={answer.limit} onChoose={(id) => set({ limit: id })}>{limit.text}</Choice>)}
        </fieldset>
        {hint ? <p className="call sm">Hint: write the balance after each date, not only at the end. Use only cash held and amounts with a date.</p>
          : !done && <button type="button" className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} onClick={() => setHint(true)}>Show a hint (counts as help)</button>}
        {missing.length > 0 && <p className="call er sm" role="alert">Still to answer: {missing.map((part) => PARTS[part].toLowerCase()).join(", ")}. {missing.includes("amount") && "Type an amount with at most two decimals, and choose a unit."}</p>}
        {!done && <button type="submit" className="btn p wrap" style={{ alignSelf: "flex-start", minHeight: 44 }}>{tries.length ? "Check again" : "Check my answer"}</button>}
      </form>
      {last && <section className="col" aria-labelledby="marks" data-testid="lesson-result" data-outcome={outcome}><h3 className="b" id="marks" tabIndex={-1} ref={result}>{last.right} of 4 parts right</h3>
        <ul className="sm" style={{ paddingLeft: 20 }}>{(Object.keys(PARTS) as Part[]).map((part) => <li key={part}>{PARTS[part]}: {last.parts[part] ? "right" : "not right yet"}</li>)}</ul>
        {last.critical.map((text) => <p key={text} className="call er sm"><strong>Serious mistake.</strong> {text}</p>)}
        <p className="sm">{OUTCOME_TEXT[outcome]}</p>
        {done && <p className="sm">Cash falls to {money(UNSEEN.expected.lowestMinor)} on {UNSEEN.expected.lowestDate}. One cent short is still short.</p>}
      </section>}
    </section>}

    <p className="xs mu">Result kept in this tab only, and cleared by a reload. It is not a grade or a certificate. A follow-up case after seven days is not available: it needs a saved account history, which does not exist yet.</p>
    <p className="sm"><Link href={origin ? `/learn?guide=runway&${originParams(origin)}` : "/learn"}>All learning</Link></p>
  </div>;
}
