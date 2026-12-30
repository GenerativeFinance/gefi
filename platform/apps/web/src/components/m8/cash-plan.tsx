"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { cashCall, createdCashRunResponse, recordedTime } from "@/lib/m8/authorized-cash";
import { cashDataResponse, cashInput, effect, endsReading, explain, fileLabel, POLICY_STATE, REQUEST_STATE, startEntries, type CashData, type DataRequest, type Model, type Scenario } from "@/lib/m8/cash-data";
import { reviewLinkFor } from "@/lib/m8/cash-review-link";
import { CURRENCIES } from "@/lib/m8/dataset-uploads";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { StatePanel } from "./state-panel";
import { usePost } from "./use-report-post";

type Change = (path: string, body: unknown, done: string) => Promise<boolean>;
type Calculated = { projectId: string; runId: string; scenario: string };
const submit = (work: (form: FormData, element: HTMLFormElement) => Promise<void> | void) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget), event.currentTarget); };
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export function CashPlan() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [view, setView] = useState<CashData | null>(null);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [calculated, setCalculated] = useState<Calculated | null>(null);
  const post = usePost(), selection = useRef(0), base = `/v1/projects/${encodeURIComponent(projectId)}/cash-data`;

  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(explain(result.error)); }); }, []);
  const refuse = (code: string, status: number, reading: boolean) => { setError(explain(code)); setMessage(""); if (endsReading(status, code, reading)) { setView(null); setCalculated(null); } };

  async function read(id: string, epoch: number) {
    const result = await cashCall(`/v1/projects/${encodeURIComponent(id)}/cash-data`, cashDataResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setView(result.data); else refuse(result.error, result.status, true);
  }
  function choose(id: string) {
    const epoch = ++selection.current;
    setProjectId(id); setView(null); setError(""); setMessage(""); setCalculated(null);
    if (id) void read(id, epoch);
  }
  /** One change. Another project chosen meanwhile makes its answer irrelevant. */
  const change: Change = async (path, body, done) => {
    const epoch = selection.current;
    setBusy(true); setError(""); setMessage("");
    const result = await post(`${base}${path}`, cashDataResponse, body);
    setBusy(false);
    if (selection.current !== epoch) return false;
    if (!result.ok) { refuse(result.error, result.status, false); return false; }
    setView(result.data); setMessage(done);
    return true;
  };
  async function calculate(model: Model, scenario: Scenario, input: ReturnType<typeof cashInput>) {
    const epoch = selection.current;
    setBusy(true); setError(""); setCalculated(null); setMessage("Calculating…");
    const result = await post("/v1/financial/cash-runs", createdCashRunResponse, { projectId, modelId: model.id, modelVersion: model.version, scenarioId: scenario.id, proofRequired: false, input });
    setBusy(false);
    if (selection.current !== epoch) return;
    setMessage("");
    if (!result.ok) return refuse(result.error, result.status, false);
    const { runId, wire, input: made } = result.data;
    if (wire.status !== "passed") return setError(`The calculation ended as “${wire.status}”. It has no result.`);
    if (made.projectId !== projectId || made.modelId !== model.id || made.scenarioId !== scenario.id || made.modelVersion !== model.version) return setError("The service answered with another calculation. It was not opened.");
    setCalculated({ projectId, runId, scenario: scenario.name });
    await read(projectId, epoch);
  }

  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col" aria-label="Project">
      <label className="col sm">Project
        <select className="btn" value={projectId} disabled={!projects} onChange={event => choose(event.target.value)}>
          <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : "No project available to you"}</option>
          {projects?.map(p => <option key={p.id} value={p.id}>{p.name ?? p.id}</option>)}
        </select></label>
      <p className="sm"><Link href="/data/uploads" prefetch={false}>Send or accept a file first</Link></p>
    </section>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{error}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {calculated && calculated.projectId === projectId && <p className="card sm" data-testid="calculated">{calculated.scenario} was calculated. <Link href={`/reviews/cash${reviewLinkFor({ project: projectId, run: calculated.runId })}`} prefetch={false}>Open the result and ask for a review</Link></p>}
    {view && <>
      {view.requests.some(row => row.status === "waiting") && <section className="card col" aria-labelledby="waiting"><h2 className="b" id="waiting">Waiting for a decision</h2>
        {view.requests.filter(row => row.status === "waiting").map(row => <Waiting key={`${row.id}:${row.subjectDigest}`} view={view} request={row} busy={busy} change={change} />)}</section>}
      <section className="card col" aria-labelledby="models"><h2 className="b" id="models">Models and scenarios</h2>
        {view.models.length ? view.models.map(model => <ModelScenarios key={`${view.projectId}:${model.id}:${model.version}`} view={view} model={model} busy={busy} change={change} onCalculate={calculate} />)
          : <p className="sm mu">No model here has a calculation that was admitted for this project.</p>}</section>
      {view.models.length > 0 && view.may.ask && <Ask key={view.projectId} view={view} busy={busy} change={change} />}
      <History view={view} />
    </>}
  </div>;
}

const Files = ({ view, ids }: { view: CashData; ids: string[] }) => <ul className="sm" style={{ overflowWrap: "anywhere" }}>{ids.map(id => <li key={id}>{fileLabel(view.files, id)}</li>)}</ul>;
const Person = ({ view, id }: { view: CashData; id: string }) => id === view.readerId ? <>you</> : <code style={{ overflowWrap: "anywhere" }}>{id}</code>;

function Waiting({ view, request, busy, change }: { view: CashData; request: DataRequest; busy: boolean; change: Change }) {
  const model = view.models.find(row => row.id === request.modelId);
  return <article className="col" aria-label={`Request for ${model?.name ?? "a model"}`} data-testid="request">
    <p className="sm"><b>{model?.name ?? "A model that is no longer available"}</b>, version {request.modelVersion}, in {request.currency}. Asked by <Person view={view} id={request.requestedBy} />. It lapses on {recordedTime(request.lapsesAt)}.</p>
    <p className="sm" style={{ overflowWrap: "anywhere" }}>Reason: {request.reason}</p>
    <Files view={view} ids={request.snapshotIds} />
    <p className="sm b">If you allow it</p>
    <ul className="sm">{effect(view, request).map(line => <li key={line}>{line}</li>)}</ul>
    {request.refusal ? <p className="sm mu">{explain(request.refusal)}</p>
      : <form className="col" onSubmit={submit(async (form) => { await change(`/requests/${request.id}/decisions`, { decision: text(form, "decision"), subjectDigest: request.subjectDigest, reason: text(form, "reason") }, "Your decision is recorded."); })}>
        <fieldset className="col sm"><legend className="b">Your decision</legend>
          <label className="row"><input type="radio" name="decision" value="approve" required /> Allow these files</label>
          <label className="row"><input type="radio" name="decision" value="decline" /> Decline</label></fieldset>
        <label className="col sm">Why<input className="btn" name="reason" required maxLength={500} /></label>
        <button className="btn p wrap" disabled={busy}>Record decision</button></form>}
  </article>;
}

function ModelScenarios({ view, model, busy, change, onCalculate }: { view: CashData; model: Model; busy: boolean; change: Change; onCalculate: (model: Model, scenario: Scenario, input: ReturnType<typeof cashInput>) => Promise<void> }) {
  return <div className="col"><h3 className="b">{model.name}, version {model.version}</h3>
    {model.scenarios.length ? model.scenarios.map(scenario => { const { policy } = scenario; return <article key={scenario.id} className="col" aria-label={scenario.name} data-testid="scenario" style={{ borderTop: "1px solid var(--ln)", paddingTop: 12 }}>
      <p className="sm"><b>{scenario.name}</b>: {policy ? POLICY_STATE[policy.status] : "No file is allowed yet"}</p>
      {policy && <><Files view={view} ids={policy.snapshotIds} />
        <p className="sm">{policy.results === 0 ? "No results yet." : `${policy.results} ${policy.results === 1 ? "result" : "results"}, of which ${policy.readableResults} can be read now.`}</p></>}
      {policy?.status === "in_force" && view.may.calculate && <details><summary className="sm b">Calculate {scenario.name}</summary><CalculateForm scenario={scenario} currency={policy.currency} digits={policy.minorDigits} busy={busy} onCalculate={input => onCalculate(model, scenario, input)} /></details>}
      {policy && policy.status !== "ended" && view.may.end && <details><summary className="sm b">Stop using these files for {scenario.name}</summary>
        <form className="col" onSubmit={submit(async form => { await change(`/policies/${policy.id}/end`, { reason: text(form, "reason") }, `${scenario.name} may no longer use files. Its results are withheld.`); })}>
          <p className="sm">This takes effect at once. It withholds {policy.readableResults === 1 ? "1 result" : `${policy.readableResults} results`} and the reports made from {policy.readableResults === 1 ? "it" : "them"}. Allowing files again does not bring them back.</p>
          <label className="col sm">Why<input className="btn" name="reason" required maxLength={500} /></label>
          <button className="btn wrap" disabled={busy}>Stop for {scenario.name}</button></form></details>}
    </article>; }) : <p className="sm mu">This model has no scenarios.</p>}
  </div>;
}

function CalculateForm({ scenario, currency, digits, busy, onCalculate }: { scenario: Scenario; currency: string; digits: number; busy: boolean; onCalculate: (input: ReturnType<typeof cashInput>) => Promise<void> }) {
  const [problem, setProblem] = useState(""), start = startEntries(scenario.assumptions, digits, new Date()), fixed = scenario.assumptions ?? {};
  const field = (name: keyof typeof start, label: string, recorded = false, type = "text") => <label className="col sm">{label}<input className="btn" name={name} type={type} inputMode={type === "text" ? "decimal" : undefined} required defaultValue={start[name]} readOnly={recorded} />
    {recorded && <span className="xs mu">Recorded in the model for this scenario</span>}</label>;
  return <form className="col" onSubmit={submit(async form => {
    setProblem("");
    try { await onCalculate(cashInput(Object.fromEntries(Object.keys(start).map(name => [name, text(form, name)])) as typeof start, currency, digits)); } catch (error) { setProblem(error instanceof Error ? error.message : "An entry cannot be used."); }
  })}>
    {field("startMonth", "First month", false, "month")}{field("months", "Number of months")}
    {field("opening", `Cash at the start (${currency})`)}{field("threshold", `Lowest cash you accept (${currency})`)}
    {field("receipts", `Money in each month (${currency})`, fixed.monthlyReceiptsMinor !== undefined)}{field("payments", `Money out each month (${currency})`, fixed.monthlyPaymentsMinor !== undefined)}
    {field("growth", "Monthly growth of money in (%)", fixed.growthPpm !== undefined)}{field("delay", "Days until customers pay", fixed.collectionDelayDays !== undefined)}
    <p className="sm mu">The files are recorded with the result as its source. The amounts are the ones you enter here: they are not read from the files, so compare them yourself.</p>
    {problem && <p className="sm" role="alert">{problem}</p>}
    <button className="btn p wrap" disabled={busy}>Calculate</button>
  </form>;
}

function Ask({ view, busy, change }: { view: CashData; busy: boolean; change: Change }) {
  const [modelId, setModelId] = useState(view.models.length === 1 ? view.models[0]!.id : ""), [currency, setCurrency] = useState("USD"), [problem, setProblem] = useState("");
  const model = view.models.find(row => row.id === modelId), files = view.files.filter(row => row.usable && (!row.currencies || row.currencies.includes(currency)));
  return <section className="card col" aria-labelledby="ask"><h2 className="b" id="ask">Ask to use files</h2>
    <form className="col" onSubmit={submit(async (form, element) => {
      const scenarioIds = form.getAll("scenario").map(String), snapshotIds = form.getAll("file").map(String);
      setProblem(!model ? "Choose a model." : !scenarioIds.length ? "Choose at least one scenario." : !snapshotIds.length ? "Choose at least one file." : "");
      if (model && scenarioIds.length && snapshotIds.length && await change("/requests", { modelId, modelVersion: model.version, scenarioIds, currency, snapshotIds, reason: text(form, "reason") }, "Your request is recorded. Someone else has to decide.")) element.reset();
    })}>
      <label className="col sm">Model<select className="btn" required value={modelId} onChange={event => setModelId(event.target.value)}><option value="">Choose a model</option>{view.models.map(row => <option key={row.id} value={row.id}>{row.name}, version {row.version}</option>)}</select></label>
      <label className="col sm">Currency<select className="btn" value={currency} onChange={event => setCurrency(event.target.value)}>{CURRENCIES.map(code => <option key={code}>{code}</option>)}</select></label>
      {model && <fieldset className="col sm"><legend className="b">Scenarios</legend>{model.scenarios.map(row => <label key={row.id} className="row"><input type="checkbox" name="scenario" value={row.id} /> {row.name}</label>)}</fieldset>}
      <fieldset className="col sm"><legend className="b">Accepted files with {currency}</legend>{files.length ? files.map(row => <label key={row.snapshotId} className="row"><input type="checkbox" name="file" value={row.snapshotId} /> {fileLabel(view.files, row.snapshotId)}</label>)
        : <p className="mu">No accepted file with {currency} may be used now.</p>}</fieldset>
      <p className="sm">These files replace the ones a scenario uses now.</p>
      <label className="col sm">What you need them for<input className="btn" name="reason" required maxLength={500} /></label>
      {problem && <p className="sm" role="alert">{problem}</p>}
      <button className="btn p wrap" disabled={busy}>Ask for a decision</button>
    </form></section>;
}

function History({ view }: { view: CashData }) {
  const name = (id: string) => view.models.flatMap(row => row.scenarios).find(row => row.id === id)?.name ?? id;
  const rows = [...view.requests.filter(row => row.status !== "waiting").map(row => ({ id: row.id, at: row.decision?.at ?? row.lapsesAt, what: REQUEST_STATE[row.status], scenarios: row.scenarioIds, by: row.decision?.by ?? null, reason: row.decision?.reason ?? "" })),
    ...view.ended.map(row => ({ id: `${row.policyId}:${row.at}`, at: row.at, what: "Ended", scenarios: [row.scenarioId], by: row.by, reason: row.reason }))].sort((a, b) => b.at.localeCompare(a.at));
  return <section className="card col" aria-labelledby="history"><h2 className="b" id="history">What was decided</h2>
    {rows.length ? <ul className="sm col" data-testid="history">{rows.map(row => <li key={row.id} style={{ overflowWrap: "anywhere" }}>{recordedTime(row.at)}: <b>{row.what}</b> for {row.scenarios.map(name).join(", ")}{row.by && <> by <Person view={view} id={row.by} /></>}{row.reason && `. ${row.reason}`}</li>)}</ul>
      : <p className="sm mu">Nothing yet.</p>}</section>;
}
