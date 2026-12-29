"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { z } from "zod";
import { cashCall, formatMinor, sha256Hex } from "@/lib/m8/authorized-cash";
import { base64, CURRENCIES, datasetsResponse, DATED_FIELDS, DATED_FORMAT, endsReading, expiredResponse, explain, explainException, explainRefusal, FIELD_LABEL, fileProblem, formatFor, guessColumn, LEDGER_FIELDS, LEDGER_FORMAT, minorDigits, missingParts,
  readHeader, rowsResponse, STATE, toMinor, uploadResponse, uploadsResponse, words, type Dataset, type Rows, type Upload } from "@/lib/m8/dataset-uploads";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { PurposeFields, Table, usePolicy } from "./dataset-parts";
import { DatedViews } from "./dated-views";
import { ServiceProblem } from "./service-problem";
import { addressedRecord, nameRecord, UnlistedProject, useProjectAddress } from "./use-project-address";
import { usePost } from "./use-report-post";

type Chosen = { name: string; bytes: Uint8Array<ArrayBuffer>; sha256: string };
type Correcting = { uploadId: string; reason: string } | null;
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const amount = (minor: string, currency: string) => formatMinor(minor, minorDigits(currency), currency);
const submit = (work: (form: FormData) => Promise<void> | void) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
/** Uploaded data has one source in the register: what an institution supplies about itself. */
const SOURCE = { sourceId: "tenant-supplied", termsVersion: "tenant-policy-v1" };

export function DatasetUploads() { return <Suspense fallback={<p className="sm">Loading…</p>}><Uploads /></Suspense>; }
function Uploads() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [uploads, setUploads] = useState<Upload[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /** The file of an upload stays in this tab only, so that its header can fill in the check form. */
  const [chosen, setChosen] = useState<Record<string, Chosen>>({});
  const post = usePost(), selection = useRef(0);
  const project = `/v1/projects/${encodeURIComponent(projectId)}`, base = `${project}/dataset-uploads`;
  const upload = uploads?.find(u => u.id === openId) ?? null;
  /** The address names the open file, so that a link and a reload open it again. */
  const show = (id: string) => { setOpenId(id); nameRecord("file", id); };

  const [tries, setTries] = useState(0);
  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); }); }, [tries]);
  const refuse = (code: string, status: number, reading = true) => { setError(code); setMessage(""); if (endsReading(status, code, reading)) { setUploads(null); setDatasets([]); setOpenId(""); setChosen({}); } };

  async function choose(id: string) {
    const epoch = ++selection.current, path = `/v1/projects/${encodeURIComponent(id)}`;
    remember(id); const asked = addressedRecord("file"); setProjectId(id); setUploads(null); setDatasets([]); setOpenId(""); setChosen({}); setError(""); setMessage("");
    if (!id) return;
    const [listed, sets] = await Promise.all([cashCall(`${path}/dataset-uploads`, uploadsResponse), allDatasets(path)]);
    if (selection.current !== epoch) return;
    if (!listed.ok) return refuse(listed.error, listed.status);
    setUploads(listed.data.uploads); setDatasets(sets);
    if (asked) { if (listed.data.uploads.some(u => u.id === asked)) setOpenId(asked); else setMessage("The file in the address is not here, or it is not one you may see."); }
  }
  const { remember, unlisted } = useProjectAddress(useMemo(() => projects && projects.map(p => p.id), [projects]), projectId, id => void choose(id));
  const keep = (next: Upload) => { setUploads(all => all && (all.some(u => u.id === next.id) ? all.map(u => u.id === next.id ? next : u) : [...all, next])); show(next.id); };
  /** Run one change. Another project chosen meanwhile makes its answer irrelevant. */
  async function act(work: (epoch: number) => Promise<string | null>) {
    const epoch = selection.current;
    setBusy(true); setError(""); setMessage("");
    const said = await work(epoch);
    if (selection.current === epoch && said) setMessage(said);
    setBusy(false);
  }
  const change = (path: string, body: unknown, done: (next: Upload) => string) => act(async epoch => {
    const result = await post(path, uploadResponse, body);
    if (selection.current !== epoch) return null;
    if (!result.ok) { refuse(result.error, result.status, false); return null; }
    keep(result.data);
    return done(result.data);
  });

  /** Send what is missing, then ask the owner to compare the whole file. Used for a new file and to finish an interrupted one. */
  async function send(epoch: number, started: Upload, file: Chosen): Promise<string | null> {
    let missing: Awaited<ReturnType<typeof missingParts>>;
    if (file.sha256 !== started.sha256) { setError("upload_part_conflict"); return null; }
    try { missing = await missingParts(file.bytes, started.receivedParts); } catch { setError("upload_part_conflict"); return null; }
    setChosen(all => ({ ...all, [started.id]: file }));
    for (const [index, part] of missing.entries()) {
      setMessage(`Sending part ${index + 1} of ${missing.length}…`);
      const sent = await cashCall(`${base}/${started.id}/parts/${part.number}`, uploadResponse, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ base64: base64(part.bytes) }) });
      if (selection.current !== epoch) return null;
      if (!sent.ok) { refuse(sent.error, sent.status, false); return null; }
      keep(sent.data);
    }
    const done = await post(`${base}/${started.id}/completion`, uploadResponse);
    if (selection.current !== epoch) return null;
    if (!done.ok) { refuse(done.error, done.status, false); return null; }
    keep(done.data);
    return "The file arrived complete. Now compare it with your own totals.";
  }
  const start = (input: { dataset: Dataset; use: string; output: string; file: Chosen; corrects: Correcting }) => act(async epoch => {
    const { dataset, file, ...rest } = input;
    const granted = await post(base, uploadResponse, { ...rest, datasetId: dataset.id, format: formatFor(dataset.fields), source: SOURCE, bytes: file.bytes.length, sha256: file.sha256, minutes: 60 });
    if (selection.current !== epoch) return null;
    if (!granted.ok) { refuse(granted.error, granted.status, false); return null; }
    keep(granted.data);
    return send(epoch, granted.data, file);
  });
  const clear = () => act(async epoch => {
    const result = await post(`${base}/expirations`, expiredResponse);
    if (selection.current !== epoch) return null;
    if (!result.ok) { refuse(result.error, result.status, false); return null; }
    const listed = await cashCall(base, uploadsResponse);
    if (selection.current === epoch && listed.ok) setUploads(listed.data.uploads);
    return result.data.expired.length ? `${result.data.expired.length} unfinished ${result.data.expired.length === 1 ? "file was" : "files were"} deleted.` : "No unfinished file has run out of time.";
  });

  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col" aria-labelledby="project-files">
      <h2 className="b" id="project-files">Files in a project</h2>
      <p className="sm"><Link href="/data/setup" prefetch={false}>Set up a dataset first</Link> · <Link href="/data/cash-plan" prefetch={false}>Use an accepted file in a cash model</Link></p>
      <label className="col sm">Project
        <select className="btn" value={projectId} disabled={!projects} onChange={event => void choose(event.target.value)}>
          <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : error ? "Your projects could not be read" : "No project available to you"}</option>
          {projects?.map(p => <option key={p.id} value={p.id}>{p.name ?? p.id}</option>)}
        </select>
      </label>
      {uploads && (uploads.length ? <ul className="sm col" aria-label="Files">{uploads.map(u => <li key={u.id}>
        <button type="button" className="btn s wrap" aria-pressed={openId === u.id} onClick={() => { show(u.id); setError(""); setMessage(""); }}>{datasets.find(d => d.id === u.datasetId)?.name ?? u.datasetId} · {u.sha256.slice(0, 8)}</button>{" "}{STATE[u.state]}</li>)}</ul>
        : <p className="sm mu">No files here that you may see.</p>)}
      {uploads?.some(u => u.state === "receiving") && <button type="button" className="btn s wrap" disabled={busy} onClick={() => void clear()}>Delete unfinished files that ran out of time</button>}
      {uploads && <details><summary className="sm b">Send a file</summary><SendForm key={projectId} project={project} datasets={datasets} busy={busy} corrects={null} onSend={start} /></details>}
    </section>
    <div role="alert">{error && <ServiceProblem code={error} explain={explain} onRetry={uploads ? undefined : projectId ? () => void choose(projectId) : () => { setError(""); setProjects(null); setTries(tries + 1); }} />}</div>
    {unlisted && !error && <UnlistedProject />}
    <p role="status" className="sm">{message}</p>
    {upload && <Selected key={upload.id} project={project} base={base} upload={upload} dataset={datasets.find(d => d.id === upload.datasetId)} file={chosen[upload.id]} busy={busy} change={change} onStart={start}
      onResume={file => act(epoch => send(epoch, upload, file))} onRefused={refuse} />}
    {projectId && uploads && <DatedViews key={projectId} project={project} datasets={datasets.filter(d => formatFor(d.fields) === DATED_FORMAT)} />}
  </div>;
}

async function allDatasets(path: string) {
  const found: Dataset[] = [];
  for (let after: string | null = ""; after !== null;) {
    const page: { ok: false } | { ok: true; data: z.infer<typeof datasetsResponse> } = await cashCall(`${path}/datasets${after && `?after=${encodeURIComponent(after)}`}`, datasetsResponse);
    if (!page.ok) break;
    found.push(...page.data.datasets); after = page.data.next;
  }
  return found;
}

/** Read the chosen file in this tab: its size, its digest, and nothing that leaves the browser yet. */
function FilePicker({ label, onFile }: { label: string; onFile: (file: Chosen | null) => void }) {
  const [problem, setProblem] = useState("");
  async function pick(file: File | undefined) {
    setProblem(""); onFile(null);
    if (!file) return;
    const wrong = fileProblem(file.size);
    if (wrong) return setProblem(wrong);
    const bytes = new Uint8Array(await file.arrayBuffer());
    onFile({ name: file.name, bytes, sha256: await sha256Hex(bytes.buffer) });
  }
  return <><label className="col sm">{label}<input className="btn" type="file" accept=".csv,text/csv" required onChange={event => void pick(event.target.files?.[0])} /></label>
    {problem && <p className="sm" role="alert">{problem}</p>}</>;
}

function SendForm({ project, datasets, busy, corrects, onSend }: { project: string; datasets: Dataset[]; busy: boolean; corrects: { uploadId: string; datasetId: string } | null; onSend: (input: { dataset: Dataset; use: string; output: string; file: Chosen; corrects: Correcting }) => Promise<void> }) {
  const [datasetId, setDatasetId] = useState(corrects?.datasetId ?? ""), [file, setFile] = useState<Chosen | null>(null), usable = usePolicy(project, datasetId);
  const dataset = datasets.find(d => d.id === datasetId), format = dataset && formatFor(dataset.fields);
  const stop = !dataset ? null : dataset.storageBoundary !== "tenant" ? explain("upload_data_stays_with_participant") : !format ? "This dataset does not take files from this page. Its fields are not those of a ledger or of dated values." : usable === null ? explain("upload_source_right_missing") : null;
  return <form className="col" onSubmit={submit(form => dataset && file ? onSend({ dataset, use: field(form, "use"), output: field(form, "output"), file, corrects: corrects && { uploadId: corrects.uploadId, reason: field(form, "reason") } }) : undefined)}>
    {!corrects && <label className="col sm">Dataset<select className="btn" required value={datasetId} onChange={event => setDatasetId(event.target.value)}>
      <option value="">{datasets.length ? "Choose a dataset" : "No dataset available to you"}</option>{datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
    {stop && <p className="sm" role="alert">{stop}</p>}
    {usable && !stop && <>
      <p className="sm">{format === LEDGER_FORMAT ? "A CSV file with one line for each invoice, payment, expense or reversal." : <>A CSV file with these columns: <code style={{ overflowWrap: "anywhere" }}>{DATED_FIELDS.join(", ")}</code></>}</p>
      <PurposeFields policy={usable} />
      <FilePicker label="File (CSV, at most 2 MB)" onFile={setFile} />
      {file && <p className="xs mu" style={{ overflowWrap: "anywhere" }}>SHA-256 <code>{file.sha256}</code></p>}
      {corrects && <label className="col sm">What was wrong with the earlier file<input className="btn" name="reason" required maxLength={500} /></label>}
      <p className="sm mu">Use synthetic data only. Nobody can select the file until someone else has accepted it.</p>
      <button className="btn p wrap" disabled={busy || !file}>{corrects ? "Send corrected file" : "Send file"}</button>
    </>}
  </form>;
}

function Selected({ project, base, upload, dataset, file, busy, change, onStart, onResume, onRefused }: { project: string; base: string; upload: Upload; dataset: Dataset | undefined; file: Chosen | undefined; busy: boolean;
  change: (path: string, body: unknown, done: (next: Upload) => string) => Promise<void>; onStart: Parameters<typeof SendForm>[0]["onSend"]; onResume: (file: Chosen) => Promise<void>; onRefused: (code: string, status: number) => void }) {
  const [rows, setRows] = useState<Rows | null>(null), [again, setAgain] = useState<Chosen | null>(null);
  const path = `${base}/${upload.id}`, { check } = upload, ended = upload.state === "withdrawn" || upload.state === "expired", correctable = ["exceptions", "refused", "rejected", "admitted"].includes(upload.state);
  async function read() {
    setRows(null);
    const result = await cashCall(`${path}/rows`, rowsResponse);
    if (result.ok) setRows(result.data); else onRefused(result.error, result.status);
  }
  return <article className="col" style={{ gap: 16, minWidth: 0 }} aria-label="Selected file">
    <section className="card col">
      <h2 className="b">{dataset?.name ?? upload.datasetId}</h2>
      <p className="sm" data-testid="upload-state"><b>{STATE[upload.state]}</b></p>
      <dl className="kvs sm"><dt>Content (SHA-256)</dt><dd style={{ overflowWrap: "anywhere" }}><code>{upload.sha256}</code></dd><dt>Size</dt><dd>{upload.bytes.toLocaleString("en")} bytes</dd><dt>Sent by</dt><dd style={{ overflowWrap: "anywhere" }}><code>{upload.uploaderId}</code></dd>
        <dt>For</dt><dd>{words(upload.purpose.use)}, giving {words(upload.purpose.output)}</dd><dt>Source</dt><dd>{upload.source.sourceId} · {upload.source.termsVersion}</dd>
        {upload.corrects && <><dt>Corrects</dt><dd style={{ overflowWrap: "anywhere" }}><code>{upload.corrects.uploadId}</code> · {upload.corrects.reason}</dd></>}
        {upload.review && <><dt>{upload.state === "rejected" ? "Rejected by" : "Accepted by"}</dt><dd style={{ overflowWrap: "anywhere" }}><code>{upload.review.reviewerId}</code> · {upload.review.reason}</dd></>}
        {upload.snapshot && <><dt>Dataset version</dt><dd style={{ overflowWrap: "anywhere" }}><code>{upload.snapshot.id}</code> · {upload.snapshot.use === "permitted" ? "Can be used" : "Cannot be used now"}</dd></>}</dl>
      {upload.state === "receiving" && <form className="col" onSubmit={submit(() => again ? onResume(again) : undefined)}>
        <p className="sm">{upload.receivedParts.reduce((sum, p) => sum + p.bytes, 0).toLocaleString("en")} of {upload.bytes.toLocaleString("en")} bytes arrived. Choose the same file to send the rest.</p>
        <FilePicker label="The same file" onFile={setAgain} /><button className="btn p wrap" disabled={busy || !again}>Send the rest</button></form>}
      {check?.refused && <p className="sm" data-testid="refused">{explainRefusal(check.refused)}</p>}
      {check && check.exceptions.length > 0 && <ul className="sm" aria-label="Differences">{check.exceptions.map(e => <li key={e}>{explainException(e, amount)}</li>)}</ul>}
      {check?.totals && <Table label="Totals from the file" head={["", ...totalKeys(check.totals).map(key => TOTAL[key] ?? key)]} rows={Object.entries(check.totals).map(([name, values]) => [name, ...totalKeys(check.totals!).map(key => values[key] === undefined ? "–" : MONEY.has(key) ? amount(values[key]!, name) : values[key])])} />}
      {check && !ended && !check.refused && <button type="button" className="btn s wrap" onClick={() => void read()}>Show the rows as they were read</button>}
      {rows && <RowTable rows={rows} />}
    </section>
    {upload.state === "queued" && <section className="card col" aria-labelledby="compare"><h2 className="b" id="compare">Compare with your own totals</h2>
      <p className="sm">Take these numbers from your books, not from the file.</p>
      {upload.format === LEDGER_FORMAT ? <LedgerCheck file={file} busy={busy} onCheck={body => change(`${path}/checks`, body, checkedMessage)} /> : <DatedCheck file={file} busy={busy} onCheck={body => change(`${path}/checks`, body, checkedMessage)} />}</section>}
    {(upload.state === "reconciled" || upload.state === "exceptions") && <section className="card col" aria-labelledby="decide"><h2 className="b" id="decide">Decide as the second person</h2>
      {rows ? <form className="col" onSubmit={submit(form => change(`${path}/reviews`, { decision: field(form, "decision"), sha256: rows.sha256, reason: field(form, "reason") }, next => next.state === "admitted" ? "Accepted. It is now a version of the dataset." : "Rejected. Nobody can select it."))}>
        <label className="col sm">Your decision<select className="btn" name="decision" required defaultValue=""><option value="" disabled>Choose</option>{upload.state === "reconciled" && <option value="admit">Accept</option>}<option value="reject">Reject</option></select></label>
        <label className="col sm">Reason<input className="btn" name="reason" required maxLength={500} /></label><button className="btn p wrap" disabled={busy}>Record decision</button></form>
        : <p className="sm">Show the rows first. The person who sent the file cannot decide.</p>}</section>}
    {!ended && <section className="card col" aria-labelledby="change-file"><h2 className="b" id="change-file">Correct or withdraw</h2>
      {correctable && dataset && <details><summary className="sm b">Send a corrected file</summary><SendForm project={project} datasets={[dataset]} busy={busy} corrects={{ uploadId: upload.id, datasetId: upload.datasetId }} onSend={onStart} /></details>}
      <details><summary className="sm b">Withdraw this file</summary><form className="col" onSubmit={submit(form => change(`${path}/withdrawal`, { reason: field(form, "reason") }, () => "Withdrawn. The file is deleted, and nothing can use it from now on."))}>
        <p className="sm">Its content is deleted at once. Calculations, reports and views that used it stop. This cannot be undone.</p>
        <label className="col sm">Reason<input className="btn" name="reason" required maxLength={500} /></label><button className="btn wrap" disabled={busy}>Withdraw for good</button></form></details></section>}
  </article>;
}
const TOTAL: Record<string, string> = { closingCash: "Closing cash", closingReceivable: "Owed to you", sum: "Sum" };
const MONEY = new Set(["closingCash", "closingReceivable"]);
const totalKeys = (totals: Record<string, Record<string, string>>) => [...new Set(Object.values(totals).flatMap(Object.keys))].sort();
const checkedMessage = (next: Upload) => next.state === "reconciled" ? "The file agrees with your totals. A second person has to accept it." : next.state === "refused" ? "The file could not be read. Correct it and send it again." : "The file differs from your totals. Send a corrected file.";

function LedgerCheck({ file, busy, onCheck }: { file: Chosen | undefined; busy: boolean; onCheck: (body: unknown) => Promise<void> }) {
  const header = file && readHeader(file.bytes, LEDGER_FIELDS.length), [currencies, setCurrencies] = useState(["USD"]), [problem, setProblem] = useState("");
  function check(form: FormData) {
    const columns: Record<string, string> = {}, totals: Record<string, Record<string, string>> = {};
    for (const name of LEDGER_FIELDS) columns[field(form, `column-${name}`)] = name;
    if (Object.keys(columns).length !== LEDGER_FIELDS.length) return setProblem("Give each field its own column.");
    if (field(form, "decimal") === String(form.get("group"))) return setProblem("One mark cannot separate both decimals and thousands.");
    for (const currency of currencies) for (const [key] of BALANCES) {
      const minor = toMinor(field(form, `${currency}-${key}`), currency);
      if (minor === null) return setProblem(`Enter each ${currency} amount as a number with at most ${minorDigits(currency)} decimals.`);
      (totals[currency] ??= {})[key] = minor;
    }
    setProblem("");
    return onCheck({ profile: { columns, decimalMark: field(form, "decimal"), groupMark: String(form.get("group")), dateFormat: field(form, "dates"), delimiter: String(form.get("delimiter")), timeZone: field(form, "zone") }, control: { rows: Number(field(form, "rows")), currencies: totals } });
  }
  return <form className="col" onSubmit={submit(check)}>
    <fieldset className="col sm"><legend className="b">Columns in the file</legend>
      {LEDGER_FIELDS.map(name => <label key={name} className="col sm">{FIELD_LABEL[name]}{header ? <select className="btn" name={`column-${name}`} required defaultValue={guessColumn(name, header.header)}><option value="" disabled>Choose a column</option>{header.header.map(h => <option key={h} value={h}>{h}</option>)}</select>
        : <input className="btn" name={`column-${name}`} required maxLength={200} placeholder="Column name, exactly as in the file" />}</label>)}</fieldset>
    <Delimiter found={header?.delimiter} />
    <label className="col sm">Decimal mark<select className="btn" name="decimal"><option value=".">Point: 1.50</option><option value=",">Comma: 1,50</option></select></label>
    <label className="col sm">Thousands mark<select className="btn" name="group"><option value=",">Comma</option><option value=".">Point</option><option value=" ">Space</option><option value="'">Apostrophe</option><option value="">None</option></select></label>
    <label className="col sm">Dates<select className="btn" name="dates"><option>YYYY-MM-DD</option><option>DD/MM/YYYY</option><option>MM/DD/YYYY</option></select></label>
    <label className="col sm">Time zone of the dates<input className="btn" name="zone" required maxLength={64} defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} suppressHydrationWarning /></label>
    <label className="col sm">Number of rows, without the header<input className="btn" name="rows" type="number" min={0} max={5000} required /></label>
    <fieldset className="row wrap sm"><legend className="b">Currencies</legend>{CURRENCIES.map(c => <label key={c} className="row"><input type="checkbox" checked={currencies.includes(c)} onChange={event => setCurrencies(all => event.target.checked ? CURRENCIES.filter(x => x === c || all.includes(x)) : all.filter(x => x !== c))} /> {c}</label>)}</fieldset>
    {currencies.map(c => <fieldset key={c} className="col sm"><legend className="b">{c}</legend>{BALANCES.map(([key, label]) => <label key={key} className="col sm">{label} in {c}<input className="btn" name={`${c}-${key}`} inputMode="decimal" required /></label>)}</fieldset>)}
    {problem && <p className="sm" role="alert">{problem}</p>}
    <button className="btn p wrap" disabled={busy || !currencies.length}>Compare</button>
  </form>;
}
const BALANCES = [["openingCash", "Cash at the start"], ["openingReceivable", "Owed to you at the start"], ["closingCash", "Cash at the end"], ["closingReceivable", "Owed to you at the end"]] as const;
const Delimiter = ({ found }: { found: string | undefined }) => <label className="col sm">Columns are separated by<select className="btn" name="delimiter" defaultValue={found ?? ","}><option value=",">Comma</option><option value=";">Semicolon</option><option value={"\t"}>Tab</option></select></label>;

function DatedCheck({ file, busy, onCheck }: { file: Chosen | undefined; busy: boolean; onCheck: (body: unknown) => Promise<void> }) {
  const header = file && readHeader(file.bytes, DATED_FIELDS.length), [problem, setProblem] = useState("");
  return <form className="col" onSubmit={submit(form => {
    const units: Record<string, string> = {};
    for (const line of field(form, "units").split("\n").map(text => text.trim()).filter(Boolean)) {
      const match = /^(.+?)\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(line);
      if (!match || match[1]! in units) return setProblem("Write each unit once, as in: score = 1.2");
      units[match[1]!] = match[2]!;
    }
    setProblem("");
    return onCheck({ profile: { delimiter: String(form.get("delimiter")) }, control: { rows: Number(field(form, "rows")), units } });
  })}>
    <Delimiter found={header?.delimiter} />
    <label className="col sm">Number of rows, without the header<input className="btn" name="rows" type="number" min={0} max={5000} required /></label>
    <label className="col sm">Sum of the values in each unit, one per line<textarea className="btn" name="units" rows={3} required placeholder="score = 1.2" /></label>
    {problem && <p className="sm" role="alert">{problem}</p>}
    <button className="btn p wrap" disabled={busy}>Compare</button>
  </form>;
}

const SHOWN = 200;
function RowTable({ rows: { rows } }: { rows: Rows }) {
  return <><Table label="Rows as they were read" head={"entryId" in (rows[0] ?? {}) ? ["Line", "Entry", "Type", "Date", "Party", "Invoice", "Amount", "In the file"] : ["Line", "Entity", "Day", "Revision", "Corrects", "Value", "Published"]}
    rows={rows.slice(0, SHOWN).map(r => "entryId" in r ? [r.source.row, r.entryId, r.reverses ? `${r.type} of ${r.reverses}` : r.type, r.date, r.party, r.invoice || "–", amount(r.minor, r.currency), `${r.source.amountText} (${r.source.cell})`]
      : [r.source.row, r.entityId, r.period, r.revisionId, r.correctionOf ?? "–", r.value === null ? words(r.kind) : `${r.value} ${r.unit}`, r.publishedAt])} />
    {rows.length > SHOWN && <p className="sm">The first {SHOWN} of {rows.length.toLocaleString("en")} rows.</p>}</>;
}
