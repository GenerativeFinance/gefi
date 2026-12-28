import { createHash, randomUUID } from "node:crypto";
import { CreateReportRequest, NewReportVersionRequest, ReportList, ReportVersionView, SELF_CHECK_IDS, SelfCheckRequest } from "@gefi/schemas/domain/personal-report";

/**
 * A stand-in for the draft routes. It keeps choices only, answers in the contract's shapes (checked with the
 * contract's own schema as each answer is made) and follows the rules a client can meet: one record for a request
 * key, a new version only on the latest one, no audience but "Only you". A self-check opens the file of that one version.
 * The file here holds fictional figures; `state.file` changes its bytes after its digest was made.
 */
export function draftService({ versions = ["RUN-0001/1", "RUN-0001/2", "RUN-0002/1"] } = {}) {
  const state = { requests: [], drafts: [], keys: new Map(), next: [], signedIn: true, workspace: true, erased: new Set(), clock: 0, checks: new Map(), file: (text) => text };
  const view = (row) => ReportVersionView.parse({
    displayId: row.displayId, version: row.version, recordId: row.recordId, state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
    source: { runId: row.runId, version: row.runVersion, recordId: row.runRecordId, resultDigest: "c".repeat(64), erased: state.erased.has(row.runId) },
    contents: row.contents, savedAt: row.savedAt, previousVersion: row.version === 1 ? null : row.version - 1, selfCheck: state.checks.get(row.recordId) ?? null,
    export: state.erased.has(row.runId) || !state.checks.has(row.recordId) ? { available: false, reason: state.erased.has(row.runId) ? "run_erased" : "self_check_required" } : { available: true },
  });
  const refuse = (status, error) => [status, { error }];
  function handle(method, path, { idempotencyKey } = {}, body) {
    state.requests.push({ method, path, idempotencyKey: idempotencyKey ?? null, body });
    if (state.next.length) return state.next.shift();
    if (!state.signedIn) return refuse(401, "session_required");
    if (!state.workspace) return refuse(404, "not_found");
    const one = /^\/v1\/personal\/reports\/(RPT-[0-9]{4,9})\/versions\/([1-9][0-9]*)\/(self-check|export)$/.exec(path);
    if (one) {
      const row = state.drafts.find((draft) => draft.displayId === one[1] && draft.version === Number(one[2]));
      if (!row) return refuse(404, "not_found");
      if (state.erased.has(row.runId)) return refuse(409, "run_erased");
      if (one[3] === "self-check") {
        if (method !== "POST" || !SelfCheckRequest.safeParse(body).success) return refuse(400, "invalid_request");
        const repeat = state.checks.has(row.recordId);
        if (!repeat) state.checks.set(row.recordId, { checkedAt: new Date(Date.UTC(2026, 11, 25, 11, 0, state.clock++)).toISOString(), checks: [...SELF_CHECK_IDS] });
        return [repeat ? 200 : 201, view(row)];
      }
      if (!state.checks.has(row.recordId)) return refuse(409, "self_check_required");
      const text = `${JSON.stringify({ reportKind: "private report", report: { displayId: row.displayId, version: row.version, recordId: row.recordId } }, null, 2)}\n`;
      return [200, state.file(text), { "x-content-sha256": createHash("sha256").update(text).digest("hex") }];
    }
    const named = /^\/v1\/personal\/reports(?:\/(RPT-[0-9]{4,9})(\/versions)?)?$/.exec(path);
    if (!named) return refuse(404, "not_found");
    const [, reportId, versionsPath] = named;
    const mine = reportId ? state.drafts.filter((row) => row.displayId === reportId) : [];
    if (method === "GET" && !versionsPath) {
      if (reportId) return mine.length ? [200, ReportList.parse({ reports: mine.map(view) })] : refuse(404, "not_found");
      const latest = new Map(state.drafts.map((row) => [row.displayId, row]));
      return [200, ReportList.parse({ reports: [...latest.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt)).map(view) })];
    }
    if (method !== "POST" || (reportId && !versionsPath)) return refuse(404, "not_found");
    if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9-]{8,128}$/.test(idempotencyKey)) return refuse(400, "idempotency_key_required");
    const text = JSON.stringify([path, body]);
    const earlier = state.keys.get(idempotencyKey);
    if (earlier) return earlier.text === text ? [200, view(earlier.row)] : refuse(409, "idempotency_conflict");
    if (reportId && !mine.length) return refuse(404, "not_found");
    if (typeof body?.audience === "string" && body.audience !== "only_you") return refuse(409, "audience_unavailable");
    const parsed = (reportId ? NewReportVersionRequest : CreateReportRequest).safeParse(body);
    if (!parsed.success) return refuse(400, "invalid_request");
    const latest = mine.at(-1);
    if (latest && parsed.data.basedOn !== latest.version) return mine.some((row) => row.version === parsed.data.basedOn) ? refuse(409, "version_conflict") : refuse(404, "not_found");
    const { runId, version } = parsed.data.source;
    if (!versions.includes(`${runId}/${version}`)) return refuse(404, "not_found");
    if (state.erased.has(runId)) return refuse(409, "run_erased");
    if (latest && latest.runId === runId && latest.runVersion === version && latest.contents.join() === parsed.data.contents.join()) return refuse(409, "unchanged_report");
    const row = { displayId: reportId ?? `RPT-${String(new Set(state.drafts.map((draft) => draft.displayId)).size + 1).padStart(4, "0")}`, version: (latest?.version ?? 0) + 1,
      recordId: randomUUID(), runId, runVersion: version, runRecordId: randomUUID(), contents: parsed.data.contents,
      savedAt: new Date(Date.UTC(2026, 11, 25, 10, 0, state.clock++)).toISOString() };
    state.drafts.push(row);
    state.keys.set(idempotencyKey, { text, row });
    return [201, view(row)];
  }
  const fetcher = async (input, init = {}) => {
    const [status, body, more] = handle(init.method ?? "GET", input.replace("/api/control", ""), { idempotencyKey: init.headers?.["idempotency-key"] }, init.body ? JSON.parse(init.body) : undefined);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...more } });
  };
  return { state, handle, fetcher, writes: () => state.requests.filter((request) => request.method !== "GET") };
}
