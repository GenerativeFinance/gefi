import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { digest } from "./common";
import { privacyDesk, replies } from "./privacy-case";
import { desk, identity, personalValues, start, systems } from "./privacy-case.fixture";

const platform = new URL("../../../../", import.meta.url);
const t = (minute: number) => `2026-12-28T09:${String(minute).padStart(2, "0")}:00Z`;
const ada = { type: "signed_in", session: "session-ada" } as const;
const cleo = { type: "request_reply", requestNumber: `cr_${"0".repeat(31)}1`, address: "cleo@nonmember.example", reply: "reply-cleo" } as const;
type Desk = Awaited<ReturnType<typeof desk>>;

/** Everything an erasure needs before the second check. */
async function erase(d: Desk, id: string, minute = 10) {
  const { digest: approved } = await d.plan(id, t(minute));
  return d.erase(id, "approver", t(minute), approved, t(minute));
}
async function adaKeepsTheAuditTrail(d: Desk) {
  const id = d.open("erasure", t(1));
  d.prove(id, ada, t(2)); d.search(id, "handler", t(3));
  d.except(id, "handler", "audit", "audit_chain", t(4));
  return id;
}

describe("who is asking", () => {
  it("never takes an email address alone as proof, whoever's it is", () => {
    return desk().then(d => {
      const id = d.open("access", t(1));
      for (const email of ["cleo@nonmember.example", "ada.new@firm.example", "nobody@elsewhere.example"]) expect(d.prove(id, { type: "claimed_email", email }, t(2))).toBe("not_confirmed");
      expect(() => d.search(id, "handler", t(3))).toThrow("identity_not_confirmed");
      expect(() => d.copy(id)).toThrow("identity_not_confirmed");
      expect(d.reply(id)).toBe(replies.identity);
    });
  });

  it("answers a colleague and a stranger the same, in every step, whether the person exists or not", async () => {
    const attempts = [
      { ...cleo, address: "ben@firm.example", reply: "reply-ben" }, // Ben replies from his own mailbox with Cleo's number
      { ...cleo, reply: "reply-ben" }, // Ben gives Cleo's address and number
      { ...cleo, requestNumber: `cr_${"f".repeat(32)}` }, // Cleo's address with a number that does not exist
      { type: "request_reply", requestNumber: `cr_${"f".repeat(32)}`, address: "stranger@elsewhere.example", reply: "reply-stranger" } as const,
      { type: "claimed_email", email: "cleo@nonmember.example" } as const,
      { type: "signed_in", session: "no-such-session" } as const,
    ];
    const seen = await Promise.all(attempts.map(async proof => { const d = await desk(), id = d.open("access", t(1)); return { answer: d.prove(id, proof, t(2)), reply: d.reply(id), waiting: d.waiting(id), log: d.log }; }));
    for (const s of seen) expect(s).toEqual(seen[0]);
  });

  it("opens only the request whose number the person knows, because a mailbox can be shared", async () => {
    const d = await desk(), id = d.open("access", t(1));
    expect(d.prove(id, cleo, t(2))).toBe("confirmed");
    d.search(id, "handler", t(3));
    expect(d.copy(id).package).toEqual([{ system: "contact", fields: { name: "Cleo Fictional", email: "cleo@nonmember.example", organisation: "Fictional Firm", topic: "privacy", message: "Fictional question" } }]);
  });

  it("stops at a disputed identity until two people decided", async () => {
    const d = await desk(), id = d.open("erasure", t(1));
    d.prove(id, ada, t(2)); d.dispute(id, "handler", t(3));
    expect([d.waiting(id), d.reply(id)]).toEqual([["disputed_identity"], replies.disputed]);
    expect(() => d.search(id, "handler", t(4))).toThrow("identity_not_confirmed");
    expect(() => d.close(id, "handler", t(4))).toThrow("still_open:disputed_identity");
    expect(() => d.settle(id, "handler", "handler", "confirmed", t(4))).toThrow("needs_a_second_person");
    d.settle(id, "handler", "approver", "not_confirmed", t(5));
    expect(d.close(id, "handler", t(6))).toBe("identity_not_confirmed");
    expect(d.reply(id)).toBe(replies.unverified);
    expect(d.readRecord("accounts", "u1").status).toBe("available");
  });
});

describe("access", () => {
  it("finds a renamed account by its sign-in and gives nothing that shows another person", async () => {
    const d = await desk(), id = d.open("access", t(1));
    d.prove(id, ada, t(2)); d.search(id, "handler", t(3));
    const copy = d.copy(id), text = JSON.stringify(copy.package);
    expect(copy.package.map(p => p.system)).toEqual(["accounts", "personal", "personal", "personal", "audit"]);
    expect(text).toContain("ada.new@firm.example");
    // The request sent from her old address needs its own proof. The member list and the invitation also concern Ben.
    for (const hidden of ["ada.old", "Ben", "invited", "choices", "salt"]) expect(text).not.toContain(hidden);
    expect(copy.leftOut).toBe(2);
    expect(d.reply(id)).toBe(replies.open);
  });

  it("says nothing about others to a person without records", async () => {
    const d = await desk(), id = d.open("access", t(1));
    d.prove(id, { type: "signed_in", session: "session-new" }, t(2)); d.search(id, "handler", t(3));
    expect(d.copy(id)).toEqual({ package: [], noAnswer: [], leftOut: 0 });
    d.verify(id, "approver", t(4)); d.deliver(id, "handler", "confirmed", t(5));
    expect(d.close(id, "handler", t(6))).toBe("done");
  });

  it("counts the answer as delivered only when that is confirmed", async () => {
    const d = await desk(), id = d.open("access", t(1));
    d.prove(id, ada, t(2)); d.search(id, "handler", t(3));
    expect(() => d.deliver(id, "handler", "confirmed", t(4))).toThrow("not_checked");
    expect(() => d.verify(id, "handler", t(4))).toThrow("needs_a_second_person");
    d.verify(id, "approver", t(4));
    for (const result of ["failed", "unknown"] as const) { d.deliver(id, "handler", result, t(5)); expect(d.waiting(id)).toEqual(["delivery"]); }
    d.deliver(id, "handler", "confirmed", t(6));
    expect(d.waiting(id)).toEqual([]);
  });
});

describe("correction", () => {
  it("corrects every copy it may change and leaves the audit trail alone", async () => {
    const d = await desk(), id = d.open("correction", t(1));
    d.prove(id, ada, t(2)); d.search(id, "handler", t(3));
    expect(d.waiting(id)).toContain("correction");
    await d.correct(id, "handler", "display_name", "Ada Newname", t(4));
    expect(d.readRecord("accounts", "u1")).toMatchObject({ content: expect.stringContaining("Ada Newname") });
    expect(d.readRecord("accounts", "u2")).toMatchObject({ content: expect.stringContaining("Ben Fictional") });
    d.verify(id, "approver", t(5)); d.deliver(id, "handler", "confirmed", t(6));
    expect(d.close(id, "handler", t(7))).toBe("done");

    const next = d.open("correction", t(8));
    d.prove(next, ada, t(9)); d.search(next, "handler", t(10));
    expect(await d.correct(next, "handler", "event", "nothing_happened", t(11))).toContain("not_corrected:audit");
    expect(d.readRecord("audit", "a1")).toMatchObject({ content: expect.stringContaining("signed_in") });
  });
});

describe("erasure", () => {
  it("waits for counsel and a second person before anything is kept or removed", async () => {
    const d = await desk(), id = await adaKeepsTheAuditTrail(d);
    expect(d.waiting(id)).toContain("exception:audit");
    expect(() => d.decide(id, "handler", "audit", "approved", "counsel-note", t(5))).toThrow("needs_a_second_person");
    expect(() => d.decide(id, "approver", "audit", "approved", null, t(5))).toThrow("counsel_has_not_answered");
    const { digest: approved, steps } = await d.plan(id, t(6));
    expect(steps.filter(s => s.action === "blocked").map(s => s.system)).toEqual(["audit", "audit"]);
    await expect(d.erase(id, "handler", t(6), approved, t(6))).rejects.toThrow("needs_a_second_person");
    await expect(d.erase(id, "approver", t(6), "0".repeat(64), t(6))).rejects.toThrow("plan_changed");
    // The rest is erased, and the undecided exception keeps the case open.
    expect(await d.erase(id, "approver", t(6), approved, t(6))).toEqual(["exception:audit", "second_check", "delivery"]);
    expect(() => d.close(id, "handler", t(7))).toThrow("still_open:exception:audit");
    expect(d.reply(id)).toBe(replies.open);
  });

  it("removes one person's records and copies, and nobody else's", async () => {
    const d = await desk(), id = await adaKeepsTheAuditTrail(d);
    d.decide(id, "approver", "audit", "approved", "counsel-note", t(5));
    await erase(d, id);
    expect(["u1", "l1", "w1", "r1", "d1"].map(r => d.readRecord(r === "u1" || r === "l1" ? "accounts" : "personal", r).status)).toEqual(Array(5).fill("record_deleted"));
    expect([d.readRecord("accounts", "u2").status, d.readRecord("contact", "c1").status, d.readRecord("audit", "a1").status]).toEqual(["available", "available", "available"]);
    d.verify(id, "approver", t(11)); d.deliver(id, "handler", "confirmed", t(12));
    expect(d.close(id, "handler", t(13))).toBe("done_with_exceptions");
    expect(() => d.search(id, "handler", t(14))).toThrow("case_closed");
  });

  it("does not remove a line of the audit trail, even when the exception was refused", async () => {
    const d = await desk(), id = await adaKeepsTheAuditTrail(d);
    d.decide(id, "approver", "audit", "refused", null, t(5));
    expect(await erase(d, id)).toContain("not_erased:audit");
    expect(d.readRecord("audit", "a1").status).toBe("available");
  });

  it("stays open while the contact provider has not acknowledged", async () => {
    const d = await desk(), id = d.open("erasure", t(1));
    d.prove(id, cleo, t(2)); d.search(id, "handler", t(3)); await erase(d, id);
    for (const answer of ["timeout", "refused"] as const) {
      d.acknowledge(id, "contact", answer, t(11));
      expect(d.verify(id, "approver", t(12))).toBe("still_open");
      expect(() => d.close(id, "handler", t(13))).toThrow("still_open:acknowledgement:contact");
    }
    d.acknowledge(id, "contact", "confirmed", t(14));
    expect(d.verify(id, "approver", t(15))).toBe("checked");
  });

  it("stays open when a system gives no answer, and never reads that as nothing found", async () => {
    const d = await desk(), id = d.open("erasure", t(1));
    d.prove(id, { type: "signed_in", session: "session-new" }, t(2));
    d.setReach("personal", "timeout");
    expect(d.search(id, "handler", t(3))).toContain("no_answer:personal");
    expect(d.copy(id).noAnswer).toEqual(["personal"]);
    expect(d.verify(id, "approver", t(4))).toBe("still_open");
    // Reachable again, but not searched yet.
    d.setReach("personal", "available");
    expect(d.waiting(id)).toContain("no_answer:personal");
  });

  it("says the same to everyone while the contact service is not connected", async () => {
    const d = await desk();
    d.setReach("contact", "not_connected");
    const answers = [cleo, { ...cleo, requestNumber: `cr_${"f".repeat(32)}` }].map(proof => { const id = d.open("erasure", t(1)); return [d.prove(id, proof, t(2)), d.reply(id), d.waiting(id)]; });
    expect(answers[0]).toEqual(["cannot_check_now", replies.identity, ["identity"]]);
    expect(answers[1]).toEqual(answers[0]);
  });

  it("tells a person whose workspace was erased earlier the same as one who never had it", async () => {
    const d = await desk(), first = await adaKeepsTheAuditTrail(d);
    await erase(d, first);
    const again = d.open("access", t(20)), never = d.open("access", t(20));
    d.prove(again, ada, t(21)); d.search(again, "handler", t(22));
    d.prove(never, { type: "signed_in", session: "session-new" }, t(21)); d.search(never, "handler", t(22));
    const personal = (id: string) => d.log.filter(e => e.case === id && e.system === "personal").map(e => [e.result, e.count]);
    expect(personal(again)).toEqual(personal(never));
  });
});

describe("restore of an older backup", () => {
  it("answers for no record until the deletion markers were applied, and then keeps the erased ones gone", async () => {
    const d = await desk(), backup = d.backup("personal"), id = await adaKeepsTheAuditTrail(d);
    d.decide(id, "approver", "audit", "approved", "counsel-note", t(5));
    await erase(d, id);
    const markers = d.markers("personal");
    expect(markers).toHaveLength(3);
    d.restore("personal", backup);
    expect(d.readRecord("personal", "r1")).toEqual({ status: "restoring" });
    expect(d.search(id, "handler", t(20))).toContain("no_answer:personal");
    expect(() => d.replay("personal", null, 3, t(21))).toThrow("markers_missing");
    expect(() => d.replay("personal", [], 3, t(21))).toThrow("markers_missing");
    expect(() => d.replay("personal", d.markers("accounts"), 2, t(21))).toThrow("markers_missing");
    expect(d.readRecord("personal", "r1")).toEqual({ status: "restoring" });
    d.replay("personal", markers, 3, t(22));
    for (const r of ["w1", "r1", "d1"]) expect(d.readRecord("personal", r).status).toBe("record_deleted");
    expect(d.search(id, "handler", t(23))).not.toContain("not_erased:personal");
  });

  it("keeps markers that name nobody and cannot be checked by guessing", async () => {
    const d = await desk(), id = await adaKeepsTheAuditTrail(d);
    await erase(d, id);
    const [marker] = d.markers("accounts"), text = JSON.stringify([...d.markers("accounts"), ...d.markers("personal")]);
    for (const value of ["Ada", "firm.example", "sub-fictional", "fictional-salt", "731"]) expect(text).not.toContain(value);
    const { salt, ...known } = systems()[1]!.records.find(r => r.id === marker!.recordId)!;
    expect(marker!.contentDigest).toBe(await digest("personal-record", { ...known, salt }));
    expect(marker!.contentDigest).not.toBe(await digest("personal-record", known));
  });
});

it("refuses an original that is about two people, outside the audit trail", async () => {
  const [contact, accounts, ...rest] = systems();
  accounts!.records.push({ id: "x", about: ["subject:one", "subject:two"], fields: {}, derivedFrom: [], salt: "fictional-salt-x" });
  await expect(privacyDesk([contact!, accounts!, ...rest], identity, start)).rejects.toThrow("original_about_two_people:accounts");
});

it("gives the committed decision log for the whole rehearsal, with no personal value in it", async () => {
  const d = await desk(), backup = d.backup("personal");
  // Ada: erasure with an exception and one lost answer. Ben tries Cleo's request. Cleo: erasure at the provider.
  const one = d.open("erasure", t(1));
  d.prove(one, { type: "claimed_email", email: "ada.old@firm.example" }, t(2)); d.prove(one, ada, t(3));
  d.setReach("personal", "timeout"); d.search(one, "handler", t(4)); d.setReach("personal", "available"); d.search(one, "handler", t(5));
  d.except(one, "handler", "audit", "audit_chain", t(6)); await erase(d, one, 7);
  d.verify(one, "approver", t(8)); d.decide(one, "approver", "audit", "approved", "counsel-note", t(9));
  d.verify(one, "approver", t(10)); d.deliver(one, "handler", "unknown", t(11)); d.deliver(one, "handler", "confirmed", t(12)); d.close(one, "handler", t(13));
  const two = d.open("access", t(14));
  d.prove(two, { ...cleo, reply: "reply-ben" }, t(15)); d.dispute(two, "handler", t(16)); d.settle(two, "handler", "approver", "not_confirmed", t(17)); d.close(two, "handler", t(18));
  const three = d.open("erasure", t(19));
  d.setReach("contact", "not_connected"); d.prove(three, cleo, t(20)); d.setReach("contact", "available"); d.prove(three, cleo, t(21)); d.search(three, "handler", t(22)); await erase(d, three, 23);
  d.acknowledge(three, "contact", "timeout", t(24)); d.verify(three, "approver", t(25)); d.acknowledge(three, "contact", "confirmed", t(26)); d.verify(three, "approver", t(27));
  d.deliver(three, "handler", "confirmed", t(28)); d.close(three, "handler", t(29));
  const markers = d.markers("personal"); d.restore("personal", backup); d.replay("personal", markers, markers.length, t(30));
  expect(d.readRecord("personal", "r1").status).toBe("record_deleted");

  const text = JSON.stringify({ schema: "gefi.privacy-decision-log/v1", synthetic: true, entries: d.log }, null, 1).replace(/\n {3}/g, " ").replace(/\n {2}\}/g, " }") + "\n";
  for (const value of personalValues()) expect(text, value).not.toContain(value);
  await expect(text).toMatchFileSnapshot(new URL("docs/operations/exercises/2026-12-28-privacy-decision-log.json", platform).pathname);
});

/* ---------- The inventory against the code ---------- */

type Entry = { id: string; stores: string[]; fields: string[]; legalRole: string; owner: string; purpose: string; retention: { trigger: string; period: string | null }; access: string; erasure: string; backup: string; evidence: string };
const inventory = JSON.parse(readFileSync(new URL("docs/operations/privacy-inventory.json", platform), "utf8")) as { entries: Entry[]; notPersonal: Record<string, string> };

it("lists every stored column that identifies a person", () => {
  const schema = readFileSync(new URL("packages/db/src/schema.ts", platform), "utf8"), columns: string[] = [], every: string[] = [];
  for (const block of schema.split(/export const \w+ ?= ?pgTable\(\s*"/).slice(1)) {
    const table = block.slice(0, block.indexOf('"'));
    for (const [, column, rest] of block.matchAll(/(?:text|uuid|jsonb)\("([a-z_0-9]+)"((?:(?!\w+\("[a-z_0-9]+").)*)/g)) {
      every.push(`${table}.${column}`);
      if (/references\(\(\) ?=> ?users\.id/.test(rest!) || /email|display_name|subject|sign_in|actor|user_id|_by$|reviewer|owner|developer|validator/.test(column!)) columns.push(`${table}.${column}`);
    }
  }
  expect(columns.length).toBeGreaterThan(60);
  const listed = [...inventory.entries.flatMap(e => e.stores), ...Object.keys(inventory.notPersonal)];
  const covers = (rule: string, column: string) => rule === column || rule === column.replace(/^[^.]+/, "*") || (rule.endsWith(".*") && column.startsWith(rule.slice(0, -1)));
  expect(columns.filter(c => !listed.some(rule => covers(rule, c)))).toEqual([]);
  // A rule that no longer matches anything is stale.
  expect(listed.filter(rule => rule.includes(".") && !rule.includes("/") && !rule.endsWith(".*") && !every.some(c => covers(rule, c)))).toEqual([]);
  // Two columns whose names do not say that they hold a person: who was let in to see a control, and who owns one.
  for (const column of ["domain_control_records.subject_id", "domain_control_records.outcome"]) expect(inventory.entries.find(e => e.id === "actor_reference")!.stores).toContain(column);
});

it("leaves every legal role and period open until counsel answers, and points to files that exist", () => {
  for (const e of inventory.entries) {
    expect(e.legalRole, e.id).toBe("not decided, counsel");
    expect(e.retention.period, e.id).toBeNull();
    for (const field of ["owner", "purpose", "access", "erasure", "backup", "evidence"] as const) expect(e[field], `${e.id}.${field}`).toBeTruthy();
    expect(() => readFileSync(new URL(e.evidence, platform)), e.id).not.toThrow();
  }
  expect(new Set(inventory.entries.map(e => e.id)).size).toBe(inventory.entries.length);
});
