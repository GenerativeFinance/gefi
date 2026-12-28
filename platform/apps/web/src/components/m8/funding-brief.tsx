"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  BRIEF_FIELDS,
  EXAMPLE_BRIEF,
  FUNDING_PROJECT,
  INSTRUMENTS,
  SUBJECT_LABELS,
  TEXT_LIMIT,
  briefErrors,
  briefPayload,
  briefRows,
  briefSummary,
} from "@/lib/m8/funding-brief";
import { draftSignature } from "@/lib/m8/module-workflows";
import { useWorkspace } from "./workspace-provider";
import { Icon } from "./icon";
import { BoardStateNotice } from "./g09-board";
import { useBrowserOffline, usePageWasReloaded } from "./g09-client";
import type { BoardState } from "@/lib/m8/g09-decisions";

type Step = "edit" | "review" | "retained";
type Receipt = { signature: string; duplicate: boolean } | { limit: true };
const fieldId = (name: string) => `brief-${name}`;
const EMPTY: Record<string, string> = { instrument: "task_bounty", subject: "model" };

/** A retained payload back into form text: cents become dollars with two decimals. */
function payloadValues(payload: Readonly<Record<string, string>>) {
  const cents = Number(payload.amount);
  return { ...payload, amount: Number.isSafeInteger(cents) ? (cents / 100).toFixed(2) : "" };
}

/** Edit → review → retain for one funding brief (#110). Nothing leaves this tab. */
export function FundingBrief({ subject, briefId, demo, offlineState, lostState }: {
  /** G09-S10: a card can open the brief with the subject pre-chosen (for example a paper bot). */
  subject?: keyof typeof SUBJECT_LABELS;
  /** G09-S03 "Open brief": a retained brief to edit again, by its local draft ID. */
  briefId?: string;
  /** Labelled demo state chosen with `?state=brief.<key>` (after a refresh, offline). */
  demo?: BoardState | null;
  offlineState?: BoardState;
  /** G09-S02 "After a refresh": shown live when this document really was reloaded and the tab holds no brief. */
  lostState?: BoardState;
} = {}) {
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const briefs = moduleDrafts.filter((draft) => draft.kind === "funding" && draft.scope === FUNDING_PROJECT);
  const opened = briefId ? briefs.find((draft) => draft.id === briefId) : undefined;
  const offline = useBrowserOffline();
  const reloaded = usePageWasReloaded();
  const lost = demo?.key === "lost" ? demo : reloaded && !demo ? lostState : undefined;
  const notice = demo ?? (offline ? offlineState : undefined);
  const [values, setValues] = useState<Record<string, string>>(() =>
    opened ? payloadValues(opened.payload) : { ...EMPTY, ...(subject ? { subject } : {}) },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState<Step>("edit");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  // Where keyboard focus goes after the next render: a field, the error summary, the review or the receipt.
  const [focus, setFocus] = useState<string | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const target =
      focus === "summary" ? summary.current
      : focus === "review" ? reviewHeading.current
      : focus === "receipt" ? receiptRef.current
      : document.getElementById(fieldId(focus));
    target?.focus();
    setFocus(null);
  }, [focus]);

  const payload = briefPayload(values);
  const problems = BRIEF_FIELDS.filter((field) => errors[field.name]);
  const set = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = briefErrors(values);
    setErrors(found);
    setReceipt(null);
    if (Object.keys(found).length) return setFocus("summary");
    setStep("review");
    setFocus("review");
  }
  function edit(name: string) {
    setStep("edit");
    setFocus(name);
  }
  function retain() {
    const candidate = { kind: "funding" as const, scope: FUNDING_PROJECT, payload };
    const signature = draftSignature(candidate);
    const duplicate = moduleDrafts.some((draft) => draftSignature(draft) === signature);
    if (!duplicate && moduleDrafts.length >= 100) setReceipt({ limit: true });
    else {
      keepModuleDraft(candidate);
      setReceipt({ signature, duplicate });
    }
    setStep("retained");
    setFocus("receipt");
  }
  const retainedId =
    receipt && "signature" in receipt
      ? moduleDrafts.find((draft) => draftSignature(draft) === receipt.signature)?.id
      : undefined;
  const current = step === "edit" ? 1 : step === "review" ? 2 : 3;

  return (
    <section className="col" aria-labelledby="brief-title" style={{ gap: 16 }}>
      <div className="card col">
        <h2 className="b" id="brief-title" tabIndex={-1}>{FUNDING_PROJECT} · Atlas Runway Plan · funding brief</h2>
        <ol className="steps" aria-label="Funding brief steps" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {["Edit the brief", "Review it", "Retain the reviewed brief"].map((label, index) => (
            <li
              key={label}
              className={`stp${index + 1 < current ? " done" : index + 1 === current ? " on" : ""}`}
              aria-current={index + 1 === current ? "step" : undefined}
            >
              <b>{index + 1}</b>{label}
            </li>
          ))}
        </ol>
        <p className="sm mu">
          Describe a task bounty or research sponsorship for this project before anyone is asked to fund it:
          what is requested, who reviews the result and which rights it covers.
        </p>
        {opened && <p className="sm" data-testid="brief-opened">Opened {opened.id} from your requests. Edit it and retain it again; it stays in this tab.</p>}
        {briefId && !opened && <p className="sm" role="alert">Brief {briefId} is not in this tab. Briefs live in this tab only and a refresh clears them; nothing can be recovered from GeFi.</p>}
        {subject && !opened && <p className="sm" data-testid="brief-subject-context">New brief · subject: {SUBJECT_LABELS[subject].toLowerCase()}. Funding the work is not a stake in what it produces.</p>}
        {notice && notice.key !== "lost" && <BoardStateNotice state={notice} demo={!!demo} headingLevel={3} testId="brief-state" href={null} />}
        <div className="call sim">
          <Icon name="info" size={14} />
          <span className="sm">
            <b>Submitting, awarding and paying are unavailable.</b> This demo has no funding service or
            authorization for them, so a requested amount is never committed, available or paid money.
          </span>
        </div>
      </div>

      {step === "edit" && (
        <form noValidate className="card col" onSubmit={review} aria-labelledby="brief-edit">
          <h3 className="b" id="brief-edit">Edit the brief</h3>
          {problems.length > 0 && (
            <div ref={summary} tabIndex={-1} className="call bad col" role="alert" aria-labelledby="brief-problems" style={{ alignItems: "stretch" }}>
              <h4 id="brief-problems" className="b">
                {problems.length === 1 ? "1 problem to fix before review" : `${problems.length} problems to fix before review`}
              </h4>
              <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
                {problems.map((field) => (
                  <li key={field.name}>
                    <a
                      href={`#${fieldId(field.name)}`}
                      onClick={(event) => {
                        event.preventDefault();
                        setFocus(field.name);
                      }}
                    >
                      {field.label}: {errors[field.name]}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="xs mu">Everything else you entered is kept.</p>
            </div>
          )}
          {BRIEF_FIELDS.map((field) => {
            const id = fieldId(field.name);
            const error = errors[field.name];
            const describedBy = `${id}-hint${error ? ` ${id}-error` : ""}`;
            const common = {
              id,
              name: field.name,
              value: values[field.name] ?? "",
              "aria-invalid": !!error,
              "aria-describedby": describedBy,
              className: "btn",
            };
            return (
              <div className="col" key={field.name}>
                <label className="sm b" htmlFor={id}>{field.label}</label>
                <p className="xs mu" id={`${id}-hint`}>{field.hint}</p>
                {error && <p className="xs bad-t" id={`${id}-error`}>{error}</p>}
                {field.name === "instrument" || field.name === "subject" ? (
                  <select {...common} onChange={(event) => set(field.name, event.target.value)}>
                    {Object.entries(field.name === "instrument" ? INSTRUMENTS : SUBJECT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                ) : field.long ? (
                  <textarea
                    {...common}
                    className="btn resize-none"
                    style={{ height: 72 }}
                    maxLength={TEXT_LIMIT + 1}
                    onChange={(event) => set(field.name, event.target.value)}
                  />
                ) : (
                  <input
                    {...common}
                    inputMode={field.name === "amount" ? "decimal" : undefined}
                    maxLength={field.name === "amount" ? 20 : TEXT_LIMIT + 1}
                    onChange={(event) => set(field.name, event.target.value)}
                  />
                )}
              </div>
            );
          })}
          <div className="acts">
            <button className="btn p" type="submit">Review the brief</button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setValues({ ...EXAMPLE_BRIEF });
                setErrors({});
                setFocus("instrument");
              }}
            >
              Fill in the example brief
            </button>
          </div>
        </form>
      )}

      {step === "review" && (
        <section className="card col" aria-labelledby="brief-review">
          <h3 className="b" id="brief-review" ref={reviewHeading} tabIndex={-1}>
            Review the brief: {briefSummary(payload)}
          </h3>
          <dl className="kvs sm">
            {briefRows(payload).map((row) => (
              <div key={row.name} style={{ display: "contents" }}>
                <dt>{row.label}</dt>
                <dd>
                  <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{row.value}</span>{" "}
                  <button className="btn s" type="button" onClick={() => edit(row.name)} aria-label={`Change ${row.label.toLowerCase()}`}>
                    Change
                  </button>
                </dd>
              </div>
            ))}
          </dl>
          <BriefVisibility />
          <div className="acts">
            <button className="btn p" type="button" onClick={retain}>Retain this reviewed brief</button>
            <button className="btn" type="button" onClick={() => edit("instrument")}>Return to editing</button>
          </div>
        </section>
      )}

      {step === "retained" && receipt && (
        <div ref={receiptRef} tabIndex={-1} className="card col" role="status" aria-labelledby="brief-receipt">
          <h3 className="b" id="brief-receipt">
            {"limit" in receipt
              ? "Not retained: this tab already holds 100 drafts"
              : receipt.duplicate
                ? `Already retained as ${retainedId}`
                : `Retained as ${retainedId}`}
          </h3>
          <p className="sm">
            {"limit" in receipt
              ? "Export or finish the drafts you need, then refresh to clear them before retaining another brief."
              : receipt.duplicate
                ? `${briefSummary(payload)}: the same project, amount and content as ${retainedId}. No duplicate was added.`
                : `${briefSummary(payload)}, reviewed and kept in this tab. Nothing was submitted, awarded or paid.`}
          </p>
          <BriefVisibility />
          <div className="acts">
            {!("limit" in receipt) && <Link className="btn p" href="/funding/requests">Your requests and pledges</Link>}
            {!("limit" in receipt) && <Link className="btn" href="/funding/sponsored">Use it for an offer in a project</Link>}
            <button className="btn" type="button" onClick={() => edit("instrument")}>Edit this brief again</button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setValues(EMPTY);
                setErrors({});
                setReceipt(null);
                edit("instrument");
              }}
            >
              Start a new brief
            </button>
          </div>
        </div>
      )}

      <section className="card col" aria-labelledby="brief-kept">
        <h3 className="b" id="brief-kept">Retained briefs for {FUNDING_PROJECT}</h3>
        {lost && briefs.length === 0 ? (
          <BoardStateNotice state={lost} demo={!!demo} headingLevel={4} testId="brief-state" href="/funding#brief-title" />
        ) : briefs.length === 0 ? (
          <p className="sm mu">None yet. A brief appears here once you review and retain it.</p>
        ) : (
          <>
            <p className="sm mu">
              {briefs.length === 1 ? "1 brief" : `${briefs.length} briefs`} in this tab. Refreshing clears them.{" "}
              <Link href="/funding/requests">Your requests and pledges</Link>
            </p>
            {briefs.map((draft) => (
              <details key={draft.id}>
                <summary className="sm">{draft.id} · {briefSummary(draft.payload)}</summary>
                <dl className="kvs sm" style={{ marginTop: 8 }}>
                  {briefRows(draft.payload).map((row) => (
                    <div key={row.name} style={{ display: "contents" }}>
                      <dt>{row.label}</dt>
                      <dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ))}
          </>
        )}
      </section>
    </section>
  );
}

function BriefVisibility() {
  return (
    <div className="call inf">
      <Icon name="eye" size={14} />
      <span className="sm">
        <b>Who can see this brief:</b> only you, in this browser tab. It is kept in this tab&apos;s memory, is not
        sent to GeFi or shown to {FUNDING_PROJECT} members or the reviewer you named, and disappears when you
        refresh or close the tab.
      </span>
    </div>
  );
}
