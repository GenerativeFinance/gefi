"use client";

// #1294: the venture round pack at /venture-round-pack?project=…. Three stored runs (GF-M32, GF-M38 and, if wanted, GF-M31)
// and a range of further GF-M32 runs. The address names each run, so a reload or a shared link shows those runs and never a
// newer one. Every figure is read back from the stored output after its digest was checked.
import { noticeRefusal } from "@/lib/pilot-notice";
import { guideHref } from "@/lib/site/model-guide-index";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cashForm, emptyCash, emptyPlan, emptyRound, planForm, planInput, roundForm, roundInput, runwayInput, unscaled,
  type CashForm, type FieldError, type Parsed, type PlanForm, type RoundForm } from "@/lib/m8/round-pack-inputs";
import { modelOfLink, sameModel, type PackModel } from "@/lib/m8/round-pack-identity";
import { calculate, cashAnswer, nextRoundOf, openProject, openStoredRun, printMoney, printMoneyFraction, printMonths, printShare, refusalOf, sameInput,
  type StoredRun, type Workbench } from "@/lib/m8/round-pack-results";
import { currentAccess, savedRuns, type SavedRun } from "@/lib/m8/run-record";
import { runwayOutcomeNote } from "@/lib/m8/runway-outcome-text";
import { DATASET_STATEMENT, planVersionId, runwayVersionId, vcVersionId, type PackVersion } from "@/lib/m8/venture-round-pack";
import { recordHref } from "@/lib/m8/run-record";
import { ClosedState, Message, type Closed } from "../run-record/run-record-view";
import { useFocusAfterAction } from "../focus-on-mount";
import { Choice, ErrorSummary, Field, Figure, focusField, tall } from "./fields";
import { RangeTable } from "./range-table";
import { setupHref } from "./pack-setup";
import { SendForReview } from "./send-for-review";

export type PackLink = { project: string | null; model: string | null; valuation: string | null; runway: string | null; plan: string | null; range: string[] };
type Part<V extends PackVersion> = { run: StoredRun<V> | null; /** Opened from the address: its inputs are shown as stored. */ opened: boolean };
type Ready = { tenantId: string | null; models: Workbench["model"][]; valuation: Part<typeof vcVersionId>; runway: Part<typeof runwayVersionId>; plan: Part<typeof planVersionId> };

const href = (link: PackLink) => `/venture-round-pack?${new URLSearchParams(Object.entries({ ...link, range: link.range.join(",") }).filter((entry): entry is [string, string] => !!entry[1]))}`;

type Mixed = { kind: "mixed"; project: string; runs: { name: string; run: StoredRun }[] };

export function RoundPackView({ link }: { link: PackLink }) {
  const [page, setPage] = useState<{ kind: "loading" } | Closed | Mixed | ({ kind: "ready" } & Ready)>({ kind: "loading" });
  const [count, setCount] = useState(0);
  const address = JSON.stringify(link);
  useEffect(() => {
    const request = new AbortController();
    (async () => {
      const opened = await openPack(JSON.parse(address) as PackLink, request.signal);
      if (!request.signal.aborted) setPage(opened);
    })();
    return () => request.abort();
  }, [address, count]);
  if (page.kind === "loading") return <p role="status" data-state="G11-S20.loading">Opening the project…</p>;
  if (page.kind === "mixed") return <MixedLink {...page} />;
  if (page.kind !== "ready") return <ClosedState state={page} retry={() => { setPage({ kind: "loading" }); setCount((value) => value + 1); }} />;
  return <Pack link={link} {...page} />;
}

async function openPack(link: PackLink, signal: AbortSignal): Promise<Closed | Mixed | ({ kind: "ready" } & Ready)> {
  if (!link.project) return { kind: "invalid_link" };
  const project = await openProject(link.project, signal);
  if (!project.ok) return project.state;
  const read = async <V extends PackVersion>(id: string | null, version: V) => (id ? openStoredRun(link.project!, id, version, signal) : null);
  const [valuation, runway, plan] = await Promise.all([read(link.valuation, vcVersionId), read(link.runway, runwayVersionId), read(link.plan, planVersionId)]);
  // A named run that cannot be read closes the page: showing the rest would hide that a part is missing.
  for (const part of [valuation, runway, plan]) if (part && !part.ok) return part.state;
  // Results of two models, or of two versions of one, are not one pack. Nothing current is put in their place (#2326).
  const runs = [["Valuation", valuation], ["Runway", runway], ["Customer plan", plan]] as const;
  if (modelOfLink(link.model, runs.map(([, read]) => (read?.ok ? read.run : null))) === "mixed")
    return { kind: "mixed", project: link.project, runs: runs.flatMap(([name, read]) => (read?.ok ? [{ name, run: read.run }] : [])) };
  const part = <V extends PackVersion>(value: Awaited<ReturnType<typeof read<V>>>): Part<V> => ({ run: value?.ok ? value.run : null, opened: !!value });
  return { kind: "ready", tenantId: project.tenantId, models: project.models, valuation: part(valuation), runway: part(runway), plan: part(plan) };
}

/** A link whose parts contradict each other shows no figure. Each stored run can still be opened by itself. */
function MixedLink({ project, runs }: Mixed) {
  return <Message id="pack-mixed" title="This link mixes results that do not belong together. No figures are shown.">
    <p>They are stored on another model than the link names, or on different models or versions. Open them one at a time.</p>
    <ul style={{ margin: 0, paddingLeft: 18 }}>{runs.map(({ name, run }) => <li key={run.runId} style={{ padding: "4px 0" }}><Link href={recordHref(project, run.runId)}>{name}</Link>, stored on version {run.model.modelVersion} of model <span className="mono any">{run.model.modelId}</span></li>)}</ul>
    <Link className="btn" style={tall} href={`/venture-round-pack?project=${encodeURIComponent(project)}`}>Start a new pack in this project</Link></Message>;
}

type Phase = { kind: "idle" } | { kind: "loading"; request: AbortController } | { kind: "refused"; state: Closed };

function Pack({ link, tenantId, models, valuation: v0, runway: r0, plan: p0 }: { link: PackLink } & Ready) {
  const project = link.project!;
  // "Try again" goes away when the pack opens, so the focus is put on its first section.
  const opened = useRef<HTMLElement>(null);
  useFocusAfterAction(opened);
  const pinned = v0.run?.model ?? r0.run?.model ?? p0.run?.model;
  const [modelId, setModelId] = useState(link.model ?? pinned?.modelId ?? (models.length === 1 ? models[0]!.id : ""));
  // The version the pack is on: that of its stored runs, and that of the newest answer after one. Null until there is a run.
  const [revision, setRevision] = useState(pinned?.modelVersion ?? null);
  const [next, setNext] = useState<string | null>(null);
  const model = models.find((row) => row.id === modelId);
  const bench: Workbench | null = tenantId && model ? { projectId: project, tenantId, model } : null;
  const identity: PackModel | null = modelId && (revision ?? model?.version) ? { modelId, modelVersion: (revision ?? model?.version)! } : null;
  const apart = (part: { run: StoredRun | null }) => !!part.run && !sameModel(part.run.model, identity);
  const answered = (run: StoredRun) => setRevision(run.model.modelVersion);
  const [round, setRound] = useState<RoundForm>(() => (v0.run ? roundForm(v0.run.input) : emptyRound()));
  const [cash, setCash] = useState<CashForm>(() => (r0.run ? cashForm(r0.run.input) : emptyCash()));
  const [plan, setPlan] = useState<PlanForm>(() => (p0.run ? planForm(p0.run.input) : emptyPlan()));
  const valuation = usePart(bench, vcVersionId, v0, "valuation", answered);
  const nextRound = nextRoundOf(apart(valuation) ? null : valuation.run?.input) ?? (round.rounds[0]?.date || null);
  const runway = usePart(bench, runwayVersionId, r0, "runway", answered);
  const startup = usePart(bench, planVersionId, p0, "plan", answered);
  const parts = [valuation, runway, startup];
  /** Typed inputs stay. Results and waiting requests of the model that is left do not follow to the next one. */
  function switchTo(id: string) { for (const part of parts) part.clear(); setRevision(null); setModelId(id); setNext(null); }
  function choose(id: string) { if (id === modelId) setNext(null); else if (parts.some((part) => part.run || part.phase.kind === "loading")) setNext(id); else switchTo(id); }
  // The range belongs to one set of valuation inputs on one model; new inputs or another model start a new range.
  const rangeKey = (run: StoredRun | null) => (run ? JSON.stringify([run.model, run.input]) : null), base = apart(valuation) ? null : rangeKey(valuation.run);
  const [range, setRange] = useState({ base: rangeKey(v0.run), ids: link.range });
  const saved = range.base === base ? range.ids : [], savedIds = saved.join(",");
  const [valuationId, runwayId, planId] = parts.map((part) => (part.run && !apart(part) ? part.run.runId : null));

  // The address always names the runs on screen, so a reload shows the same ones.
  useEffect(() => {
    window.history.replaceState(null, "", href({ project, model: modelId || null, valuation: valuationId!, runway: runwayId!, plan: planId!, range: savedIds ? savedIds.split(",") : [] }));
  }, [project, modelId, valuationId, runwayId, planId, savedIds]);

  const parsedRound = roundInput(round), parsedCash = runwayInput(cash, nextRound), parsedPlan = planInput(cash, plan);
  const stale = (part: { run: StoredRun | null; opened: boolean }, parsed: Parsed) => !!part.run && !part.opened && !apart(part) && !(parsed.ok && sameInput(parsed.input, part.run.input));
  const good = (part: { run: StoredRun | null; opened: boolean }, parsed: Parsed) => !!part.run?.output && !apart(part) && !stale(part, parsed);
  const roundOk = good(valuation, parsedRound), cashOk = good(runway, parsedCash);
  const results = [["Valuation", valuation, roundOk], ["Runway", runway, cashOk], ["Customer plan", startup, good(startup, parsedPlan)]] as const;
  const cannot = bench ? null : models.length ? "Choose the model these runs are stored on." : "You can read this pack. Calculating needs a model in this project that you may use.";

  return (
    <div className="col" style={{ gap: 28 }} data-testid="round-pack">
      <section ref={opened} tabIndex={-1} className="card col" aria-label="Project">
        <dl className="kvs"><dt>Project</dt><dd className="any">{project}</dd><dt>Amounts</dt><dd>US dollars, exact to the cent</dd><dt>Data</dt><dd className="b">{DATASET_STATEMENT}</dd></dl>
        {models.length > 1 && <Choice id="model" label="Stored on model" value={modelId} onChange={choose} options={[["", "Choose a model"], ...models.map((row): [string, string] => [row.id, `${row.name} · version ${row.version}`])]} />}
        {next !== null && <SwitchModel from={model?.name ?? "this model"} to={models.find((row) => row.id === next)?.name ?? null} confirm={() => { switchTo(next); focusField("model"); }} keep={() => { setNext(null); focusField("model"); }} />}
        {model && identity && <p data-testid="pack-model">{identity.modelVersion === model.version ? `Runs are stored on ${model.name}, version ${model.version}.`
          : `These results are stored on version ${identity.modelVersion} of ${model.name}. A new calculation uses version ${model.version} and starts a new pack.`}</p>}
        {cannot && <p data-testid="read-only">{cannot}</p>}
        {models.length === 0 && <p><Link href={setupHref(project)}>Set up this project</Link>, if you are an owner or administrator.</p>}
        {model && <SavedRounds key={model.id} link={link} modelId={model.id} current={valuation.run?.runId ?? null} />}
      </section>

      <div className="g2" style={{ alignItems: "start" }}>
        <PartForm title="Value the round" id="valuation" part={valuation} stale={stale(valuation, parsedRound)} canRun={!!bench} parsed={parsedRound} button="Calculate the valuation"
          copy={() => valuation.clear()}>
          {(errors) => <RoundFields form={round} set={setRound} errors={errors} />}
        </PartForm>
        <Results id="valuation" title="Implied value" part={valuation} apart={apart(valuation)} stale={stale(valuation, parsedRound)} projectId={project} empty="Enter the round to see a value. No example figures are filled in for you." first="investment">
          {(run) => <Valuation run={run} />}
        </Results>
      </div>
      {valuation.run?.output && base && !stale(valuation, parsedRound) && <>
        <Timeline run={valuation.run} />
        <RangeTable key={base} projectId={project} bench={bench} base={valuation.run} saved={saved} onRuns={(ids) => setRange({ base, ids })} />
      </>}

      <div className="g2" style={{ alignItems: "start" }}>
        <PartForm title="Cash to the next round" id="runway" part={runway} stale={stale(runway, parsedCash)} canRun={!!bench} parsed={parsedCash} button="Calculate the runway" copy={() => runway.clear()}>
          {(errors) => <CashFields form={cash} set={setCash} errors={errors} nextRound={nextRound} />}
        </PartForm>
        <Results id="runway" title="Will cash last?" part={runway} apart={apart(runway)} stale={stale(runway, parsedCash)} projectId={project} empty="Enter the cash balance and monthly amounts to compare cash with the next round." first="openingCash">
          {(run) => <Runway run={run} apart={apart(runway)} valuation={roundOk && !apart(runway) ? valuation.run : null} nextRound={nextRound} />}
        </Results>
      </div>

      <div className="g2" style={{ alignItems: "start" }}>
        <PartForm title="Customer plan (optional)" id="plan" part={startup} stale={stale(startup, parsedPlan)} canRun={!!bench} parsed={parsedPlan} button="Calculate the customer plan" copy={() => startup.clear()}>
          {(errors) => <PlanFields form={plan} set={setPlan} errors={errors} />}
        </PartForm>
        <Results id="plan" title="Cash from the customer plan" part={startup} apart={apart(startup)} stale={stale(startup, parsedPlan)} projectId={project} empty="Optional. Builds receipts from customers, on the cash balance, hires and dates entered for the runway." first="customers">
          {(run) => <Plan run={run} runway={cashOk && !apart(startup) ? runway.run : null} />}
        </Results>
      </div>

      <section className="card col" aria-labelledby="check-h">
        <h2 id="check-h" className="h3s">How the valuation model was checked</h2>
        <p><Link href="/models/vc-method-valuation">GeFi reference check</Link>: study <span className="mono">vc-valuation-2026-12-04</span>, passed. 24 reference checks, 15 executions, on synthetic inputs.</p>
        <p className="mu">This checks the arithmetic on example cases. It does not check your inputs or forecast a return.</p>
      </section>

      <SendForReview workspace={tenantId} projectId={project} missing={roundOk ? (cashOk ? null : runway.opened ? "runway-results" : "openingCash") : valuation.opened ? "valuation-results" : "investment"} goTo={focusField}
        results={results.flatMap(([name, part, ok]) => (ok && part.run ? [{ name, runId: part.run.runId }] : []))} />
      <p className="sm mu">These are results of the inputs shown, not a fair value, a forecast or advice to invest.</p>
    </div>
  );
}

/** Asks before the results of one model leave the page. They stay stored, and the typed inputs stay here. */
function SwitchModel({ from, to, confirm, keep }: { from: string; to: string | null; confirm: () => void; keep: () => void }) {
  return <Message id="pack-switch" title={to ? `Switch this pack to ${to}?` : "Close these results?"}>
    <p>Your typed inputs stay. The results stored on {from} leave this page, and a calculation still running is no longer awaited. Open them again under &quot;Open an earlier valuation&quot; on {from}.</p>
    <div className="row"><button type="button" className="btn p" style={tall} onClick={confirm}>{to ? "Switch model" : "Close results"}</button><button type="button" className="btn" style={tall} onClick={keep}>Keep this pack</button></div></Message>;
}

type PartState<V extends PackVersion> = Part<V> & { phase: Phase; answered: number; run: StoredRun<V> | null; send: (input: Record<string, unknown>) => void; clear: () => void };

function usePart<V extends PackVersion>(bench: Workbench | null, versionId: V, initial: Part<V>, id: string, onAnswer: (run: StoredRun) => void): PartState<V> {
  const [part, setPart] = useState(initial);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [answered, setAnswered] = useState(0);
  const keys = useRef(new Map<string, string>()), waiting = useRef<AbortController | null>(null);
  async function send(input: Record<string, unknown>) {
    if (!bench) return;
    const request = new AbortController();
    waiting.current = request;
    setPhase({ kind: "loading", request });
    const answer = await calculate(bench, versionId, input, keys.current, request.signal);
    // Cleared or sent again meanwhile: this answer is about a selection that is no longer on the page.
    if (waiting.current !== request) return;
    if (answer.ok) { onAnswer(answer.run); setPart({ run: answer.run, opened: false }); setPhase({ kind: "idle" }); }
    else setPhase({ kind: "refused", state: answer.state });
    setAnswered((value) => value + 1);
  }
  // After an answer: the field a refusal is about, otherwise the results heading.
  const run = part.run;
  useEffect(() => {
    if (!answered) return;
    const field = phase.kind === "idle" && run ? refusalOf(run)?.field : null;
    focusField(field && document.getElementById(field) ? field : `${id}-results`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each answer
  }, [answered]);
  return { ...part, phase, answered, send, clear: () => { waiting.current?.abort(); waiting.current = null; setPart({ run: null, opened: false }); setPhase({ kind: "idle" }); } };
}

/** The guide opens beside the page, so typed inputs and results stay as they are (#1533). */
const GUIDE_OF: Record<string, string> = { valuation: vcVersionId, runway: runwayVersionId, plan: planVersionId };

function PartForm<V extends PackVersion>({ title, id, part, stale, canRun, parsed, button, copy, children }: { title: string; id: string; part: PartState<V>; stale: boolean; canRun: boolean; parsed: Parsed;
  button: string; copy: () => void; children: (errors: FieldError[]) => React.ReactNode }) {
  const [tried, setTried] = useState(false);
  const errors = tried && !parsed.ok ? parsed.errors : [];
  const loading = part.phase.kind === "loading";
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    if (parsed.ok) { setTried(false); part.send(parsed.input); return; }
    setTried(true);
    requestAnimationFrame(() => focusField(`${id}-errors`));
  }
  return (
    <form className="card col" style={{ gap: 14 }} onSubmit={submit} noValidate aria-labelledby={`${id}-h`} data-testid={`${id}-form`}>
      <h2 id={`${id}-h`} className="h3s">{title}</h2>
      <p className="sm"><Link href={guideHref(GUIDE_OF[id]!, "inputs")} target="_blank">What to enter (opens in a new tab)</Link></p>
      {part.opened && part.run && <div className="st" data-state="G11-S20.reopened"><p>You are viewing a stored run. Its inputs cannot be edited.</p>
        {canRun && <button type="button" className="btn" style={tall} onClick={copy}>Copy these inputs to a new round</button>}</div>}
      <ErrorSummary id={`${id}-errors`} errors={errors} />
      <fieldset disabled={part.opened || !canRun || loading} className="col" style={{ border: 0, padding: 0, margin: 0, gap: 14, minWidth: 0 }}>{children(errors)}</fieldset>
      {canRun && !part.opened && <div className="row"><button type="submit" className="btn p" style={tall} aria-disabled={loading || undefined}>{stale ? `${button} again` : button}</button></div>}
    </form>
  );
}

function Results<V extends PackVersion>({ id, title, part, apart, stale, projectId, empty, first, children }: { id: string; title: string; part: PartState<V>; /** Stored on another version than the rest of the pack. */ apart: boolean; stale: boolean; projectId: string; empty: string; first: string;
  children: (run: StoredRun<V>) => React.ReactNode }) {
  const { run, phase } = part, refusal = run && refusalOf(run);
  const announce = phase.kind === "loading" ? "Calculating…" : phase.kind === "refused" ? "No answer was confirmed." : !run || !part.answered ? ""
    : refusal ? `Not calculated: ${refusal.rule}.` : run.versionId === vcVersionId ? `Calculated. Implied pre-money ${printMoney((run.output as { impliedPreMoneyMinor: string }).impliedPreMoneyMinor)}.` : "Calculated.";
  return (
    <section className="card col" aria-labelledby={`${id}-results`} data-testid={`${id}-results`} style={{ gap: 12, position: "sticky", top: 16 }}>
      <h2 id={`${id}-results`} tabIndex={-1} className="h3s">{title}</h2>
      <p role="status" className="sm">{announce}</p>
      {phase.kind === "loading" && <div data-state="G11-S22.loading"><button type="button" className="btn" style={tall} onClick={() => phase.request.abort()}>Stop waiting</button></div>}
      {phase.kind === "refused" && <NoAnswer state={phase.state} retry={part} />}
      {!run && phase.kind === "idle" && <div data-state={`${id}.empty`}><p>{empty}</p><button type="button" className="btn" style={tall} onClick={() => focusField(first)}>Go to the first field</button></div>}
      {run && <>
        {apart && <p className="st b" data-state="pack-apart">These results are stored on version {run.model.modelVersion} of the model, not on the version of this pack. They are not compared, sent for review or kept in the address. To replace them, copy the inputs and calculate again.</p>}
        {stale && <p className="st b" data-state="G11-S20.changed">These results are from before your last change. Calculate again to replace them.</p>}
        <div className="row"><span className="chip ol">Calculation: {refusal ? "refused or undefined" : "calculated"}</span><span className="chip ol">Experiment: Not run</span></div>
        {refusal && <div className="st" data-state={refusal.state}><p className="b">{refusal.rule}</p><p>{refusal.message}</p><p className="sm mu">Run status: {run.status}. Code: <code>{refusal.code}</code></p>
          {refusal.field && !part.opened && <button type="button" className="btn" style={tall} onClick={() => focusField(refusal.field!)}>Go to the field to change</button>}</div>}
        {run.output && children(run)}
        <p className="xs mu any">Stored run <Link href={recordHref(projectId, run.runId)} data-run={run.runId}>{run.runId}</Link> · {run.versionId} · {run.createdAt} · inputs entered by the caller · <Link href={guideHref(run.versionId, "outputs")} target="_blank">What these figures mean (opens in a new tab)</Link></p>
      </>}
    </section>
  );
}

function NoAnswer<V extends PackVersion>({ state, retry }: { state: Closed; retry: PartState<V> }) {
  if (state.kind === "unavailable" && state.status !== 401) {
    const refused = state.status >= 400 && state.status < 499;
    return <div className="st" data-state={refused ? "G11-S22.requestrefused" : "G11-S22.unavailable"} data-answered={retry.answered}>
      <p>{noticeRefusal(state.code) ?? (refused ? "The service refused the request, so there is no result. Your inputs are kept."
        : "The model service did not answer; nothing is shown in its place. Your inputs are kept. Calculate again to repeat the same request; it cannot make a second run.")}</p><p>Code: <code>{state.code}</code></p></div>;
  }
  return state.kind === "unavailable" ? <ClosedState state={state} retry={() => {}} /> : <Message id="G11-S20.noaccess" title="You do not have access to this project now. No new figures are shown."><p>Ask a project owner.</p></Message>;
}

function RoundFields({ form, set, errors }: { form: RoundForm; set: (form: RoundForm) => void; errors: FieldError[] }) {
  const field = (id: "investment" | "exitMetric" | "exitMultiple" | "exitNetDebt" | "valuationDate" | "exitDate" | "target") => ({ id, value: form[id], onChange: (value: string) => set({ ...form, [id]: value }), errors });
  const change = (index: number, part: object) => set({ ...form, rounds: form.rounds.map((round, at) => (at === index ? { ...round, ...part } : round)) });
  function remove(index: number) {
    const rounds = form.rounds.filter((_, at) => at !== index);
    set({ ...form, rounds });
    requestAnimationFrame(() => focusField(rounds.length ? `round-${Math.min(index, rounds.length - 1) + 1}-date` : "add-round"));
  }
  return <>
    <div className="g4">
      <Field {...field("investment")} label="Investment" unit="USD" hint="Amount offered in this round" />
      <Choice id="metricBasis" label="Exit metric is" value={form.metricBasis} onChange={(value) => set({ ...form, metricBasis: value as RoundForm["metricBasis"] })} options={[["revenue", "Revenue"], ["ebitda", "EBITDA"]]} />
      <Field {...field("exitMetric")} label="Exit metric" unit="USD" hint="Your assumption for the exit year" />
      <Field {...field("exitMultiple")} label="Exit multiple" unit="×" hint="Your assumption; no market data is read" />
      <Field {...field("exitNetDebt")} label="Net debt at exit" unit="USD" hint="Negative means net cash" />
      <Field {...field("valuationDate")} label="Valuation date" type="date" hint="Date of this round" />
      <Field {...field("exitDate")} label="Exit date" type="date" hint="Must follow every future round" />
      <Choice id="targetKind" label="Target return is" value={form.targetKind} onChange={(value) => set({ ...form, targetKind: value as RoundForm["targetKind"] })} options={[["moic", "A fixed multiple"], ["annual_rate", "A yearly rate"]]} />
      <Field {...field("target")} label={form.targetKind === "moic" ? "Target multiple" : "Target yearly return"} unit={form.targetKind === "moic" ? "×" : "%"} hint={form.targetKind === "moic" ? "Takes no day count" : "Counted in whole 365-day years"} />
    </div>
    <h3 className="b">Future rounds</h3>
    {form.rounds.map((round, index) => <div key={round.id} className="g4" role="group" aria-label={`Future round ${index + 1}`} style={{ alignItems: "end" }}>
      <Field id={`round-${index + 1}-date`} label={`Future round ${index + 1}, date`} type="date" hint={index ? "In date order" : "Also the next round in the cash panel"} value={round.date} onChange={(date) => change(index, { date })} errors={errors} />
      <Field id={`round-${index + 1}-dilution`} label={`Future round ${index + 1}, dilution`} unit="%" hint="Share sold in that round" value={round.dilution} onChange={(dilution) => change(index, { dilution })} errors={errors} />
      <button type="button" className="btn" style={{ ...tall, alignSelf: "center" }} onClick={() => remove(index)}>Remove round{round.date && `, ${round.date}`}</button>
    </div>)}
    <div><button type="button" id="add-round" className="btn" style={tall} onClick={() => set({ ...form, rounds: [...form.rounds, { id: crypto.randomUUID(), date: "", dilution: "" }] })}>Add a round</button></div>
  </>;
}

function CashFields({ form, set, errors, nextRound }: { form: CashForm; set: (form: CashForm) => void; errors: FieldError[]; nextRound: string | null }) {
  type Text = Exclude<keyof CashForm, "hires" | "stalePolicy">;
  const field = (id: Text) => ({ id, value: form[id], onChange: (value: string) => set({ ...form, [id]: value }), errors });
  const change = (index: number, part: object) => set({ ...form, hires: form.hires.map((hire, at) => (at === index ? { ...hire, ...part } : hire)) });
  function remove(index: number) {
    const hires = form.hires.filter((_, at) => at !== index);
    set({ ...form, hires });
    requestAnimationFrame(() => focusField(hires.length ? `hire-${Math.min(index, hires.length - 1) + 1}-date` : "add-hire"));
  }
  const nextHire = `hire-${Math.max(0, ...form.hires.map((hire) => Number(/^hire-(\d+)$/.exec(hire.id)?.[1] ?? 0))) + 1}`;
  return <>
    <div className="g4">
      <Field {...field("openingCash")} label="Opening cash" unit="USD" hint="Balance on the start date" />
      <Field {...field("startDate")} label="Start date" type="date" />
      <Field {...field("observedOn")} label="Balance observed on" type="date" hint="The date of the statement you read" />
      <Field {...field("maxAgeDays")} label="Oldest balance you allow" unit="days" />
      <Choice id="stalePolicy" label="If the balance is older" value={form.stalePolicy} onChange={(value) => set({ ...form, stalePolicy: value as CashForm["stalePolicy"] })} options={[["block", "Refuse"], ["allow_with_warning", "Warn and continue"]]} />
      <Field {...field("horizonMonths")} label="Months to project" />
      <Field {...field("receipts")} label="Monthly receipts, first month" unit="USD" hint="Collected after the delay you enter" />
      <Field {...field("growth")} label="Monthly receipts growth" unit="%" hint="Per month" />
      <Field {...field("delay")} label="Collection delay" unit="days" hint="Between earning and receiving cash" />
      <Field {...field("payments")} label="Monthly payments" unit="USD" hint="Paid at month end" />
      <Field {...field("floor")} label="Cash floor" unit="USD" hint="The balance you want to stay above" />
    </div>
    <h3 className="b">Hires</h3>
    {form.hires.map((hire, index) => <div key={hire.id} className="g4" role="group" aria-label={`Hire ${index + 1}`} style={{ alignItems: "end" }}>
      <Field id={`hire-${index + 1}-date`} label={`Hire ${index + 1}, start date`} type="date" hint="Prorated in the starting month" value={hire.date} onChange={(date) => change(index, { date })} errors={errors} />
      <Field id={`hire-${index + 1}-cost`} label={`Hire ${index + 1}, monthly cost`} unit="USD" hint="Paid at month end" value={hire.cost} onChange={(cost) => change(index, { cost })} errors={errors} />
      <button type="button" className="btn" style={{ ...tall, alignSelf: "center" }} onClick={() => remove(index)}>Remove hire {index + 1}</button>
    </div>)}
    <div><button type="button" id="add-hire" className="btn" style={tall} onClick={() => set({ ...form, hires: [...form.hires, { id: nextHire, date: "", cost: "" }] })}>Add a hire</button></div>
    <p>Next round: <span className="b">{nextRound ?? "none entered"}</span> <span className="xs mu">The first future round of the valuation. No new money is assumed in the projection.</span></p>
  </>;
}

function PlanFields({ form, set, errors }: { form: PlanForm; set: (form: PlanForm) => void; errors: FieldError[] }) {
  const field = (id: keyof PlanForm) => ({ id, value: form[id], onChange: (value: string) => set({ ...form, [id]: value }), errors });
  return <>
    <p className="mu">Uses the opening cash, floor, dates, collection delay and hires entered for the runway. The same amounts apply in every month.</p>
    <div className="g4">
      <Field {...field("customers")} label="Customers at the start" />
      <Field {...field("price")} label="Monthly price for each customer" unit="USD" />
      <Field {...field("churn")} label="Customers lost each month" unit="%" />
      <Field {...field("leads")} label="New leads each month" />
      <Field {...field("conversion")} label="Leads that become customers" unit="%" />
      <Field {...field("margin")} label="Gross margin" unit="%" />
      <Field {...field("expense")} label="Monthly operating expense" unit="USD" hint="Without the hires above" />
    </div>
  </>;
}

function Valuation({ run }: { run: StoredRun<typeof vcVersionId> }) {
  const output = run.output!, money = (value?: string | null) => (value == null ? "Undefined" : printMoney(value, output.minorDigits, output.currency));
  const share = (value: typeof output.requiredCurrentOwnership) => (value ? printShare(value) : "Undefined");
  return <dl className="kvs">
    <Figure name="Implied pre-money" value={money(output.impliedPreMoneyMinor)} hint="post-money less the investment" />
    <Figure name="Implied post-money" value={money(output.impliedPostMoneyMinor)} />
    <Figure name="Ownership needed now" value={share(output.requiredCurrentOwnership)} hint="investment ÷ post-money" />
    <Figure name="Ownership needed at exit" value={share(output.requiredExitOwnership)} hint="after every future round" />
    <Figure name="Exit enterprise value" value={printMoneyFraction(output.exitEnterpriseValueExactMinor, output.minorDigits, output.currency)} hint="exit metric × exit multiple" />
    <Figure name="Exit equity value" value={printMoneyFraction(output.exitEquityValueExactMinor, output.minorDigits, output.currency)} hint="enterprise value less net debt, not below zero" />
  </dl>;
}

function Timeline({ run }: { run: StoredRun<typeof vcVersionId> }) {
  const start = String(run.input.valuationDate), exit = String(run.input.exitDate), output = run.output!;
  const rows = [{ date: start, event: "Valuation", retained: "100.0% (1/1)" }, ...output.dilutionPath.map((step, index) => ({ date: step.date, event: `Future round ${index + 1}`, retained: printShare(step.retention) })),
    { date: exit, event: "Exit", retained: printShare(output.retention) }];
  const at = (date: string) => ((Date.parse(date) - Date.parse(start)) / (Date.parse(exit) - Date.parse(start))) * 100;
  return (
    <section className="card col" aria-labelledby="timeline-h">
      <h2 id="timeline-h" className="h3s">When dilution happens</h2>
      <div aria-hidden="true" style={{ position: "relative", height: 20, margin: "0 8px" }}>
        <div style={{ position: "absolute", top: 9, left: 0, right: 0, height: 2, background: "var(--ln)" }} />
        {rows.map((row) => <span key={row.date + row.event} style={{ position: "absolute", top: 4, left: `${at(row.date)}%`, width: 12, height: 12, marginLeft: -6, borderRadius: 6, background: "currentColor" }} />)}
      </div>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="timeline-h" style={{ minWidth: 0 }}><table className="tbl" style={{ minWidth: 0, width: "100%" }}><thead><tr><th scope="col">Date</th><th scope="col">Event</th><th scope="col">Share retained</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.date + row.event}><td className="nw">{row.date}</td><td>{row.event}</td><td>{row.retained}</td></tr>)}</tbody></table></div>
    </section>
  );
}

const reached = (crossing: { date: string | null }) => crossing.date ?? "Not reached";

function Runway({ run, apart, valuation, nextRound }: { run: StoredRun<typeof runwayVersionId>; apart: boolean; valuation: StoredRun<typeof vcVersionId> | null; nextRound: string | null }) {
  const { projection, dataFreshness, warnings } = run.output!, answer = cashAnswer(valuation, run);
  return <>
    {warnings.includes("stale_source_observation") && <p className="st" data-state="G11-S24.staleinputwarned">The cash balance is older than the age you allow. The runway is shown with this warning because you chose to continue.</p>}
    {valuation ? <p className="b" data-state={answer.state} data-testid="cash-answer">{answer.text}</p> : !apart && <p data-state="G11-S24.novaluation">Calculate the valuation to compare cash with its next round.</p>}
    {answer.state === "G11-S24.datesdiffer" && valuation && <p>Calculate the runway again to use the round date from the valuation.</p>}
    <p className="sm mu">Payments and hiring costs are posted at month end, so cash can dip within a month. This compares two stored runs; it is not a third calculation.</p>
    <dl className="kvs">
      <Figure name="Static runway" value={printMonths(projection.staticRunway)} hint="leaves out growth, hiring and funding" />
      <Figure name="Zero-cash date" value={reached(projection.zeroCashCrossing)} hint="within the projected months only" />
      <Figure name="First date below the cash floor" value={reached(projection.thresholdCrossing)} />
      <dt>Next round</dt><dd>{nextRound ?? "None entered"}</dd>
      <Figure name="Projection ends before" value={projection.endExclusive} hint="nothing is known after this date" />
      <Figure name="Age of the cash balance" value={`${dataFreshness.ageDays} days`} />
    </dl>
    {runwayOutcomeNote(run.output)?.map((sentence) => <p key={sentence} className="sm" data-testid="runway-outcome-note">{sentence}</p>)}
  </>;
}

function Plan({ run, runway }: { run: StoredRun<typeof planVersionId>; runway: StoredRun<typeof runwayVersionId> | null }) {
  const output = run.output!, last = output.periods.at(-1)!, money = (value: string) => printMoney(value, output.minorDigits, output.currency);
  const cash = runway && (runway.input.cash as Record<string, unknown>), other = runway?.output!.projection;
  const shared = ["startDate", "openingCashMinor", "thresholdMinor", "collectionDelayDays"];
  const differ = cash && (shared.some((name) => !sameInput(cash[name], run.input[name])) || !sameInput(runway.input.hires, run.input.hires) || cash.horizonMonths !== output.periods.length);
  return <>
    <dl className="kvs">
      <Figure name="Customers in the last month" value={last.activeCustomers.toLocaleString("en-US")} />
      <Figure name="Revenue in the last month" value={money(last.recognizedRevenueMinor)} />
      <Figure name="Cash at the end" value={money(last.closingCashMinor)} />
      <Figure name="Extra money needed to stay at the floor" value={money(output.additionalFundingToThresholdMinor)} />
    </dl>
    {runway && other && (differ ? <p data-state="plan.differs">The runway used a different cash balance, date, delay or list of hires, so the two are not compared. Calculate both again.</p>
      : <div className="tw" role="region" tabIndex={0} aria-label="Two methods compared" style={{ minWidth: 0 }}><table className="tbl" style={{ minWidth: 0, width: "100%" }} data-testid="methods"><caption className="sm mu" style={{ textAlign: "left" }}>Two methods on the same cash balance, hires and dates. They are separate stored runs and are not averaged.</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Monthly amounts</th><th scope="col">Customer plan</th></tr></thead>
        <tbody><tr><th scope="row">Cash reaches zero</th><td>{reached(other.zeroCashCrossing)}</td><td>{reached(output.projection.zeroCashCrossing)}</td></tr>
          <tr><th scope="row">Cash below the floor</th><td>{reached(other.thresholdCrossing)}</td><td>{reached(output.projection.thresholdCrossing)}</td></tr>
          <tr><th scope="row">Receipts, first month</th><td>{money(String(cash!.monthlyReceiptsMinor))}</td><td>{unscaled(String(run.input.openingCustomers), 0)} customers at {money(String(run.input.monthlyPriceMinor))}</td></tr></tbody></table></div>)}
  </>;
}

/** Earlier valuations on this model. Opening one shows that run; it is never replaced by a newer one. */
function SavedRounds({ link, modelId, current }: { link: PackLink; modelId: string; current: string | null }) {
  const [list, setList] = useState<{ runs: SavedRun[] } | { code: string } | null>(null);
  async function load(open: boolean) {
    if (!open) return;
    const access = await currentAccess(link.project!);
    const answer = access.ok ? await savedRuns(link.project!, vcVersionId, modelId) : { ok: false as const, error: "access_unavailable" };
    setList(answer.ok ? answer.data : { code: answer.error });
  }
  return (
    <details onToggle={(event) => load(event.currentTarget.open)}>
      <summary style={{ padding: "6px 0", cursor: "pointer" }}>Open an earlier valuation</summary>
      {!list ? <p role="status">Loading…</p> : "code" in list ? <p>The list could not be read. Code: <code>{list.code}</code></p> : list.runs.length === 0 ? <p>No valuation is stored on this model yet.</p>
        : <ul style={{ margin: 0, paddingLeft: 18 }} data-testid="saved-rounds">{list.runs.map((run) => <li key={run.runId} style={{ padding: "4px 0" }}>
          <a href={href({ project: link.project, model: modelId, valuation: run.runId, runway: null, plan: null, range: [] })} aria-current={run.runId === current ? "true" : undefined}>{run.createdAt}</a> · {run.status ?? "status not recorded"}{run.runId === current && " · shown now"}</li>)}</ul>}
    </details>
  );
}
