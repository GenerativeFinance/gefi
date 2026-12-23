"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { demoState, g07Href, stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import {
  EMPTY_REQUEST, REQUEST_PROJECTS, USE_OPTIONS, requestRefusal, requestSignature, validateRequest, type FieldError, type RequestForm,
} from "@/lib/m8/marketplace-board";
import { MODELS } from "@/lib/m8/model-workspace";
import { newListingUseRestriction } from "@/lib/m8/listing-publication";
import { keepRequest, useMarketplaceMemory } from "@/lib/m8/marketplace-memory";
import { useWorkspace } from "./workspace-provider";
import {
  BoardActions, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles, FieldErrors, boardStyles,
} from "./g07-board";

const LIVE = ["start", "refused", "draft", "withdrawn"];
const LABELS: Record<string, string> = { ruse: "Intended use", rproj: "Project", rdays: "Period in days", rnote: "Note to the publisher" };
const SEND_REASON = "No entitlement service exists, so a request cannot be sent to the publisher. What you keep stays in this browser tab; nothing is queued.";

/**
 * G07-S08 · Request an entitlement. The form states version, project, purpose and period before
 * anything is kept. Keeping is browser memory only; sending needs an entitlement service that
 * does not exist, so "Send to the publisher" is inert and Requested is a demo state.
 */
export function EntitlementRequest({ screen, defs, requested, modelId }: {
  screen: BoardScreen; defs: readonly Definition[]; requested: string; modelId: string;
}) {
  const { marketplacePublication } = useWorkspace();
  const memory = useMarketplaceMemory();
  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0];
  const here = `/marketplace/entitlements/request?model=${model.id}&version=${model.version}`;
  const [form, setForm] = useState<RequestForm>(EMPTY_REQUEST);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [receipt, setReceipt] = useState<string | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const demo = demoState(screen, requested, LIVE);
  const refusal = requestRefusal(model.id);
  const withdrawn = newListingUseRestriction(marketplacePublication, model.id, model.version);
  const kept = memory.requests.find((r) => r.modelId === model.id);
  const liveKey = withdrawn ? "withdrawn" : refusal ? "refused" : kept ? "draft" : "start";
  const blocked = liveKey === "withdrawn" || liveKey === "refused" || demo?.key === "denied" || demo?.key === "withdrawn";
  const base = stateOf(screen, liveKey);
  const liveState = liveKey === "refused" ? { ...base, title: `Refused: this workspace already used a demo entitlement for ${model.id}`, text: `${refusal} Your request stays as you wrote it and no entitlement changes.` }
    : liveKey === "draft" ? { ...base, text: `Intended use: ${kept!.form.use} (draft). Project ${kept!.form.project}, ${kept!.form.days} days. Rights: unreviewed; no grant. Price: unavailable; no approved price. It has no request ID because it was not sent. No entitlement, charge, order or message was created. A full refresh clears it.` }
      : liveKey === "withdrawn" ? { ...base, text: `${withdrawn}` }
        : base;
  const kv = demo?.kv ?? [
    ["Model version", `${model.id} v${model.version}`],
    ["Price", "Unavailable · nothing can be charged"],
    ...(refusal ? [["Earlier entitlement", "ENT-DEMO-0012 · ended 30 Nov 2026"] as const] : [
      ["Would grant", `Research use for ${/^([1-9]|1[0-4])$/.test(form.days) ? form.days : "14"} days`] as const,
      ["Would not grant", "Paper orders, live trading, any money movement"] as const,
    ]),
    ["Decided by", `The publisher (${model.owner})`],
    ["Sent so far", kept ? "Nothing · draft kept in this tab" : "Nothing"],
  ];

  const set = (key: keyof RequestForm) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const errorFor = (field: string) => errors.find((e) => e.field === field);
  const describe = (field: string, hint?: string) => [hint, errorFor(field) ? `${field}-error` : null, blocked ? "request-blocked" : null].filter(Boolean).join(" ") || undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked) return;
    const found = validateRequest(form);
    setErrors(found);
    if (found.length) {
      setReceipt(null);
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    const result = keepRequest({ signature: requestSignature(model.id, model.version, form), modelId: model.id, version: model.version, form });
    setReceipt(result.duplicate
      ? "This request is already kept in this browser tab; no duplicate was added. Nothing was sent."
      : screen.saved ?? "");
  }

  return (
    <div className="col">
      <BoardNav current="entitlements" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? `${model.id} v${model.version} · ${model.name} · publisher ${model.owner} · project PRJ-014 · demo date 7 Dec 2026 · ${kept ? "draft in this browser tab · not sent" : "request not started"}`} />
      {demo ? <BoardStateBanner state={demo} demo here={here} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={liveKey === "refused" ? <Link className="btn p" href="/marketplace/developers/kenji-mori">Open {model.owner}’s profile</Link>
            : liveKey === "withdrawn" ? <Link className="btn p" href="/marketplace">Back to the catalogue</Link>
              : liveKey === "draft" ? (
                <>
                  <button type="button" className="btn p" aria-disabled="true" aria-describedby="send-reason" onClick={(e) => e.preventDefault()}>Send to the publisher</button>
                  <span id="send-reason" className="xs mu">{SEND_REASON}</span>
                </>
              ) : <Link className="btn p" href={g07Href("detail")}>Back to the model</Link>} />
      )}
      <BoardTiles kv={kv} />
      <form className="card col" onSubmit={submit} noValidate aria-describedby="request-hint">
        <h2 className="b sm">Request for {model.name} v{model.version}</h2>
        <p id="request-hint" className="sm">{screen.formHint} Price: Unavailable.</p>
        <FieldErrors errors={errors} labels={LABELS} refProp={summary} />
        <label className={boardStyles.field} htmlFor="ruse">
          {LABELS.ruse}
          <select id="ruse" className="btn" value={form.use} onChange={set("use")} aria-invalid={!!errorFor("ruse")} aria-describedby={describe("ruse")}>
            <option value="">Choose…</option>
            {USE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {errorFor("ruse") && <p id="ruse-error" className={boardStyles.fieldError}>{errorFor("ruse")!.message}</p>}
        </label>
        <label className={boardStyles.field} htmlFor="rproj">
          {LABELS.rproj}
          <select id="rproj" className="btn" value={form.project} onChange={set("project")} aria-invalid={!!errorFor("rproj")} aria-describedby={describe("rproj")}>
            <option value="">Choose…</option>
            {REQUEST_PROJECTS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {errorFor("rproj") && <p id="rproj-error" className={boardStyles.fieldError}>{errorFor("rproj")!.message}</p>}
        </label>
        <label className={boardStyles.field} htmlFor="rdays">
          {LABELS.rdays}
          <input id="rdays" className="btn" inputMode="numeric" value={form.days} onChange={set("days")} autoComplete="off"
            aria-invalid={!!errorFor("rdays")} aria-describedby={describe("rdays", "rdays-hint")} />
          <span id="rdays-hint" className="xs mu">A whole number of days from 1 to 14. A demo trial lasts at most 14 days.</span>
          {errorFor("rdays") && <p id="rdays-error" className={boardStyles.fieldError}>{errorFor("rdays")!.message}</p>}
        </label>
        <label className={boardStyles.field} htmlFor="rnote">
          {LABELS.rnote}
          <textarea id="rnote" className="btn" value={form.note} onChange={set("note")} maxLength={400}
            aria-invalid={!!errorFor("rnote")} aria-describedby={describe("rnote", "rnote-hint")} />
          <span id="rnote-hint" className="xs mu">10 to 280 characters, saying what you will use the model for. {form.note.length} of 280.</span>
          {errorFor("rnote") && <p id="rnote-error" className={boardStyles.fieldError}>{errorFor("rnote")!.message}</p>}
        </label>
        <div className={boardStyles.actions}>
          <button type="submit" className="btn p" aria-disabled={blocked || undefined} aria-describedby={blocked ? "request-blocked" : undefined}>{screen.submit}</button>
        </div>
        {blocked && <p id="request-blocked" className="sm">{demo?.key === "denied" ? demo.title : liveState.title}. Nothing can be kept or sent for this version.</p>}
        <p role="status" className="sm" data-testid="request-receipt">{receipt}</p>
      </form>
      {screen.tables?.map((t) => <BoardTable key={t.title} label={t.title} cols={t.cols} rows={t.rows} minW={t.minW} />)}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={here} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
