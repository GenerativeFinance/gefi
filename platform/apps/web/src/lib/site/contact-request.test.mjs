import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { contactReceiver } from "../../../scripts/contact-receiver-double.mjs";
import { CONTACT_LIMITS, contactErrors, contactLength, contactRequestIds, contactSnapshot, deliverContactRequest } from "./contact-request.ts";

// #2327: no value is cut to fit, and a lost answer is neither a failure nor a second request.
const ok = Object.freeze({ topic: "access", name: "Priya Nair", email: "priya.nair@northwind.example", organisation: "Northwind", message: "Line one\nLine two" });
const id = `cr_${"a".repeat(32)}`;
const emailOf = (length) => `a@${"b".repeat(length - 6)}.com`;
const service = (receiver, change = {}) => ({ endpoint: receiver.endpoint, deduplicates: true, timeoutMs: 300, ...change });
const withReceiver = async (options, run) => { const receiver = await contactReceiver(options); try { await run(receiver); } finally { await receiver.close(); } };

test("each limit holds at one below, exactly and one above, and nothing is sent above it", async () => {
  assert.deepEqual(CONTACT_LIMITS, { name: 200, email: 320, organisation: 200, message: 5000 });
  await withReceiver({}, async (receiver) => {
    for (const [field, limit] of Object.entries(CONTACT_LIMITS)) {
      const value = (length) => field === "email" ? emailOf(length) : "x".repeat(length);
      for (const length of [limit - 1, limit]) {
        assert.deepEqual(contactErrors({ ...ok, [field]: value(length) }), {}, `${field} ${length}`);
        const content = { ...ok, [field]: value(length) }, before = receiver.calls.length;
        assert.equal((await deliverContactRequest(contactRequestIds().idFor(content), content, service(receiver))).status, "accepted");
        assert.equal(receiver.calls[before].body[field], value(length), "the whole value arrives");
      }
      const before = receiver.calls.length, over = { ...ok, [field]: value(limit + 1) };
      const answer = await deliverContactRequest(id, over, service(receiver));
      assert.equal(answer.status, "invalid");
      assert.deepEqual(Object.keys(answer.errors), [field]);
      assert.match(answer.errors[field], new RegExp(`^Use at most ${limit.toLocaleString("en-US")} characters\\. This has ${(limit + 1).toLocaleString("en-US")}\\.$`));
      assert.equal(receiver.calls.length, before, "nothing was sent");
    }
  });
});

test("length counts characters of any script, and a line break once", async () => {
  assert.equal(contactLength("é😀\r\n漢\r字"), 6);
  const message = "😀\n".repeat(2500);
  assert.equal(message.length, 7500);
  assert.deepEqual(contactErrors({ ...ok, message }), {});
  assert.ok(contactErrors({ ...ok, message: `${message}漢` }).message);
  await withReceiver({}, async (receiver) => {
    const text = "Première ligne\r\n第二行 😀\n\tEnde";
    await deliverContactRequest(id, { ...ok, message: text }, service(receiver));
    assert.equal(receiver.accepted[0].body.message, "Première ligne\n第二行 😀\n\tEnde");
  });
});

test("a value that cannot be carried or that breaks one line is refused where it is", () => {
  assert.deepEqual(Object.keys(contactErrors({ ...ok, message: "half \ud83d" })), ["message"]);
  assert.deepEqual(Object.keys(contactErrors({ ...ok, message: "nul \u0000 inside" })), ["message"]);
  assert.deepEqual(Object.keys(contactErrors({ ...ok, name: "Priya\nBcc: someone" })), ["name"]);
  assert.deepEqual(Object.keys(contactErrors({ ...ok, organisation: "a\r\nb" })), ["organisation"]);
  assert.deepEqual(Object.keys(contactErrors({ ...ok, topic: "other", name: " ", email: "priya" })).sort(), ["email", "name", "topic"]);
});

test("input that is not from the form is answered with field errors, never thrown or sent", async () => {
  await withReceiver({}, async (receiver) => {
    for (const input of [null, undefined, 7, "text", [], {}, { ...ok, name: 5 }, { ...ok, message: { text: "x" } }, { ...ok, organisation: null }]) {
      assert.equal((await deliverContactRequest(id, input, service(receiver))).status, "invalid", JSON.stringify(input) ?? "undefined");
    }
    for (const wrong of [undefined, "", "cr_1", `${id}\n`, { id }]) assert.equal((await deliverContactRequest(wrong, ok, service(receiver))).status, "rejected");
    assert.equal(receiver.calls.length, 0);
  });
});

test("the same content keeps its number, other content gets another, and what is sent cannot change", () => {
  let made = 0;
  const ids = contactRequestIds(() => `cr_${String(++made).padStart(32, "0")}`), first = ids.idFor(contactSnapshot(ok));
  assert.equal(ids.idFor(contactSnapshot({ ...ok })), first);
  const other = ids.idFor(contactSnapshot({ ...ok, message: "Changed" }));
  assert.notEqual(other, first);
  // Undoing the edit is the first request again.
  assert.equal(ids.idFor(contactSnapshot(ok)), first);
  ids.forget(contactSnapshot(ok));
  assert.notEqual(ids.idFor(contactSnapshot(ok)), first);
  assert.throws(() => { contactSnapshot(ok).message = "x"; }, TypeError);
  // Text that moves between two fields is other content.
  assert.notEqual(ids.idFor(contactSnapshot({ ...ok, name: "A", organisation: "" })), ids.idFor(contactSnapshot({ ...ok, name: "", organisation: "A" })));
  assert.match(contactRequestIds().idFor(ok), /^cr_[0-9a-f]{32}$/);
});

test("a lost answer is unknown, and repeating the same request leaves one record", async () => {
  await withReceiver({}, async (receiver) => {
    receiver.state.behave = "lose";
    assert.deepEqual(await deliverContactRequest(id, ok, service(receiver)), { status: "unknown", repeatIsSafe: true });
    assert.equal(receiver.calls.length, 1, "it does not repeat by itself");
    receiver.state.behave = "accept";
    assert.deepEqual(await deliverContactRequest(id, ok, service(receiver)), { status: "accepted", reference: "T-1" });
    assert.deepEqual([receiver.calls.length, receiver.accepted.length], [2, 1]);
    assert.ok(receiver.calls.every(({ key, body }) => key === id && body.requestId === id));
    // The same number with other content is refused and changes nothing.
    assert.deepEqual(await deliverContactRequest(id, { ...ok, message: "Other" }, service(receiver)), { status: "conflict" });
    assert.deepEqual([receiver.accepted.length, receiver.accepted[0].body.message], [1, ok.message]);
  });
});

test("control: a service that does not deduplicate gets two records, and the answer never calls a repeat safe", async () => {
  await withReceiver({ deduplicates: false }, async (receiver) => {
    receiver.state.behave = "lose";
    assert.deepEqual(await deliverContactRequest(id, ok, service(receiver, { deduplicates: false })), { status: "unknown", repeatIsSafe: false });
    receiver.state.behave = "accept";
    await deliverContactRequest(id, ok, service(receiver, { deduplicates: false }));
    assert.equal(receiver.accepted.length, 2);
  });
});

test("every answer has its own outcome, and only a 2xx is an acceptance", async () => {
  const answered = async (status, body = "{}") => (await deliverContactRequest(id, ok, { endpoint: "https://contact.example/", deduplicates: false,
    send: async () => new Response(status === 204 ? null : body, { status }) }));
  assert.deepEqual(await answered(200), { status: "accepted", reference: null });
  assert.deepEqual(await answered(204), { status: "accepted", reference: null });
  assert.deepEqual(await answered(202, "not json"), { status: "accepted", reference: null });
  // A reference is shown whole or not at all.
  assert.deepEqual(await answered(200, JSON.stringify({ reference: "x".repeat(65) })), { status: "accepted", reference: null });
  for (const status of [400, 401, 404, 413, 422, 429]) assert.equal((await answered(status)).status, "rejected", String(status));
  for (const status of [302, 408, 409, 500, 502, 503, 504]) assert.equal((await answered(status)).status, "unknown", String(status));
  for (const status of [409, 422]) assert.equal((await answered(status, '{"error":"request_id_reused"}')).status, "conflict", String(status));
  assert.equal((await deliverContactRequest(id, ok, { endpoint: "https://contact.example/", deduplicates: false, send: async () => { throw new TypeError("offline"); } })).status, "unknown");
  await withReceiver({}, async (receiver) => {
    receiver.state.behave = "redirect";
    assert.equal((await deliverContactRequest(id, ok, service(receiver))).status, "unknown");
    assert.equal(receiver.calls.length, 1, "the redirect is not followed");
  });
});

test("the topic arrives as chosen, and no part of a request is written to a log", async (t) => {
  const written = [];
  for (const name of ["log", "info", "warn", "error", "debug"]) t.mock.method(console, name, (...values) => written.push(values));
  await withReceiver({}, async (receiver) => {
    await deliverContactRequest(id, { ...ok, topic: "privacy" }, service(receiver));
    receiver.state.behave = "error";
    await deliverContactRequest(id, ok, service(receiver));
    assert.deepEqual(receiver.calls.map(({ body }) => body.topic), ["privacy", "access"]);
  });
  assert.deepEqual(written, []);
  for (const file of ["./contact-request.ts", "../../app/(public)/contact/actions.ts", "../../components/site/contact-form.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /console\.|localStorage|sessionStorage|indexedDB|document\.cookie|\.slice\(0,/, file);
  }
});
