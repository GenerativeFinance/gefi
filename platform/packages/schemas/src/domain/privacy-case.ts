/** Offline model of a privacy request (#2328): who asks, what is found, what is given, corrected or erased, and what is still
 * open. It uses synthetic systems only, sends nothing and touches no stored record. Deletion, holds, markers and restore are
 * the #1253 reference. Which law applies, the time limits and the retention periods are for counsel, so none is set here. */
import { z } from "zod";
import { Id, Timestamp, digest } from "./common";
import { applyRetention, openVault, ownerRetentionPolicy, planDigest, planRetention, readRecord, restoreBackup, type RetentionPlan, type StoredRecord, type Tombstone, type Vault } from "./retention-deletion";

/** One record of a person. `about` holds the keys of everyone it is about: `subject:…` for a sign-in, `request:…` for a contact request. */
export const PersonalRecord = z.strictObject({ id: Id, about: z.array(z.string().min(1)).min(1), fields: z.record(Id, z.string()), derivedFrom: z.array(Id), salt: z.string().min(16) });
export type PersonalRecord = z.infer<typeof PersonalRecord>;
const SystemInput = z.strictObject({
  id: Id,
  /** Another company holds it, so an erasure counts only when that company acknowledged it. */
  external: z.boolean(),
  /** Its records cannot be changed or removed alone, such as the audit chain. */
  append: z.boolean(),
  /** The fields a person may receive. Everything else stays out, because it can name another person. */
  disclose: z.array(Id),
  records: z.array(PersonalRecord),
});
export type SystemInput = z.input<typeof SystemInput>;
type System = z.output<typeof SystemInput> & { reach: Reach; restoring: boolean; vault: Vault };
export type Reach = "available" | "timeout" | "not_connected";
export type Proof = { type: "signed_in"; session: string } | { type: "request_reply"; requestNumber: string; address: string; reply: string } | { type: "claimed_email"; email: string };
/** What the sign-in service and the mailbox check confirmed. A test double here. */
export type Identity = { sessions: ReadonlyMap<string, string>; replies: ReadonlyMap<string, string> };

export const requestKinds = ["access", "correction", "erasure"] as const;
export const exceptionBases = ["audit_chain", "financial_record", "legal_hold"] as const;
type Kind = (typeof requestKinds)[number];
type Exception = { system: string; recordId: string; basis: (typeof exceptionBases)[number]; by: string; at: string; decision: "open" | "approved" | "refused"; counselRef: string | null };
type Case = {
  kind: Kind; openedAt: string; keys: string[]; disputed: boolean; closed: boolean; handler: string | null;
  found: Map<string, "found" | "nothing" | "no_answer">; exceptions: Exception[]; correction: { field: string; value: string } | null;
  unacknowledged: Set<string>; delivered: boolean; verified: boolean;
};
/** Codes and counts only: no name, address, key, record id or value. A person can be found from none of it. */
export type LogEntry = { seq: number; at: string; case: string; step: string; by: string; result: string; system?: string; count?: number };

/** One text per state, the same whoever asks. None says whether a record or another person exists. */
export const replies = {
  identity: "We have your request. Before we look for anything, we need to confirm who you are. An email address alone is not enough.",
  disputed: "We could not confirm who you are, so we have looked for nothing. A person will look at your request again.",
  open: "We are working on your request. Not every step is finished, so do not read this as done.",
  closed: "Your request is finished. The answer you received lists what was kept and why. Backups made earlier can still hold a copy until they end; a restored backup is cleaned before anyone can use it.",
  unverified: "We closed this request because we could not confirm who you are. You can make a new one.",
} as const;

export class PrivacyError extends Error {}
const refuse = (code: string): never => { throw new PrivacyError(code); };
const at = (value: string) => Timestamp.parse(value);
const PROJECT = "no_period_decided";

async function stored(system: string, r: PersonalRecord, createdAt: string): Promise<StoredRecord> {
  // The digest outlives the record. Without the salt, which goes with it, nobody can check a guessed address against it.
  return { id: r.id, tenantId: system, projectId: PROJECT, classId: "personal", createdAt, contentDigest: await digest("personal-record", r), content: JSON.stringify(r), derivedFrom: r.derivedFrom };
}
const read = (r: StoredRecord) => PersonalRecord.parse(JSON.parse(r.content!));

export async function privacyDesk(systemInput: SystemInput[], identity: Identity, start: string) {
  const systems = new Map<string, System>();
  for (const s of z.array(SystemInput).parse(systemInput)) {
    for (const r of s.records) if (!s.append && !r.derivedFrom.length && r.about.length > 1) refuse(`original_about_two_people:${s.id}`);
    systems.set(s.id, { ...s, reach: "available", restoring: false, vault: openVault(await Promise.all(s.records.map(r => stored(s.id, r, at(start))))) });
  }
  const cases = new Map<string, Case>(), log: LogEntry[] = [];
  const note = (now: string, id: string, step: string, by: string, result: string, more: { system?: string; count?: number } = {}) => { log.push({ seq: log.length + 1, at: at(now), case: id, step, by, result, ...more }); return result; };
  const of = (id: string) => { const c = cases.get(id) ?? refuse("not_found"); return c.closed ? refuse("case_closed") : c; };
  const system = (id: string) => systems.get(id) ?? refuse("system_unknown");
  const usable = (s: { reach: Reach; restoring: boolean }) => s.reach === "available" && !s.restoring;
  const ready = (id: string) => { const c = of(id); return !c.keys.length || c.disputed ? refuse("identity_not_confirmed") : c; };

  /** The person's records, with every copy made from them. */
  const matches = (vault: Vault, keys: readonly string[]) => {
    const found = new Set(vault.records.filter(r => read(r).about.some(k => keys.includes(k))).map(r => r.id));
    for (let size = 0; size !== found.size;) { size = found.size; for (const r of vault.records) if (r.derivedFrom.some(x => found.has(x))) found.add(r.id); }
    return vault.records.filter(r => found.has(r.id));
  };
  const kept = (c: Case, sys: string, r: StoredRecord) => c.exceptions.find(e => e.system === sys && e.recordId === r.id && e.decision !== "refused");

  function proveIdentity(proof: Proof): string {
    if (proof.type === "claimed_email") return "";
    if (proof.type === "signed_in") { const subject = identity.sessions.get(proof.session); return subject ? `subject:${subject}` : ""; }
    // A mailbox can be shared or passed on, so a reply from it opens only the request whose number the person also knows.
    const contact = systems.get("contact"), key = `request:${proof.requestNumber}`;
    if (identity.replies.get(proof.reply) !== proof.address || !contact) return "";
    return contact.vault.records.some(r => read(r).about.includes(key) && read(r).fields.email === proof.address) ? key : "";
  }

  function plans(c: Case, now: string): { system: string; plan: RetentionPlan }[] {
    return [...systems.values()].filter(usable).flatMap(s => {
      const found = matches(s.vault, c.keys);
      if (!found.length) return [];
      const holds = [...cases.values()].flatMap(x => x.exceptions).filter(e => e.system === s.id && e.decision !== "refused")
        .map((e, n) => ({ id: `e${n}`, tenantId: s.id, recordId: e.recordId, authorityId: e.by, reason: e.basis, placedAt: e.at, releasedAt: null }));
      // No period is decided, so the project never ends and only the request removes anything.
      const requests = found.map(r => ({ id: "request", tenantId: s.id, recordId: r.id, requestedBy: "requester", at: c.openedAt }));
      return [{ system: s.id, plan: planRetention(s.vault, ownerRetentionPolicy({}), holds, requests, now, [{ tenantId: s.id, id: PROJECT, endedAt: null }]) }];
    });
  }

  /** What is still missing before a case may be called finished. An unanswered question is never read as a yes. */
  function waiting(id: string): string[] {
    const c = cases.get(id) ?? refuse("not_found"), out: string[] = [];
    if (c.disputed) return ["disputed_identity"];
    if (!c.keys.length) return ["identity"];
    for (const s of systems.values()) {
      if (!usable(s) || !["found", "nothing"].includes(c.found.get(s.id) ?? "")) { out.push(`no_answer:${s.id}`); continue; }
      const open = matches(s.vault, c.keys).filter(r => {
        const e = kept(c, s.id, r);
        if (e?.decision === "open") return true;
        return !e && (c.kind === "erasure" || (c.kind === "correction" && wrong(c, r)));
      });
      if (open.length) out.push(`${open.some(r => kept(c, s.id, r)) ? "exception" : c.kind === "erasure" ? "not_erased" : "not_corrected"}:${s.id}`);
      if (c.unacknowledged.has(s.id)) out.push(`acknowledgement:${s.id}`);
    }
    if (c.kind === "correction" && !c.correction) out.push("correction");
    if (!c.verified) out.push("second_check");
    if (!c.delivered) out.push("delivery");
    return out;
  }
  const wrong = (c: Case, r: StoredRecord) => { const f = read(r).fields; return c.correction !== null && c.correction.field in f && f[c.correction.field] !== c.correction.value; };

  return {
    log: log as readonly LogEntry[],
    waiting,
    /** The only text that goes to the person before the case is finished. */
    reply(id: string): string {
      const c = cases.get(id) ?? refuse("not_found");
      return c.closed ? replies[c.keys.length ? "closed" : "unverified"] : c.disputed ? replies.disputed : c.keys.length ? replies.open : replies.identity;
    },
    setReach(id: string, reach: Reach) { system(id).reach = reach; },
    open(kind: Kind, now: string): string {
      const id = `case-${cases.size + 1}`;
      cases.set(id, { kind, openedAt: at(now), keys: [], disputed: false, closed: false, handler: null, found: new Map(), exceptions: [], correction: null, unacknowledged: new Set(), delivered: false, verified: false });
      note(now, id, "open", "requester", kind);
      return id;
    },
    /** The answer is the same for a wrong number, a wrong address and a person GeFi has never heard of. */
    prove(id: string, proof: Proof, now: string): string {
      const c = of(id), contact = systems.get("contact");
      // Said before the number is looked at, so it tells nothing about the person.
      if (proof.type === "request_reply" && !(contact && usable(contact))) return note(now, id, "prove", "requester", "cannot_check_now");
      const key = proveIdentity(proof);
      if (!key) return note(now, id, "prove", "requester", "not_confirmed");
      if (!c.keys.includes(key)) { c.keys.push(key); c.verified = false; c.delivered = false; c.found.clear(); }
      return note(now, id, "prove", "requester", "confirmed");
    },
    /** Stops everything until two people have decided. */
    dispute(id: string, by: string, now: string) { of(id).disputed = true; return note(now, id, "dispute", by, "stopped"); },
    settle(id: string, by: string, second: string, decision: "confirmed" | "not_confirmed", now: string) {
      const c = of(id);
      if (!c.disputed) refuse("not_disputed");
      if (by === second) refuse("needs_a_second_person");
      if (decision === "not_confirmed") c.keys = [];
      c.disputed = false;
      return note(now, id, "settle", `${by} and ${second}`, decision);
    },
    search(id: string, by: string, now: string) {
      const c = ready(id);
      c.handler = by; c.verified = false;
      for (const s of systems.values()) {
        const count = usable(s) ? matches(s.vault, c.keys).length : 0;
        c.found.set(s.id, !usable(s) ? "no_answer" : count ? "found" : "nothing");
        note(now, id, "search", by, c.found.get(s.id)!, { system: s.id, ...(usable(s) ? { count } : {}) });
      }
      return waiting(id);
    },
    /** The copy for the person: the listed fields of records that are about nobody else. `leftOut` is for the handler and is never sent. */
    copy(id: string): { package: { system: string; fields: Record<string, string> }[]; noAnswer: string[]; leftOut: number } {
      const c = ready(id), out: { system: string; fields: Record<string, string> }[] = [], noAnswer: string[] = [];
      let leftOut = 0;
      for (const s of systems.values()) {
        if (!usable(s) || !c.found.has(s.id)) { noAnswer.push(s.id); continue; }
        for (const r of matches(s.vault, c.keys).map(read)) {
          if (r.about.some(k => !c.keys.includes(k))) { leftOut++; continue; }
          out.push({ system: s.id, fields: Object.fromEntries(Object.entries(r.fields).filter(([name]) => s.disclose.includes(name))) });
        }
      }
      return { package: out, noAnswer, leftOut };
    },
    /** Asks to keep the person's records of one system. It counts only after someone else decided it with counsel's reference. */
    except(id: string, by: string, sys: string, basis: Exception["basis"], now: string) {
      const c = ready(id), s = system(sys);
      if (!exceptionBases.includes(basis)) refuse("basis_unknown");
      if (!usable(s)) refuse("no_answer");
      const found = matches(s.vault, c.keys).filter(r => !kept(c, sys, r));
      if (!found.length) refuse("nothing_to_keep");
      c.verified = false;
      c.exceptions.push(...found.map(r => ({ system: sys, recordId: r.id, basis, by, at: now, decision: "open" as const, counselRef: null })));
      return note(now, id, "except", by, basis, { system: sys, count: found.length });
    },
    decide(id: string, by: string, sys: string, decision: "approved" | "refused", counselRef: string | null, now: string) {
      const c = ready(id), open = c.exceptions.filter(e => e.system === sys && e.decision === "open");
      if (!open.length) refuse("nothing_to_decide");
      if (open.some(e => e.by === by)) refuse("needs_a_second_person");
      if (decision === "approved" && !counselRef) refuse("counsel_has_not_answered");
      for (const e of open) { e.decision = decision; e.counselRef = counselRef; }
      c.verified = false;
      return note(now, id, "decide", by, decision, { system: sys, count: open.length });
    },
    /** What would be removed now, with one digest to approve. */
    async plan(id: string, now: string) {
      const c = ready(id);
      if (c.kind !== "erasure") refuse("not_an_erasure");
      const list = plans(c, now);
      return { steps: list.flatMap(p => p.plan.steps.map(x => ({ system: p.system, action: x.action }))), digest: await digest("privacy-plan", await Promise.all(list.map(async p => ({ system: p.system, digest: await planDigest(p.plan) })))) };
    },
    async erase(id: string, by: string, plannedAt: string, approved: string, now: string) {
      const c = ready(id);
      if (by === c.handler) refuse("needs_a_second_person");
      if ((await this.plan(id, plannedAt)).digest !== approved) refuse("plan_changed");
      c.verified = false;
      for (const { system: sys, plan } of plans(c, plannedAt)) {
        const s = system(sys), remove = plan.steps.filter(x => x.action !== "blocked").length;
        // Nothing takes a line out of an append-only system, whatever the plan says.
        if (s.append && remove) { note(now, id, "erase", by, "needs_an_exception", { system: sys, count: remove }); continue; }
        if (!remove) { note(now, id, "erase", by, "kept", { system: sys, count: plan.steps.length }); continue; }
        s.vault = applyRetention(s.vault, plan);
        if (s.external) c.unacknowledged.add(sys);
        note(now, id, "erase", by, s.external ? "sent" : "erased", { system: sys, count: remove });
      }
      return waiting(id);
    },
    async correct(id: string, by: string, field: string, value: string, now: string) {
      const c = ready(id);
      if (c.kind !== "correction") refuse("not_a_correction");
      c.correction = { field, value }; c.verified = false;
      for (const s of [...systems.values()].filter(usable)) {
        const change = matches(s.vault, c.keys).filter(r => wrong(c, r) && !kept(c, s.id, r));
        if (!change.length) continue;
        if (s.append) { note(now, id, "correct", by, "needs_an_exception", { system: s.id, count: change.length }); continue; }
        s.vault = { ...s.vault, records: await Promise.all(s.vault.records.map(r => { const old = read(r); return change.includes(r) ? stored(s.id, { ...old, fields: { ...old.fields, [field]: value } }, r.createdAt) : r; })) };
        if (s.external) c.unacknowledged.add(s.id);
        note(now, id, "correct", by, s.external ? "sent" : "corrected", { system: s.id, count: change.length });
      }
      return waiting(id);
    },
    /** What the other company answered. Only a confirmation counts; no answer stays open. */
    acknowledge(id: string, sys: string, answer: "confirmed" | "timeout" | "refused", now: string) {
      const c = ready(id);
      if (!c.unacknowledged.has(sys)) refuse("nothing_to_acknowledge");
      if (answer === "confirmed") c.unacknowledged.delete(sys);
      return note(now, id, "acknowledge", "processor", answer, { system: sys });
    },
    /** A second person searches again before anything is called finished. */
    verify(id: string, by: string, now: string) {
      const c = ready(id);
      if (by === c.handler) refuse("needs_a_second_person");
      const open = waiting(id).filter(x => x !== "second_check" && x !== "delivery");
      c.verified = !open.length;
      return note(now, id, "verify", by, open.length ? "still_open" : "checked", open.length ? { count: open.length } : {});
    },
    deliver(id: string, by: string, result: "confirmed" | "failed" | "unknown", now: string) {
      const c = ready(id);
      if (!c.verified) refuse("not_checked");
      c.delivered = result === "confirmed";
      return note(now, id, "deliver", by, result);
    },
    close(id: string, by: string, now: string) {
      const c = of(id), open = waiting(id);
      // Without a confirmed person there is nothing to finish, so such a case may only end as unverified.
      if (open.length && open[0] !== "identity") refuse(`still_open:${open.join(",")}`);
      c.closed = true;
      return note(now, id, "close", by, !c.keys.length ? "identity_not_confirmed" : c.exceptions.some(e => e.decision === "approved") ? "done_with_exceptions" : "done");
    },
    backup: (sys: string) => system(sys).vault.records,
    markers: (sys: string): readonly Tombstone[] => system(sys).vault.tombstones,
    /** An older backup comes back closed. It opens only after the deletion markers, kept outside the backup, were applied. */
    restore(sys: string, backup: readonly StoredRecord[]) {
      const s = system(sys);
      s.vault = { ...s.vault, records: [...backup], tombstones: [] }; s.restoring = true;
    },
    replay(sys: string, markers: readonly Tombstone[] | null, expected: number, now: string) {
      const s = system(sys);
      if (!s.restoring) refuse("nothing_to_replay");
      if (markers === null || markers.length !== expected || markers.some(m => m.tenantId !== sys)) refuse("markers_missing");
      s.vault = restoreBackup(s.vault.records, markers!, s.vault.audit); s.restoring = false;
      return note(now, "restore", "replay", "operator", "applied", { system: sys, count: expected });
    },
    /** What the product would answer for one record. Closed while a restored backup waits for its markers. */
    readRecord(sys: string, recordId: string) { const s = system(sys); return s.restoring ? { status: "restoring" as const } : readRecord(s.vault, sys, recordId); },
  };
}
