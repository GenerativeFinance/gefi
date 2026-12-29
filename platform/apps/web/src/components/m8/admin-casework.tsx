"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ACTION_RULES,
  ACTORS,
  HIDE_REASONS,
  OUTCOME_LABEL,
  PERMISSION_LABEL,
  QUEUE_INFO,
  STATUS_LABEL,
  SECURITY_CASE_ID,
  SUPPORT_CASE_ID,
  SUPPORT_TAB_KEY,
  act,
  availableActions,
  casesIn,
  lastFor,
  readSupportTab,
  saveSupportTab,
  startCasework,
  type ActionType,
  type AdminCase,
  type CaseworkState,
  type CaseSelection,
  type Queue,
} from "@/lib/m8/admin-casework";
import { readerHasFocus, useCameWithPage } from "./focus-on-mount";
import { Icon } from "./icon";
import styles from "./admin-casework.module.css";

const QUEUES: Queue[] = ["moderation", "security", "support"];

/** #112: separate moderation, security and support queues with scoped, permission-checked prototype actions. */
export function AdminCasework({ selection }: { selection: CaseSelection }) {
  const [state, setState] = useState<CaseworkState>(startCasework);
  const [actor, setActor] = useState("kenji");
  const [reason, setReason] = useState("");
  const [ready, setReady] = useState(false);
  const [restarted, setRestarted] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const openSupportLink = useRef<HTMLAnchorElement>(null);
  const openSecurityLink = useRef<HTMLAnchorElement>(null);
  const previousSelection = useRef(selection);
  // A page opened by a link to a case moves focus to that case, unless the reader is on a control by then: moving it would
  // also lose the key they are pressing.
  const opening = useRef(useCameWithPage());
  // Counter, not a boolean: focus must move after every action even when two land in one render.
  const [focus, setFocus] = useState<{ caseId: string; tick: number }>({ caseId: "", tick: 0 });
  const results = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(SUPPORT_TAB_KEY); } catch { /* Storage can be disabled. */ }
    const restored = readSupportTab(raw);
    setState(restored.state);
    setActor(restored.actorId);
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(SUPPORT_TAB_KEY, saveSupportTab(state, actor)); } catch { /* The view can still be used locally. */ }
  }, [state, actor, ready]);
  useEffect(() => {
    if (!ready) return;
    const from = previousSelection.current, leave = opening.current && readerHasFocus();
    previousSelection.current = selection;
    opening.current = false;
    if (leave) return;
    if (selection !== "queues") heading.current?.focus();
    else if (from === "security" || window.location.hash === "#ac-open-security") openSecurityLink.current?.focus();
    else if (from !== "queues" || window.location.hash === "#ac-open-support") openSupportLink.current?.focus();
  }, [ready, selection]);
  useEffect(() => {
    if (focus.tick) results.current[focus.caseId]?.focus();
  }, [focus]);

  function run(caseId: string, type: ActionType) {
    if (!ready) return;
    setState((s) => act(s, actor, caseId, { type, reason: type === "hide" ? reason : undefined }));
    setFocus((f) => ({ caseId, tick: f.tick + 1 }));
  }
  const current = ACTORS.find((a) => a.id === actor)!;
  const canReadSupport = current.permissions.includes("handle_support");
  const canReadSecurity = current.permissions.includes("handle_security");
  const canReadDetail = selection === "support" ? canReadSupport : selection === "security" ? canReadSecurity : false;
  const title = selection === "queues" ? "Casework prototype · moderation, security and support"
    : selection === "support" ? `Support case ${SUPPORT_CASE_ID}`
      : selection === "security" ? `Security case ${SECURITY_CASE_ID}` : "Case unavailable";
  const renderCase = (c: AdminCase, detail = false) => (
    <CaseCard key={c.id} c={c} state={state} reason={reason} setReason={setReason} run={run}
      detail={detail}
      opener={!detail && (c.id === SUPPORT_CASE_ID ? (
        <Link className="btn s" ref={openSupportLink} id="ac-open-support" scroll={false} href={`/admin?case=${SUPPORT_CASE_ID}`}>
          Open support case {SUPPORT_CASE_ID}
        </Link>
      ) : c.id === SECURITY_CASE_ID ? (
        <Link className="btn s" ref={openSecurityLink} id="ac-open-security" scroll={false} href={`/admin?case=${SECURITY_CASE_ID}`}>
          Open security case {SECURITY_CASE_ID}
        </Link>
      ) : null)}
      resultRef={(el) => { results.current[c.id] = el; }}
    />
  );

  return (
    <section className="card col" aria-labelledby="ac-title" data-testid="admin-casework" style={{ gap: 14 }}>
      <h2 className="b" id="ac-title" tabIndex={-1} ref={heading}>{title}</h2>
      {selection !== "queues" && (
        <div><Link className="btn s" scroll={false} href={selection === "security" ? "/admin#ac-open-security" : "/admin#ac-open-support"}>Back to case queues</Link></div>
      )}
      <div className="call sim">
        <Icon name="info" size={14} />
        <span className="sm">
          <b>Simulation in this tab.</b> “Act as” chooses a demo perspective for these sample cases. It is not your
          access: your effective grants are only in the read-only panel above. The demo perspective and any completed
          response to {SUPPORT_CASE_ID} and completed {SECURITY_CASE_ID} steps are kept for this tab when browser storage is available. Refreshing resets the
          other cases and simulated directory. No account, grant, post, notice or deletion is written.
        </span>
      </div>
      <div className={styles.controls}>
        <div className="col">
          <label className="sm b" htmlFor="ac-actor">Act as (demo perspective)</label>
          <select id="ac-actor" className="btn" disabled={!ready} value={actor} aria-describedby="ac-actor-hint" onChange={(e) => setActor(e.target.value)}>
            {ACTORS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <p className="xs mu" id="ac-actor-hint" data-testid="actor-permissions">
            {current.detail} Permissions:{" "}
            {current.permissions.length ? current.permissions.map((p) => PERMISSION_LABEL[p]).join(", ") : "none"}.
          </p>
        </div>
        {(selection === "queues" || (selection !== "unavailable" && ready && canReadDetail)) && <div className="col">
          <span className="sm b" id="ac-dir">Account directory (simulated)</span>
          <label className="sm row" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={!state.directoryAvailable}
              aria-describedby="ac-dir"
              onChange={(e) => setState((s) => ({ ...s, directoryAvailable: !e.target.checked }))}
            />
            Simulate the directory being unavailable
          </label>
          <p className="xs mu">Actions that read account state fail and offer a retry while this is on.</p>
        </div>}
      </div>
      {selection === "unavailable" && <p role="status">This link does not identify an available case detail. Return to the case queues to choose it.</p>}
      {selection === "support" && (
        !ready ? <p role="status">Loading this tab’s sample case…</p> :
          canReadSupport ? renderCase(state.cases[SUPPORT_CASE_ID], true) :
            <p role="status">Case restricted for this demo perspective. Choose a perspective with support permission or return to the case queues.</p>
      )}
      {selection === "security" && (
        !ready ? <p role="status">Loading this tab’s sample case…</p> :
          canReadSecurity ? renderCase(state.cases[SECURITY_CASE_ID], true) :
            <p role="status">Case restricted for this demo perspective. {current.name} does not have “{PERMISSION_LABEL.handle_security}”, so no resources, timeline or actions are shown. Choose a perspective with security permission or return to the case queues.</p>
      )}
      {selection === "queues" && QUEUES.map((q) => (
        <section key={q} className="col" aria-labelledby={`ac-q-${q}`} data-testid={`queue-${q}`} style={{ gap: 10 }}>
          <h3 className="b" id={`ac-q-${q}`}>{QUEUE_INFO[q].title}</h3>
          <p className="sm mu">
            {QUEUE_INFO[q].summary}
            {q === "moderation" && (
              <> For model approval, <Link href="/reviews/record">open a submitted model review</Link>.
                For the practice dataset-rights decision, open <Link href="/governance">Governance</Link>.</>
            )}
          </p>
          <div className={styles.cases}>
            {casesIn(state, q).map((c) => renderCase(c))}
          </div>
        </section>
      ))}
      {selection === "queues" && <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={() => { setState(startCasework()); setReason(""); setRestarted((n) => n + 1); }}>
        Restart all sample cases
      </button>}
      {selection === "queues" && <p role="status" className="sm">{restarted > 0 && state.log.length === 0 && <span key={restarted}>All sample cases are back at their start, and the simulation log is empty.</span>}</p>}
      {selection === "queues" && state.log.length > 0 && (
        <details>
          <summary className="sm">Simulation log · {state.log.length} {state.log.length === 1 ? "step" : "steps"}</summary>
          <ol className="sm" data-testid="casework-log" style={{ paddingLeft: 18 }}>
            {state.log.map((e) => (
              <li key={e.seq}>{e.caseId} · {e.actor} · {ACTION_RULES[e.action].label} · {OUTCOME_LABEL[e.outcome]}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function CaseCard({
  c,
  state,
  reason,
  setReason,
  run,
  detail,
  opener,
  resultRef,
}: {
  c: AdminCase;
  state: CaseworkState;
  reason: string;
  setReason: (r: string) => void;
  run: (caseId: string, type: ActionType) => void;
  detail: boolean;
  opener: React.ReactNode;
  resultRef: (el: HTMLDivElement | null) => void;
}) {
  const actions = availableActions(c);
  const last = lastFor(state, c.id);
  const head = `ac-${c.id}`;
  const Heading = detail ? "h3" : "h4";
  return (
    <article className={`card col ${styles.case}`} aria-labelledby={head} data-testid={`case-${c.id}`} style={{ gap: 8 }}>
      <div className="ch">
        <Heading className="b" id={head}>{c.id} · {c.title}</Heading>
        <span className={`chip${c.priority === "High" ? " or" : ""}`}>{c.priority}</span>
      </div>
      <p className="sm" data-testid={`status-${c.id}`}><b>Status:</b> {STATUS_LABEL[c.status]}</p>
      {opener && <div>{opener}</div>}
      <dl className="kvs sm">
        <dt>Resources</dt>
        <dd>
          <ul className={styles.plain}>
            {c.resources.map((r) => (
              <li key={r.id}>
                <span className="mono">{r.id}</span> · {r.href ? <Link href={r.href}>{r.label}</Link> : r.label}
              </li>
            ))}
          </ul>
        </dd>
        <dt>Evidence</dt><dd>{c.evidence.join(" · ")}</dd>
        <dt>Scope</dt><dd>{c.scope}</dd>
        {actions.length > 0 && (
          <>
            <dt>Needs</dt>
            <dd>
              {actions
                .map((a) => `${ACTION_RULES[a].label}: ${ACTION_RULES[a].needs === "author" ? "the post author" : PERMISSION_LABEL[ACTION_RULES[a].needs as keyof typeof PERMISSION_LABEL]}${ACTION_RULES[a].planned ? " (planned, unavailable)" : ""}`)
                .join(" · ")}
            </dd>
          </>
        )}
      </dl>
      <details open={detail || undefined}>
        <summary className="sm">Timeline · {c.timeline.length} {c.timeline.length === 1 ? "entry" : "entries"}</summary>
        <ol className="sm" style={{ paddingLeft: 18 }} data-testid={`timeline-${c.id}`}>
          {c.timeline.map((t, i) => <li key={i}><span className="mu">{t.at}</span> · {t.text}</li>)}
        </ol>
      </details>
      <ModerationDecisionDetails c={c} />
      {actions.includes("hide") && (
        <div className="col">
          <label className="sm b" htmlFor={`ac-reason-${c.id}`}>Reason shown to the author</label>
          <select id={`ac-reason-${c.id}`} className="btn" value={reason} onChange={(e) => setReason(e.target.value)}>
            {HIDE_REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
      )}
      {actions.length > 0 ? (
        <div className="acts" role="group" aria-label={`Actions for ${c.id}`}>
          {actions.map((a) => (
            <button key={a} type="button" className="btn s" onClick={() => run(c.id, a)}>{ACTION_RULES[a].label}</button>
          ))}
        </div>
      ) : (
        <p className="sm mu">No further action applies to this case.</p>
      )}
      <div
        ref={resultRef}
        tabIndex={-1}
        role="status"
        className={`call ${last && last.outcome !== "done" ? "bad" : "inf"}`}
        data-testid={`result-${c.id}`}
        data-outcome={last?.outcome ?? "none"}
      >
        <span className="sm">{last ? `${OUTCOME_LABEL[last.outcome]} · ${last.actor}: ${last.message}` : "No action yet."}</span>
      </div>
      {last?.outcome === "service_unavailable" && (
        <button type="button" className="btn s" style={{ alignSelf: "flex-start" }} onClick={() => run(c.id, last.action)}>
          Retry: {ACTION_RULES[last.action].label}
        </button>
      )}
    </article>
  );
}

function ModerationDecisionDetails({ c }: { c: AdminCase }) {
  const decision = c.moderationDecision;
  if (!decision) return null;
  return (
    <dl className="kvs sm" aria-label="Original moderation decision" data-testid={`moderation-decision-${c.id}`}>
      <dt>Original decision</dt>
      <dd><code id={`decision-${decision.id}`} tabIndex={-1}>{decision.id}</code> · hide public post <code>{decision.resourceId}</code></dd>
      <dt>Moderator and reason</dt>
      <dd>{ACTORS.find(actor => actor.id === decision.moderatorId)?.name ?? decision.moderatorId} · {decision.reason}</dd>
      {c.appealOf && (
        <>
          <dt>{c.status === "appealed" ? "Pending appeal" : "Reviewed appeal"}</dt>
          <dd><a href={`#decision-${c.appealOf}`}>Original decision {c.appealOf}</a> · {decision.resourceId}</dd>
        </>
      )}
    </dl>
  );
}
