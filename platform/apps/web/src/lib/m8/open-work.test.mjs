import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { decisionHref, readOpenWork, recordIn, workItems } from "./open-work.ts";

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`, project = "atlas";
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const serve = (answers) => { globalThis.fetch = async (url) => { const [status, body] = Object.entries(answers).find(([path]) => String(url).endsWith(path))[1]; return Response.json(body, { status }); }; };
const copy = (n, more) => ({ copyId: id(n), audience: "board", periodFrom: "2026-01-01", periodTo: "2026-06-30", purpose: "board-meeting", expiresAt: "2098-01-01T00:00:00Z", state: "available", opened: false, noticeWaiting: false, ...more });
const question = (n, dueAt, overdue) => ({ projectId: project, reportId: id(n), threadId: `t${n}`, dueAt, evidence: "none", overdue });

test("each decision opens exactly its own record", () => {
  assert.equal(decisionHref({ kind: "cash_run", id: id(1), projectId: project }), `/reviews/cash?project=atlas&run=${id(1)}`);
  assert.equal(decisionHref({ kind: "evidence", id: id(2), projectId: project, subject: { kind: "valuation_run", id: id(3), scope: "result" } }), `/reviews/bundle?project=atlas&kind=valuation_run&id=${id(3)}`);
  assert.equal(decisionHref({ kind: "report_copy", id: id(4), projectId: project, reportId: id(5) }), `/reports/institutional?project=atlas&report=${id(5)}`);
  assert.equal(decisionHref({ kind: "funding_package", id: id(6), projectId: project }), `/funding/applications?project=atlas&application=${id(6)}`);
});

test("an address names one record, by UUID or by the name of an application", () => {
  assert.equal(recordIn(`?project=atlas&report=${id(1)}`, "report"), id(1));
  assert.equal(recordIn("?project=atlas&application=pilot", "application"), "pilot");
  for (const search of ["", "?application=", "?application=a&application=b", "?application=../reports", "?application=a%2Fb"]) assert.equal(recordIn(search, "application"), "", search);
});

test("overdue questions come first, and a copy that was opened or has ended does not wait", () => {
  const items = workItems([{ kind: "report", id: id(1), projectId: project, reportId: id(1) }],
    [question(2, "2026-12-30T00:00:00Z", false), question(3, "2026-12-20T00:00:00Z", true)],
    [copy(4), copy(5, { opened: true }), copy(6, { state: "revoked" }), copy(7, { opened: true, noticeWaiting: true })]);
  assert.deepEqual(items.map((item) => item.key), [`question ${id(3)} t3`, `question ${id(2)} t2`, `notice ${id(7)}`, `report ${id(1)}`, `copy ${id(4)}`]);
});

test("a list that failed is named, and nobody signed in means no list", async () => {
  const fine = { "/open-work": [200, { decisions: [] }], "/report-questions": [200, { unread: 0, items: [] }], "/report-copies": [200, { copies: [] }] };
  serve(fine); assert.deepEqual(await readOpenWork(), { kind: "ready", items: [], unread: [] });
  serve({ ...fine, "/report-questions": [500, { error: "x" }] }); assert.deepEqual(await readOpenWork(), { kind: "ready", items: [], unread: ["questions"] });
  serve({ ...fine, "/report-copies": [401, { error: "unauthorized" }] }); assert.deepEqual(await readOpenWork(), { kind: "none" });
  serve({ ...fine, "/open-work": [403, { error: "membership_required" }] }); assert.deepEqual(await readOpenWork(), { kind: "none" });
  serve({ "/open-work": [503, {}], "/report-questions": [503, {}], "/report-copies": [503, {}] }); assert.deepEqual(await readOpenWork(), { kind: "failed" });
});
