"use client";

// #1522: reopen a job from the durable record, see what it did, and ask for a stop. Nothing here starts a job.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { bytesText, costText, MISSING, readJobMeasurements, secondsText, type AttemptMeasurements } from "@/lib/m8/job-observations";
import { readJobResult, RESULT_FAILURES, resultStart, type JobResult } from "@/lib/m8/job-result";
import { cancelJob, cancelOutcome, capacityText, eventText, isSettled, JOB_FAILURES, readJob, readJobs, STATUS_TEXT,
  type JobList, type JobRecord } from "@/lib/m8/project-jobs";
import { isId, type Outcome } from "@/lib/m8/project-model-registry";
import { ProjectChoice } from "./project-choice";
import { useProjectLabels } from "./use-project-names";

const POLL_MS = 5_000;
const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const link = `break-all text-cyan-300 underline ${focus}`;
const button = `min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 ${focus}`;
const href = (projectId: string, jobId?: string) => `/workspace/jobs?${new URLSearchParams({ project: projectId, ...(jobId && { job: jobId }) })}`;

/** Read now, again on request, and every few seconds while `again` says so. An answer to an older address is dropped. */
function useRead<T>(read: (signal: AbortSignal) => Promise<Outcome<T>>, key: string, again: (data: T) => boolean) {
  const [answer, setAnswer] = useState<Outcome<T>>();
  const [turn, setTurn] = useState(0);
  const latest = useRef({ read, again });
  useEffect(() => { latest.current = { read, again }; });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    latest.current.read(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setAnswer(result);
      if (result.kind === "ok" && latest.current.again(result.data)) timer = setTimeout(() => setTurn(value => value + 1), POLL_MS);
    }).catch(() => {});
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, turn]);
  return { answer, setAnswer, refresh: () => setTurn(value => value + 1) };
}

function Problem({ kind, retry, texts = JOB_FAILURES }: { kind: Exclude<Outcome<never>["kind"], "ok">; retry?: () => void; texts?: typeof JOB_FAILURES }) {
  return <div role="alert" className="space-y-2 rounded-md border border-amber-400/60 p-3">
    <p>{texts[kind]}</p>
    {retry && (kind === "unavailable" || kind === "malformed") && <button type="button" className={button} onClick={retry}>Try again</button>}
  </div>;
}

const Time = ({ at }: { at: string }) => <time dateTime={at}>{at.slice(0, 19).replace("T", " ")} UTC</time>;

function JobTable({ projectId, label }: { projectId: string; label: string }) {
  const { answer, refresh } = useRead<JobList>(signal => readJobs(projectId, signal), projectId, () => false);
  if (!answer) return <p role="status">Reading jobs…</p>;
  if (answer.kind !== "ok") return <Problem kind={answer.kind} retry={refresh} />;
  const { jobs, total } = answer.data;
  if (!jobs.length) return <p>This project has no jobs.</p>;
  return <>
    <p>{total > jobs.length ? `The newest ${jobs.length} of ${total} jobs` : `${total} ${total === 1 ? "job" : "jobs"}`} in {label}</p>
    <ul className="divide-y divide-slate-700">
      {jobs.map(job => <li key={job.jobId} className="flex flex-wrap gap-x-4 gap-y-1 py-3">
        <Link className={link} href={href(projectId, job.jobId)}>{job.jobId}</Link>
        <span>{STATUS_TEXT[job.status].label}</span>
        <span className="text-slate-400">Submitted <Time at={job.submittedAt} /></span>
      </li>)}
    </ul>
    <button type="button" className={`${button} self-start`} onClick={refresh}>Refresh</button>
  </>;
}

/** Mounted only while it is open, so closing it ends the request and drops the figures. It reads again when the job changes. */
function MeasurementList({ projectId, job }: { projectId: string; job: JobRecord }) {
  const { answer, refresh } = useRead<AttemptMeasurements[]>(signal => readJobMeasurements(projectId, job.jobId, signal), `${projectId} ${job.jobId} ${job.revision}`, () => false);
  if (!answer) return <p role="status">Reading measurements…</p>;
  if (answer.kind !== "ok") return <Problem kind={answer.kind} retry={refresh} />;
  return <div className="space-y-5">
    <p>These records decide nothing. A shutdown seen here does not mean that the job stopped or that its result was accepted. The status above says that.</p>
    {!answer.data.length && <p>No attempt has started.</p>}
    {answer.data.map(row => <section key={row.attempt} aria-labelledby={`attempt-${row.attempt}`} className="space-y-2">
      <h4 id={`attempt-${row.attempt}`} className="font-semibold">Attempt {row.attempt}</h4>
      <p className="text-slate-400">Reserved <Time at={row.reservedAt} /></p>
      {!row.events.length ? <p>Nothing was recorded for this attempt.</p> : <>
        <ol className="divide-y divide-slate-700">
          {row.events.map(event => <li key={event.sequence} className="flex flex-wrap gap-x-4 py-2"><span>{event.text}</span><span className="text-slate-400">recorded <Time at={event.recordedAt} /></span></li>)}
        </ol>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="text-slate-400">Highest memory seen</dt><dd>{bytesText(row.peakBytes)}</dd>
          {row.processes.map((one, index) => <Fragment key={index}><dt className="text-slate-400">CPU of worker process {index + 1}</dt>
            <dd>{one.user === null && one.system === null ? MISSING : `User ${secondsText(one.user)}, system ${secondsText(one.system)}. This covers the whole life of the process, not only this attempt.`}</dd></Fragment>)}
          <dt className="text-slate-400">CPU of this attempt</dt><dd>{secondsText(row.cpuSeconds)}</dd>
          <dt className="text-slate-400">GPU</dt><dd>{MISSING}</dd>
          <dt className="text-slate-400">Cost</dt><dd>{costText(row.costMicros)}</dd>
        </dl>
      </>}
    </section>)}
    <button type="button" className={button} onClick={refresh}>Read measurements again</button>
  </div>;
}

function Measurements({ projectId, job }: { projectId: string; job: JobRecord }) {
  const [open, setOpen] = useState(false);
  return <section aria-labelledby="measurements-heading" className="space-y-3">
    <h3 id="measurements-heading" className="text-lg font-semibold">Measurements</h3>
    <button type="button" className={button} aria-expanded={open} aria-controls="measurements" onClick={() => setOpen(!open)}>{open ? "Hide measurements" : "Show measurements by attempt"}</button>
    <div id="measurements">{open && <MeasurementList projectId={projectId} job={job} />}</div>
  </section>;
}

function save(name: string, bytes: BlobPart) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" })), anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Mounted only while it is open, so closing it drops the file. */
function ResultFile({ projectId, jobId, receiptId }: { projectId: string; jobId: string; receiptId: string }) {
  const { answer, refresh } = useRead<JobResult>(signal => readJobResult(projectId, jobId, signal), `${projectId} ${jobId} ${receiptId}`, () => false);
  if (!answer) return <p role="status">Reading the result…</p>;
  if (answer.kind !== "ok") return <Problem kind={answer.kind} retry={refresh} texts={RESULT_FAILURES} />;
  const { bytes, sha256, text } = answer.data, start = resultStart(text);
  return <div className="space-y-3">
    <p role="status">The file matches its checksum, so it arrived as it was stored. That does not check the figures in it.</p>
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
      <dt className="text-slate-400">Size</dt><dd>{bytesText(bytes.byteLength)}</dd>
      <dt className="text-slate-400">SHA-256</dt><dd className="break-all font-mono text-sm">{sha256}</dd>
    </dl>
    <button type="button" className={button} onClick={() => save(`${jobId}-result.json`, bytes)}>Save the result file</button>
    {!start.whole && <p>The file is long, so only its start is shown. The saved file is complete.</p>}
    <pre tabIndex={0} role="region" aria-label="Result as stored" className={`max-h-96 overflow-y-auto whitespace-pre-wrap break-all rounded-md border border-slate-700 p-3 text-sm ${focus}`}>{start.text}</pre>
  </div>;
}

function Result({ projectId, jobId, receiptId }: { projectId: string; jobId: string; receiptId: string }) {
  const [open, setOpen] = useState(false);
  return <section aria-labelledby="result-heading" className="space-y-3">
    <h3 id="result-heading" className="text-lg font-semibold">Result</h3>
    <button type="button" className={button} aria-expanded={open} aria-controls="result" onClick={() => setOpen(!open)}>{open ? "Hide the result" : "Show the result"}</button>
    <div id="result">{open && <ResultFile projectId={projectId} jobId={jobId} receiptId={receiptId} />}</div>
  </section>;
}

function JobDetail({ projectId, jobId }: { projectId: string; jobId: string }) {
  const { answer, setAnswer, refresh } = useRead<JobRecord>(signal => readJob(projectId, jobId, signal), `${projectId} ${jobId}`, job => !isSettled(job));
  const [step, setStep] = useState<"idle" | "asking" | "sending">("idle");
  const [message, setMessage] = useState("");
  const outcome = useRef<HTMLParagraphElement>(null), ask = useRef<HTMLButtonElement>(null), confirm = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (step === "asking") confirm.current?.focus(); }, [step]);
  useEffect(() => { if (message) outcome.current?.focus(); }, [message]);

  async function stop() {
    setStep("sending");
    const result = await cancelJob(projectId, jobId, new AbortController().signal);
    if (!mounted.current) return;
    setStep("idle");
    setAnswer(result);
    setMessage(result.kind === "ok" ? cancelOutcome(result.data, result.answerLost) : "");
    if (result.kind === "ok") refresh();
  }

  if (!answer) return <p role="status">Reading the job…</p>;
  if (answer.kind !== "ok") return <Problem kind={answer.kind} retry={refresh} />;
  const job = answer.data, status = STATUS_TEXT[job.status];
  return <article aria-labelledby="job-heading" className="space-y-5">
    <h2 id="job-heading" className="break-all text-xl font-semibold">{job.jobId}</h2>
    <p role="status"><strong>{status.label}.</strong> {status.detail}</p>
    <p ref={outcome} tabIndex={-1} className={message ? "rounded-md border border-slate-500 p-3 focus:outline focus:outline-2 focus:outline-cyan-300" : "sr-only"}>{message}</p>
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
      <dt className="text-slate-400">Run</dt><dd className="break-all">{job.runId}</dd>
      <dt className="text-slate-400">Attempt</dt><dd>{job.attempt === 0 ? "None yet" : job.attempt} of at most {job.maxAttempts}</dd>
      <dt className="text-slate-400">Capacity</dt><dd>{capacityText(job)}</dd>
      <dt className="text-slate-400">Result</dt><dd className="break-all">{job.result.status === "accepted" ? `Accepted, receipt ${job.result.receiptId}`
        : job.result.status === "withheld" ? "Accepted. You need permission to read runs to see it." : "None"}</dd>
      <dt className="text-slate-400">Last change</dt><dd><Time at={job.updatedAt} /></dd>
    </dl>
    {job.canCancel && step === "idle" && <button ref={ask} type="button" className={button} onClick={() => { setMessage(""); setStep("asking"); }}>Stop this job</button>}
    {job.canCancel && step !== "idle" && <div role="group" aria-labelledby="stop-question" className="space-y-3 rounded-md border border-slate-500 p-3">
      <p id="stop-question">Stop {job.jobId}? Work in progress is lost. If it finishes first, its result stays.</p>
      <div className="flex flex-wrap gap-3">
        <button ref={confirm} type="button" className={button} aria-disabled={step === "sending"} onClick={() => { if (step === "asking") void stop(); }}>{step === "sending" ? "Asking for the stop…" : "Yes, stop it"}</button>
        {step === "asking" && <button type="button" className={button} onClick={() => { setStep("idle"); requestAnimationFrame(() => ask.current?.focus()); }}>Keep it running</button>}
      </div>
    </div>}
    {job.result.status === "accepted" && <Result key={job.result.receiptId} projectId={projectId} jobId={jobId} receiptId={job.result.receiptId} />}
    <section aria-labelledby="history-heading">
      <h3 id="history-heading" className="text-lg font-semibold">History</h3>
      <ol className="divide-y divide-slate-700">
        {job.history.map((event, index) => <li key={index} className="flex flex-wrap gap-x-4 py-2">
          <Time at={event.at} /><span>{eventText(event)}</span>{event.attempt > 0 && <span className="text-slate-400">attempt {event.attempt}</span>}
        </li>)}
      </ol>
    </section>
    <Measurements projectId={projectId} job={job} />
  </article>;
}

export function ProjectJobs() {
  const params = useSearchParams();
  const projects = params.getAll("project"), jobs = params.getAll("job");
  const only = projects.length === 1 && isId(projects[0]) ? projects[0] : null;
  const label = useProjectLabels(only === null ? null : [only]).label(only ?? "");
  if (!projects.length) return <ProjectChoice href={href} />;
  if (projects.length > 1 || jobs.length > 1 || !isId(projects[0]) || (jobs.length > 0 && !isId(jobs[0]))) return <Problem kind="invalid_identity" />;
  const [projectId] = projects, [jobId] = jobs;
  return jobId ? <>
    <p><Link className={link} href={href(projectId)}>All jobs in {label}</Link></p>
    <JobDetail key={`${projectId} ${jobId}`} projectId={projectId} jobId={jobId} />
  </> : <JobTable key={projectId} projectId={projectId} label={label} />;
}
