import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readJobResult, resultStart } from "./job-result.ts";

const body = '{"value":"0.1000","big":12345678901234567890}', sha = (text) => createHash("sha256").update(text).digest("hex");
const read = async (answer) => { const calls = []; const outcome = await readJobResult("north", "job-1", new AbortController().signal,
  async (url, init) => { calls.push(`${init.method ?? "GET"} ${url}`); return answer(); }); return { ...outcome, calls }; };
const file = (text, digest) => () => new Response(text, { headers: digest ? { "x-content-sha256": digest } : {} });

test("the stored bytes and text are returned unchanged", async () => {
  const got = await read(file(body, sha(body)));
  assert.deepEqual([got.kind, got.data.text, got.data.sha256, Buffer.from(got.data.bytes).toString()], ["ok", body, sha(body), body]);
  assert.deepEqual(got.calls, ["GET /api/control/v1/projects/north/jobs/job-1/result"]);
});
test("a file without its checksum, with another one, or that is not text is refused", async () => {
  const bad = Buffer.from([0x22, 0xff, 0x22]);
  for (const answer of [file(body), file(body, sha("other")), file(bad, createHash("sha256").update(bad).digest("hex"))]) {
    const got = await read(answer);
    assert.deepEqual([got.kind, got.data], ["malformed", undefined]);
  }
});
test("refusals and lost answers keep their own kind", async () => {
  for (const [status, kind] of [[401, "signed_out"], [403, "denied"], [404, "not_found"], [503, "unavailable"]]) {
    assert.equal((await read(() => Response.json({ error: "x" }, { status }))).kind, kind);
  }
  assert.equal((await read(() => { throw new TypeError("network"); })).kind, "unavailable");
  const cut = new ReadableStream({ start(stream) { stream.enqueue(Buffer.from("{")); stream.error(new Error("cut")); } });
  assert.equal((await read(() => new Response(cut, { headers: { "x-content-sha256": sha(body) } }))).kind, "unavailable");
});
test("a long result is cut between whole characters and says so", () => {
  assert.deepEqual(resultStart(body), { text: body, whole: true });
  assert.deepEqual(resultStart("a".repeat(4_000)).whole, true);
  const long = resultStart("😀".repeat(4_001));
  assert.deepEqual([long.whole, [...long.text].length, long.text.isWellFormed()], [false, 4_000, true]);
});
