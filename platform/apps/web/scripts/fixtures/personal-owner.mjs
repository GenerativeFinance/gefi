// A fake owner API for the personal routes described in docs/personal-workspace.md (#1256). It stands in for the owner
// API so the web page can be checked without one; it is not the owner API and proves nothing about it. Identity is
// simulated: a bearer word names a person. Everything is held in memory and every figure is synthetic.
//
// src/lib/m8/personal-workspace.test.mjs starts this server and checks every answer against the shared shapes in
// @gefi/schemas/domain/personal-workspace, and its figures against packages/calc/src/example-runway.vectors.json,
// so the fake cannot drift from the contract without a failing test. Plain Node: no TypeScript import here.
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

export const ENGINE = "example-runway-1";
export const NOTICE_VERSION = "pilot-notice-1";
export const INPUT_IDS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"];
export const WORKSPACE_LIMIT = 25;
export const RUN_VERSION_LIMIT = 200;
/** Simulated people. The word after "Bearer " is the whole identity; no real sign-in is involved. */
export const PEOPLE = { "person-a": "simulated-subject-a", "person-b": "simulated-subject-b" };
/** How the fake deployment is set: "on", or one of the refusals a real deployment can give. */
export const MODES = {
  on: null,
  demo: [409, "authenticated_mode_required"],
  no_store: [503, "personal_workspace_unavailable"],
  store_failed: [503, "personal_store_failed"],
  off: [403, "personal_workspace_not_offered"],
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (month) => `${MONTHS[(month - 1) % 12]} ${2027 + Math.floor((month - 1) / 12)}`;
const sha = (domain, value) => createHash("sha256").update(`gefi/fake-personal-owner/${domain}\0${JSON.stringify(value)}`).digest("hex");
const exactKeys = (value, keys) => typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

/** The same arithmetic and order as exampleRunway in @gefi/calc: 24 months, no rounding inside the calculation. */
export function summarize(inputs) {
  let cash = inputs["A-01"], sum = 0, firstNegativeMonth = null;
  const monthEndCash = [];
  for (let m = 1; m <= 24; m++) {
    const net = inputs["A-02"] * (1 + inputs["A-03"]) ** (m - 1) * inputs["A-04"] - inputs["A-05"] * (1 + inputs["A-06"]) ** (m - 1);
    cash += net;
    sum += net;
    monthEndCash.push(cash);
    if (cash < 0 && firstNegativeMonth === null) firstNegativeMonth = m;
  }
  return {
    monthEndCash,
    summary: {
      horizonMonths: 24,
      runwayMonths: firstNegativeMonth === null ? null : firstNegativeMonth - 1,
      firstNegativeMonth,
      firstNegativeLabel: firstNegativeMonth === null ? null : monthLabel(firstNegativeMonth),
      closingLabel: monthLabel(24),
      closingCash: cash,
      reconciles: Math.abs(inputs["A-01"] + sum - cash) < 0.5,
    },
  };
}

function validInputs(value) {
  if (!exactKeys(value, INPUT_IDS)) return false;
  return INPUT_IDS.every((id) => {
    const n = value[id];
    if (typeof n !== "number" || !Number.isFinite(n) || Object.is(n, -0)) return false;
    if (id === "A-01" || id === "A-02" || id === "A-05") return n >= 0 && n <= 1e12;
    return id === "A-04" ? n >= 0 && n <= 1 : n > -1 && n <= 1;
  });
}

/** "invalid" for a body the contract refuses, "notice" for an out-of-date notice version, else null. */
function saveProblem(body) {
  if (typeof body !== "object" || body === null) return "invalid";
  if (typeof body.noticeVersion === "string" && /^pilot-notice-[1-9][0-9]{0,5}$/.test(body.noticeVersion) && body.noticeVersion !== NOTICE_VERSION) return "notice";
  const keys = ["engine", "inputs", "dataClass", "noticeVersion", "consent", ...(Object.hasOwn(body, "basedOn") ? ["basedOn"] : [])];
  if (!exactKeys(body, keys) || body.engine !== ENGINE || body.dataClass !== "synthetic" || body.noticeVersion !== NOTICE_VERSION) return "invalid";
  if (!exactKeys(body.consent, ["copies", "destination"]) || body.consent.copies !== "six_inputs" || body.consent.destination !== "my_workspace") return "invalid";
  if (!validInputs(body.inputs)) return "invalid";
  if (Object.hasOwn(body, "basedOn")) {
    const based = body.basedOn;
    if (!exactKeys(based, ["runId", "version"]) || typeof based.runId !== "string" || !/^RUN-(?:(?!0000)[0-9]{4}|[1-9][0-9]{4,8})$/.test(based.runId)) return "invalid";
    if (!Number.isInteger(based.version) || based.version < 1 || based.version > 1_000_000) return "invalid";
  }
  return null;
}

export function personalOwner({ mode = "on", workspaceLimit = WORKSPACE_LIMIT, start = Date.UTC(2026, 11, 25, 9, 30, 0) } = {}) {
  const state = {
    mode, workspaceLimit,
    /** subject → { view, rows: saved versions in save order, keys: Idempotency-Key → { body, answer } } */
    people: new Map(),
    requests: [],
    clock: 0,
  };
  const now = () => new Date(start + 1000 * state.clock++).toISOString();
  const refuse = (status, error) => [status, { error }];

  const view = (row) => ({
    displayId: `RUN-${String(row.runNumber).padStart(4, "0")}`,
    version: row.version,
    recordId: row.recordId,
    engine: ENGINE,
    dataClass: "synthetic",
    savedAt: row.savedAt,
    inputs: { ...row.inputs },
    summary: { ...row.summary },
    inputDigest: row.inputDigest,
    resultDigest: row.resultDigest,
    previousVersion: row.version === 1 ? null : row.version - 1,
    // Calculated again from the stored inputs each time a view is made.
    reproduced: sha("result", summarize(row.inputs)) === row.resultDigest,
  });

  function saveRun(person, key, body) {
    const text = JSON.stringify(body);
    const held = person.keys.get(key);
    if (held) return held.body === text ? [200, held.answer()] : refuse(409, "idempotency_conflict");
    const problem = saveProblem(body);
    if (problem === "notice") return refuse(409, "notice_required");
    if (problem) return refuse(400, "invalid_request");
    if (person.rows.length >= RUN_VERSION_LIMIT) return refuse(409, "run_limit_reached");
    let runNumber, version = 1;
    if (body.basedOn) {
      runNumber = Number(body.basedOn.runId.slice(4));
      const versions = person.rows.filter((row) => row.runNumber === runNumber);
      const latest = versions.at(-1);
      if (!latest || !versions.some((row) => row.version === body.basedOn.version)) return refuse(404, "not_found");
      if (latest.version !== body.basedOn.version) return refuse(409, "version_conflict");
      if (INPUT_IDS.every((id) => latest.inputs[id] === body.inputs[id])) return refuse(409, "unchanged_inputs");
      version = latest.version + 1;
    } else {
      runNumber = Math.max(0, ...person.rows.map((row) => row.runNumber)) + 1;
    }
    const calculated = summarize(body.inputs);
    const inputs = Object.fromEntries(INPUT_IDS.map((id) => [id, body.inputs[id]]));
    const row = Object.freeze({
      runNumber, version, recordId: randomUUID(), savedAt: now(), inputs: Object.freeze(inputs), summary: Object.freeze(calculated.summary),
      inputDigest: sha("inputs", inputs), resultDigest: sha("result", calculated),
    });
    person.rows.push(row);
    person.keys.set(key, { body: text, answer: () => view(row) });
    return [201, view(row)];
  }

  /** One request. `authorization` is the header value; `body` is the parsed JSON body or undefined. */
  function handle(method, path, { authorization, idempotencyKey } = {}, body) {
    state.requests.push({ method, path, authorization: authorization ?? null, idempotencyKey: idempotencyKey ?? null });
    if (path !== "/v1/personal" && !path.startsWith("/v1/personal/")) return [404, "Not Found"];
    // The order a real deployment would use: what the deployment offers first, then who is asking.
    const refusal = MODES[state.mode];
    if (refusal) return refuse(...refusal);
    const subject = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
    if (!subject || !Object.hasOwn(PEOPLE, subject)) return refuse(401, "session_required");
    const route = path.slice("/v1/personal".length);
    const person = state.people.get(PEOPLE[subject]);
    const write = method === "POST";
    if (write && (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9-]{8,128}$/.test(idempotencyKey))) return refuse(400, "idempotency_key_required");

    if (route === "/workspace" && method === "GET") return person ? [200, person.view] : refuse(404, "not_found");
    if (route === "/workspace" && write) {
      if (!exactKeys(body, ["noticeVersion"])) return refuse(400, "invalid_request");
      if (body.noticeVersion !== NOTICE_VERSION) return refuse(409, "notice_required");
      if (person) return [200, person.view]; // one for each person; a repeat returns the same one
      if (state.people.size >= state.workspaceLimit) return refuse(403, "workspace_limit_reached");
      const made = { view: { workspaceId: randomUUID(), name: "My workspace", visibility: "only_you", dataClass: "synthetic", noticeVersion: NOTICE_VERSION, createdAt: now() }, rows: [], keys: new Map() };
      state.people.set(PEOPLE[subject], made);
      return [201, made.view];
    }
    // Without a workspace there is no record to name, so every run route answers as for an unknown record.
    if (!person) return refuse(404, "not_found");
    if (route === "/runs" && write) return saveRun(person, idempotencyKey, body);
    if (method !== "GET") return refuse(404, "not_found");
    if (route === "/runs") {
      const latest = new Map(person.rows.map((row) => [row.runNumber, row]));
      return [200, { runs: [...latest.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.runNumber - a.runNumber).map(view) }];
    }
    const named = /^\/runs\/(RUN-[0-9]{4,9})(?:\/versions\/([1-9][0-9]{0,6}))?$/.exec(route);
    if (!named) return refuse(404, "not_found");
    const versions = person.rows.filter((row) => `RUN-${String(row.runNumber).padStart(4, "0")}` === named[1]);
    if (!versions.length) return refuse(404, "not_found");
    if (named[2] === undefined) return [200, { runs: versions.map(view) }];
    const row = versions.find((candidate) => candidate.version === Number(named[2]));
    return row ? [200, view(row)] : refuse(404, "not_found");
  }

  return { state, handle, setMode(next) { if (!Object.hasOwn(MODES, next)) throw new Error(`unknown mode ${next}`); state.mode = next; } };
}

/** The fake as an HTTP server on a free local port. Bodies over 16 KiB are refused, as the proposed routes would. */
export async function startPersonalOwner(options) {
  const owner = personalOwner(options);
  const server = createServer(async (request, response) => {
    const send = (status, body) => {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      response.writeHead(status, { "content-type": typeof body === "string" ? "text/plain" : "application/json", "cache-control": "private, no-store" });
      response.end(text);
    };
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size <= 16 * 1024) chunks.push(chunk);
    }
    if (size > 16 * 1024) return send(413, { error: "payload_too_large" });
    let body;
    if (chunks.length) {
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(400, { error: "invalid_request" }); }
    }
    return send(...owner.handle(request.method, new URL(request.url, "http://fake").pathname,
      { authorization: request.headers.authorization, idempotencyKey: request.headers["idempotency-key"] }, body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { owner, server, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
