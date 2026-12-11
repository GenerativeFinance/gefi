/**
 * Test-only reference for #90 handoff case 8: "Crash before dispatch versus uncertain/confirmed financial dispatch.
 * Reconcile through the existing durable effect identity; never erase a possible payment or retry it as a new transfer."
 *
 * Nothing imports this module. It is not the owner payment operation, adds no rail, route, migration or schema, and it
 * is independent of the #1087 reward lifecycle: the gate below is a plain input standing in for that receipt's
 * `dispatchable` result. The rail is a stub that cannot move money: it performs no I/O, holds an in-memory list and
 * accepts only the synthetic unit `FIXTURE-UNIT`.
 */
import { createHash } from "node:crypto";

export const FIXTURE_UNIT = "FIXTURE-UNIT";

/** What the reviewed decision permits. Stands in for #1087's receipt; this module never derives it. */
export type Gate = { decisionId: string; recordDigest: string; recipient: string; amount: number; unit: string;
  dispatchable: boolean; reason?: string };

/** Outcome the stub rail is told to produce for its next submission. */
export type Script = "confirm" | "reject" | "timeout_after_accept" | "timeout_before_accept" | "crash_before_call" | "crash_after_accept";
type Lookup = "accepted" | "rejected" | "not_found" | "unavailable";

export class RailTimeout extends Error {}
export class ProcessCrash extends Error {}
/** The process died after the instruction left it: only the durable journal survives. */
export class ProcessLost extends Error {}

/** In-memory stub. It records instructions; there is no network, account, signing material, or value outside this object. */
export class StubRail {
  readonly submissions: { effectId: string; recipient: string; amount: number }[] = [];
  private readonly ledger = new Map<string, "accepted" | "rejected">();
  private next: Script[] = [];
  lookupAnswer: Lookup | null = null;
  script(...outcomes: Script[]) { this.next.push(...outcomes); }
  submit(instruction: { effectId: string; recipient: string; amount: number; unit: string }) {
    if (instruction.unit !== FIXTURE_UNIT) throw new Error("stub rail accepts only the synthetic fixture unit");
    const outcome = this.next.shift() ?? "confirm";
    if (outcome === "crash_before_call") throw new ProcessCrash("crash before the rail call");
    this.submissions.push({ effectId: instruction.effectId, recipient: instruction.recipient, amount: instruction.amount });
    if (outcome === "timeout_before_accept") throw new RailTimeout("no answer");
    const state = outcome === "reject" ? "rejected" : "accepted";
    this.ledger.set(instruction.effectId, state);
    if (outcome === "timeout_after_accept") throw new RailTimeout("no answer");
    if (outcome === "crash_after_accept") throw new ProcessLost("process lost after the rail accepted");
    return state;
  }
  lookup(effectId: string): Lookup {
    if (this.lookupAnswer) return this.lookupAnswer;
    return this.ledger.get(effectId) ?? "not_found";
  }
}

export type State = "prepared" | "submitting" | "confirmed" | "rejected" | "unknown" | "cancelled_before_dispatch";
export type Effect = { effectId: string; decisionId: string; recordDigest: string; recipient: string; amount: number; unit: string;
  state: State; attempts: number; history: { state: State; at: number }[] };
export type Mutation = "redispatch_unknown" | "no_prepare_journal" | "no_compare_and_set" | "ignore_content" | "not_found_is_failure";

export class DispatchRefusal extends Error {
  constructor(readonly code: string) { super(code); }
}
const refuse = (code: string): never => { throw new DispatchRefusal(code); };
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const snapshot = (effect: Effect): Effect => Object.freeze(structuredClone(effect));

export class DispatchReference {
  private journal = new Map<string, Effect>();
  private clock = 0;
  constructor(readonly rail: StubRail, readonly mutations: ReadonlySet<Mutation> = new Set()) {}

  /** The durable effect identity: one per reviewed decision and exact record digest. */
  static effectId(gate: Pick<Gate, "decisionId" | "recordDigest">) { return `effect-${sha([gate.decisionId, gate.recordDigest]).slice(0, 32)}`; }

  private record(effect: Effect, state: State) {
    effect.state = state; effect.history.push({ state, at: ++this.clock });
  }

  /**
   * Dispatch at most once. The intent is journaled as `prepared` before any rail call. Only `prepared` (never
   * submitted) may be (re)submitted. `unknown` is reconciled by lookup and is never submitted again.
   */
  async dispatch(gate: Gate): Promise<Effect> {
    const effectId = DispatchReference.effectId(gate);
    const content = { decisionId: gate.decisionId, recordDigest: gate.recordDigest, recipient: gate.recipient, amount: gate.amount, unit: gate.unit };
    let effect = this.journal.get(effectId);
    if (effect && !this.mutations.has("ignore_content")) {
      const { effectId: _e, state: _s, attempts: _a, history: _h, ...stored } = effect;
      if (JSON.stringify(stored) !== JSON.stringify(content)) refuse("dispatch_conflict");
    }
    if (effect && ["confirmed", "rejected", "cancelled_before_dispatch"].includes(effect.state)) return snapshot(effect);
    if (effect?.state === "submitting") refuse("dispatch_in_progress");
    if (effect?.state === "unknown" && !this.mutations.has("redispatch_unknown")) return snapshot(effect);
    if (!gate.dispatchable) {
      if (effect?.state === "prepared") { this.record(effect, "cancelled_before_dispatch"); return snapshot(effect); }
      refuse(`not_dispatchable:${gate.reason ?? "unspecified"}`);
    }
    if (!Number.isInteger(gate.amount) || gate.amount <= 0 || gate.unit !== FIXTURE_UNIT) refuse("invalid_instruction");
    if (!effect) {
      effect = { effectId, ...content, state: "prepared", attempts: 0, history: [] };
      this.record(effect, "prepared");
      if (!this.mutations.has("no_prepare_journal")) this.journal.set(effectId, effect);
    }
    // Compare-and-set prepared -> submitting, like a conditional update on the durable row.
    const observed = effect.state;
    await tick();
    if (!this.mutations.has("no_compare_and_set") && (this.journal.get(effectId)?.state ?? observed) !== observed) refuse("dispatch_in_progress");
    if (!this.mutations.has("no_compare_and_set") && effect.state !== observed) refuse("dispatch_in_progress");
    this.record(effect, "submitting");
    effect.attempts++;
    try {
      const answer = this.rail.submit({ effectId, recipient: effect.recipient, amount: effect.amount, unit: effect.unit });
      this.record(effect, answer === "accepted" ? "confirmed" : "rejected");
    } catch (error) {
      if (error instanceof ProcessCrash) { this.record(effect, "prepared"); throw error; } // nothing left the process
      if (error instanceof ProcessLost) throw error; // the durable row still says `submitting`; restart reads it
      this.record(effect, "unknown"); // the instruction may have been executed
    }
    if (this.mutations.has("no_prepare_journal")) this.journal.set(effectId, effect);
    return snapshot(effect);
  }

  /** Resolve `unknown` only from the rail's own record for the same effect identity. */
  reconcile(effectId: string): Effect {
    const effect = this.journal.get(effectId) ?? refuse("not_found");
    if (effect.state !== "unknown") return snapshot(effect);
    const answer = this.rail.lookup(effectId);
    if (answer === "accepted") this.record(effect, "confirmed");
    else if (answer === "rejected") this.record(effect, "rejected");
    else if (answer === "not_found" && this.mutations.has("not_found_is_failure")) this.record(effect, "prepared");
    // not_found or unavailable: still unknown. A late arrival is possible; finality is an owner decision.
    return snapshot(effect);
  }

  read(effectId: string) { const effect = this.journal.get(effectId); return effect ? snapshot(effect) : undefined; }

  /** Durable journal round trip, standing in for a process restart. An in-flight row restarts as `unknown`. */
  backup() { return JSON.stringify({ clock: this.clock, effects: [...this.journal.values()] }); }
  static restore(text: string, rail: StubRail, mutations: ReadonlySet<Mutation> = new Set()) {
    const parsed = JSON.parse(text) as { clock: number; effects: Effect[] };
    const restored = new DispatchReference(rail, mutations);
    restored.clock = parsed.clock;
    for (const effect of parsed.effects) {
      if (effect.effectId !== DispatchReference.effectId(effect)) refuse("restore_integrity");
      if (effect.state === "submitting") restored.record(effect, "unknown");
      restored.journal.set(effect.effectId, effect);
    }
    return restored;
  }
}
