"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { demoState, stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import {
  CLEARED_PREFERENCES, DOMAIN_OPTIONS, RUNTIME_OPTIONS, TASK_OPTIONS, YES_NO, activeRules, suggest, validatePreferences,
  type FieldError, type Preferences,
} from "@/lib/m8/marketplace-board";
import { clearPreferences, keepPreferences, useMarketplaceMemory } from "@/lib/m8/marketplace-memory";
import {
  BoardActions, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles, FieldErrors, boardStyles,
} from "./g07-board";

const HERE = "/marketplace/preferences";
const LIVE = ["none", "local", "cleared"];
const LABELS: Record<string, string> = {
  pname: "Name for this set", ptask: "Task I am working on", pdomain: "Business area", prun: "Runtime",
  pproj: "Use my current project (PRJ-014) as a signal",
};

/**
 * G07-S06 · Suggestion preferences. Four choices, kept in this browser tab only. There is no
 * preference service, so "Saved to account", "Save failed" and "Changed elsewhere" are demo states.
 */
export function SuggestionPreferences({ screen, defs, requested }: { screen: BoardScreen; defs: readonly Definition[]; requested: string }) {
  const memory = useMarketplaceMemory();
  const [form, setForm] = useState<Preferences>(memory.preferences ?? CLEARED_PREFERENCES);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const summary = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const demo = demoState(screen, requested, LIVE);
  const kept = memory.preferences;
  const liveKey = kept ? "local" : memory.cleared ? "cleared" : "none";
  const live = stateOf(screen, liveKey);
  const rules = kept ? activeRules(kept) : [];
  const liveState = kept
    ? {
      ...live,
      text: `“${kept.name}”: task ${kept.task}, business area ${kept.domain}, ${kept.runtime.toLowerCase()}, current project ${kept.project === "Yes" ? "on" : "off"}. ${rules.length} ${rules.length === 1 ? "rule is" : "rules are"} active${rules.length ? ` (${rules.join(", ")})` : ""}. A full refresh clears them. No acknowledgement is shown because nothing was sent.`,
    }
    : live;

  const set = (key: keyof Preferences) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const errorFor = (field: string) => errors.find((e) => e.field === field);

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = validatePreferences(form);
    setErrors(found);
    if (found.length) {
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    keepPreferences({ ...form, name: form.name.trim() });
  }

  function clear() {
    clearPreferences();
    setForm(CLEARED_PREFERENCES);
    setErrors([]);
    nameInput.current?.focus();
  }

  const select = (id: string, key: keyof Preferences, options: readonly string[]) => (
    <label className={boardStyles.field} htmlFor={id}>
      {LABELS[id]}
      <select id={id} className="btn" value={form[key]} onChange={set(key)} disabled={demo?.key === "conflict"}
        aria-invalid={!!errorFor(id)} aria-describedby={errorFor(id) ? `${id}-error` : undefined}>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
      {errorFor(id) && <p id={`${id}-error`} className={boardStyles.fieldError}>{errorFor(id)!.message}</p>}
    </label>
  );

  const preview = suggest(kept ?? form);

  return (
    <div className="col">
      <BoardNav current="prefs" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? (kept ? `Your preferences · current project PRJ-014 Atlas Runway Plan · kept in this browser tab · ${rules.length} rules active` : screen.ctx)} />
      {demo ? <BoardStateBanner state={demo} demo here={HERE} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={liveKey === "local"
            ? <Link className="btn p" href="/marketplace?view=for-you">See suggestions</Link>
            : <Link className="btn p" href="/marketplace">{liveKey === "cleared" ? "Browse all models" : "Browse without preferences"}</Link>} />
      )}
      <BoardTiles kv={demo?.kv ?? screen.kv ?? []} />
      <form className="card col" onSubmit={submit} noValidate aria-describedby="prefs-hint">
        <p id="prefs-hint" className="sm">{screen.formHint}</p>
        <FieldErrors errors={errors} labels={LABELS} refProp={summary} />
        <label className={boardStyles.field} htmlFor="pname">
          {LABELS.pname}
          <input id="pname" ref={nameInput} className="btn" value={form.name} onChange={set("name")} maxLength={60} autoComplete="off"
            aria-invalid={!!errorFor("pname")} aria-describedby={`pname-hint${errorFor("pname") ? " pname-error" : ""}`} />
          <span id="pname-hint" className="xs mu">2 to 40 characters, starting and ending with a letter or digit, for example “Runway planning”.</span>
          {errorFor("pname") && <p id="pname-error" className={boardStyles.fieldError}>{errorFor("pname")!.message}</p>}
        </label>
        {select("ptask", "task", TASK_OPTIONS)}
        {select("pdomain", "domain", DOMAIN_OPTIONS)}
        {select("prun", "runtime", RUNTIME_OPTIONS)}
        {select("pproj", "project", YES_NO)}
        <div className={boardStyles.actions}>
          <button type="submit" className="btn p">{screen.submit}</button>
          {kept && <button type="button" className="btn" onClick={clear}>Clear preferences</button>}
        </div>
        {kept && !demo && <p role="status" className="sm" data-testid="prefs-kept">{screen.saved}</p>}
      </form>
      {screen.tables?.map((t) => <BoardTable key={t.title} label={t.title} cols={t.cols} rows={t.rows} minW={t.minW} />)}
      <p className="sm mu" data-testid="prefs-preview">
        With {kept ? "the kept" : "these"} choices: {preview.rulesActive} of 3 rules active, {preview.suggested.length} of 6 models would be suggested.
        Ratings, popularity, price, your datasets and your results are never used.
      </p>
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={HERE} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
