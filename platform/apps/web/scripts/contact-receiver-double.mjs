// A local stand-in for the contact service, for tests only (#2327). It keeps one copy per request ID, as
// docs/operations/contact-request-contract.md asks. Only fictional details reach it, and it writes nothing anywhere.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

/** `behave` changes one answer: "lose" takes the request and never answers, "refuse" answers 400, "silent" gives no reference. */
export async function contactReceiver({ deduplicates = true, port = 0 } = {}) {
  const accepted = [], calls = [], open = new Set();
  const state = { behave: "accept" };
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text), digest = createHash("sha256").update(text).digest("hex");
    calls.push({ key: request.headers["idempotency-key"], body });
    const answer = (status, value) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (state.behave === "refuse") return answer(400, { error: "refused" });
    if (state.behave === "error") return answer(500, {});
    if (state.behave === "redirect") return response.writeHead(302, { location: "/" }).end();
    const held = deduplicates ? accepted.find((item) => item.id === body.requestId) : undefined;
    if (held && held.digest !== digest) return answer(409, { error: "request_id_reused" });
    const record = held ?? { id: body.requestId, digest, body, reference: `T-${accepted.length + 1}` };
    if (!held) accepted.push(record);
    if (state.behave === "lose") { open.add(response); return; }
    if (state.behave === "slow") await new Promise((done) => { state.release = done; });
    answer(200, state.behave === "silent" ? {} : { reference: record.reference });
  });
  await new Promise((ready) => server.listen(port, "127.0.0.1", ready));
  return { accepted, calls, state, endpoint: `http://127.0.0.1:${server.address().port}/contact`,
    close: () => { open.forEach((response) => response.destroy()); server.closeAllConnections(); return new Promise((done) => server.close(done)); } };
}
