"use client";
import { useEffect, useRef, useState } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import {
  historicalErrorText,
  historicalResponse,
  interpretReplay,
  readReplay,
  replayErrorText,
  requestReplay,
  type Historical,
  type ReplayMode,
  type ReplayView,
} from "@/lib/m8/cash-replay";

type HistoricalState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "loaded"; data: Historical; matches: boolean }
  | { state: "error"; title: string; detail: string };

type ReplayState =
  | { phase: "idle" }
  | { phase: "requesting"; mode: ReplayMode; key: string }
  | { phase: "polling"; mode: ReplayMode; key: string; view: ReplayView; checks: number }
  | { phase: "done"; mode: ReplayMode; key: string; view: ReplayView }
  | { phase: "error"; mode: ReplayMode; key: string; status: number; error: string };

const MODE_LABEL: Record<ReplayMode, string> = {
  exact_replay: "Replay exactly",
  approximate_rerun: "Re-run with the current engine",
};
const POLL_MS = 1000;
const MAX_CHECKS = 20;
const short = (hex: string | null | undefined) => (hex ? `${hex.slice(0, 12)}…` : "none");

/** #82: reopen the stored evidence for a run, or ask the owner to execute it again, without overstating the result. */
export function CashReplayPanel({ runId, receiptSha }: { runId: string; receiptSha: string }) {
  const [historical, setHistorical] = useState<HistoricalState>({ state: "idle" });
  const [replay, setReplay] = useState<ReplayState>({ phase: "idle" });
  const [focusTick, setFocusTick] = useState(0);
  const historyResult = useRef<HTMLDivElement>(null);
  const replayResult = useRef<HTMLDivElement>(null);
  const live = useRef(runId);
  const focusTarget = useRef<"history" | "replay">("replay");

  useEffect(() => {
    live.current = runId;
    setHistorical({ state: "idle" });
    setReplay({ phase: "idle" });
  }, [runId]);
  useEffect(() => {
    if (!focusTick) return;
    (focusTarget.current === "history" ? historyResult : replayResult).current?.focus();
  }, [focusTick]);
  const settle = (target: "history" | "replay") => {
    focusTarget.current = target;
    setFocusTick((n) => n + 1);
  };

  async function readHistorical() {
    setHistorical({ state: "loading" });
    const result = await cashCall(`/v1/financial/cash-runs/${encodeURIComponent(runId)}/historical`, historicalResponse);
    if (live.current !== runId) return;
    if (!result.ok) {
      setHistorical({ state: "error", ...historicalErrorText(result.status, result.error) });
    } else {
      setHistorical({ state: "loaded", data: result.data, matches: result.data.output.artifact.sha256 === receiptSha });
    }
    settle("history");
  }

  async function poll(mode: ReplayMode, key: string, view: ReplayView, checks: number) {
    let current = view;
    let count = checks;
    while (current.completedAt === null && count < MAX_CHECKS) {
      setReplay({ phase: "polling", mode, key, view: current, checks: count });
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (live.current !== runId) return;
      const next = await readReplay(runId, current.replay.requestAttemptId);
      if (live.current !== runId) return;
      count++;
      if (!next.ok) {
        setReplay({ phase: "error", mode, key, status: next.status, error: next.error });
        return settle("replay");
      }
      current = next.view;
    }
    setReplay(current.completedAt === null ? { phase: "polling", mode, key, view: current, checks: count } : { phase: "done", mode, key, view: current });
    settle("replay");
  }

  async function start(mode: ReplayMode, key: string) {
    setReplay({ phase: "requesting", mode, key });
    const result = await requestReplay(runId, mode, key);
    if (live.current !== runId) return;
    if (!result.ok) {
      setReplay({ phase: "error", mode, key, status: result.status, error: result.error });
      return settle("replay");
    }
    if (result.view.completedAt === null) return poll(mode, key, result.view, 0);
    setReplay({ phase: "done", mode, key, view: result.view });
    settle("replay");
  }

  const busy = replay.phase === "requesting" || (replay.phase === "polling" && replay.checks < MAX_CHECKS);
  const outcome = replay.phase === "done" || replay.phase === "polling" ? interpretReplay(replay.view, receiptSha) : null;
  const errorText = replay.phase === "error" ? replayErrorText(replay.status, replay.error) : null;
  const tone = outcome?.kind === "reproduced" ? "ok" : outcome?.kind === "rerun_recorded" || outcome?.kind === "in_progress" ? "inf" : "bad";

  return (
    <section className="card col" aria-labelledby="replay-heading" data-testid="replay-panel" style={{ minWidth: 0 }}>
      <h2 className="b" id="replay-heading">7 · Can this result be reproduced?</h2>
      <p className="sm">
        Reading the stored evidence computes nothing. A replay asks the owner to execute this run again and compares the
        output digest with the original receipt. A match shows identical computation only; it does not establish that
        the inputs or the result are financially correct.
      </p>

      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="btn s" disabled={historical.state === "loading"} onClick={() => void readHistorical()}>
          {historical.state === "loading" ? "Reading stored evidence…" : "Read stored evidence"}
        </button>
      </div>
      {(historical.state === "loaded" || historical.state === "error") && (
        <div ref={historyResult} tabIndex={-1} role="status" data-testid="replay-historical"
          className={`call ${historical.state === "loaded" && historical.matches ? "inf" : "bad"}`} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          {historical.state === "error" ? (
            <span className="sm"><b>{historical.title}.</b> {historical.detail}</span>
          ) : (
            <span className="sm">
              <b>{historical.matches ? "Stored evidence matches this result · retrieval only, nothing executed" : "Stored evidence does not match the opened result"}</b>
              <br />
              Receipt <code>{historical.data.output.id}</code> · output digest <code data-testid="historical-digest">{historical.data.output.artifact.sha256}</code> ·
              engine <code>{historical.data.engine.id}</code> ({short(historical.data.engine.sha256)}) · source revision <code>{historical.data.sourceRevision}</code>.
            </span>
          )}
        </div>
      )}

      <div className="row" role="group" aria-label="Ask the owner to execute again" style={{ flexWrap: "wrap", gap: 8 }}>
        {(["exact_replay", "approximate_rerun"] as const).map((mode) => (
          <button key={mode} type="button" className={`btn s${mode === "exact_replay" ? " p" : ""}`} disabled={busy}
            onClick={() => void start(mode, crypto.randomUUID())}>
            {MODE_LABEL[mode]}
          </button>
        ))}
      </div>
      <p className="xs mu">
        An exact replay must use the original engine, source revision and environment; otherwise the owner blocks it.
        A re-run records a new attempt and makes no reproduction claim.
      </p>

      {replay.phase === "requesting" && <p className="sm" role="status">Asking the owner to {replay.mode === "exact_replay" ? "replay" : "re-run"} run {runId}…</p>}
      {(outcome || errorText) && (
        <div ref={replayResult} tabIndex={-1} role="status" data-testid="replay-result"
          data-outcome={outcome?.kind ?? "error"} className={`call ${errorText ? "bad" : tone}`} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <span className="sm">
            <b>{outcome?.title ?? errorText?.title}</b>
            <br />
            {outcome?.detail ?? errorText?.detail}
            {(replay.phase === "done" || replay.phase === "polling") && (
              <>
                <br />
                Replay <code>{replay.view.replay.requestAttemptId}</code> · new attempt <code>{replay.view.replay.newAttemptId ?? "none"}</code> ·
                original digest <code>{short(receiptSha)}</code> · new output digest <code data-testid="replay-output-digest">{replay.view.replay.outputDigest ?? "none"}</code>
              </>
            )}
          </span>
          {replay.phase === "done" && replay.view.replay.limitations.length > 0 && (
            <ul className="xs mu" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {replay.view.replay.limitations.map((limit) => <li key={limit}>{limit}</li>)}
            </ul>
          )}
        </div>
      )}
      {replay.phase === "polling" && replay.checks >= MAX_CHECKS && (
        <button type="button" className="btn s" style={{ alignSelf: "flex-start" }}
          onClick={() => void poll(replay.mode, replay.key, replay.view, 0)}>
          Check the replay again
        </button>
      )}
      {replay.phase === "error" && errorText?.retrySameKey && (
        <button type="button" className="btn s" style={{ alignSelf: "flex-start" }} onClick={() => void start(replay.mode, replay.key)}>
          Retry the same request
        </button>
      )}
    </section>
  );
}
