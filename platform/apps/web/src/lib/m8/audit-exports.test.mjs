// What the audit export page says, how it goes on after a lost connection, and how it checks a saved export (#1557).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { freezeExport } from "@gefi/schemas/domain/audit-export";
import { checkExport, exportResponse, explainAudit, grantStanding, joinPage, mayResume, savedText } from "./audit-exports.ts";

const source = (file) => readFileSync(new URL(`../../../../api/src/${file}`, import.meta.url), "utf8");
const hash = (n) => n.toString(16).padStart(64, "0"), org = "15570000-0000-4000-8000-000000000001", id = "15570000-0000-4000-8000-000000000002";
const events = Array.from({ length: 5 }, (_, i) => ({ sequence: i + 1, previousHash: hash(i), hash: hash(i + 1), organizationId: org, actorId: "a", actorRole: "analyst", kind: "synthetic.recorded", subjectType: i === 4 ? "job" : "project", subjectId: `s-${i}`, result: "recorded", createdAt: `2026-01-0${i + 1}T00:00:00.000Z`, payload: { secret: "RESTRICTED" } }));
const grant = { grantId: id, auditorId: "auditor", organizationId: org, policyRevision: "policy-1", from: "2026-01-01T00:00:00Z", until: "2026-03-01T00:00:00Z", revokedAt: null, subjectTypes: ["project"], pageLimit: 2 };
const frozen = await freezeExport(events, { exportId: id, organizationId: org, auditorId: "auditor", now: "2026-02-01T00:00:00.000Z", filter: { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null }, grant, protectedSubjectIds: [] });

test("every refusal of the service has a sentence", () => {
  const service = source("audit-exports.ts") + source("audit-export-routes.ts");
  const codes = [...service.matchAll(/(?:\bno|new Error|AccessError)\((?:\d+, )?"([a-z_]+)"\)|error: "([a-z_]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.ok(codes.length > 12, `${codes.length} codes found`);
  for (const code of [...codes, ...["revoked", "expired", "record_protected", "policy_changed", "request_invalid", "source_changed"].map((name) => `audit_export_${name}`)]) assert.ok(!explainAudit(code).includes("The service answered"), code);
});

test("an export read through the page's contract still verifies, and holds no content", async () => {
  const parsed = exportResponse.parse({ id, grantId: id, manifest: frozen.manifest, manifestDigest: frozen.manifestDigest }), text = savedText(parsed, frozen.rows);
  assert.deepEqual(await checkExport(text, ` ${frozen.manifestDigest.toUpperCase()} `), { ok: true, coverage: "authorized_subset", rows: 4 });
  assert.doesNotMatch(text, /RESTRICTED|s-0/);
});

test("a changed, shortened, reordered or foreign export is named as such", async () => {
  const file = (change) => { const copy = JSON.parse(savedText(frozen, frozen.rows)); change(copy); return JSON.stringify(copy); };
  const problems = async (text, digest = frozen.manifestDigest) => { const result = await checkExport(text, digest); assert.equal(result.ok, false); return result.problems.join(" "); };
  assert.match(await problems(file((f) => { f.rows[1].result = "denied"; })), /This record was changed: number 2\./);
  assert.match(await problems(file((f) => { f.rows.pop(); })), /end of the export is missing/);
  assert.match(await problems(file((f) => { f.rows.splice(1, 1); })), /out of order from number 2\./);
  assert.match(await problems(file((f) => { f.manifest.coverage = "full_history"; })), /description of the export was changed/);
  // The digest inside the file proves nothing: only the one noted apart from it counts.
  assert.match(await problems(file(() => {}), hash(1)), /of another export/);
  for (const text of ["", "null", "[]", "{}", '"x"']) assert.match(await problems(text), /cannot be read|not an audit export/);
});

test("pages join only without a gap or a repeat, and only a lost connection may be resumed", () => {
  const [a, b, c, d] = frozen.rows;
  assert.deepEqual(joinPage([], { rows: [a, b], next: 2 }), [a, b]);
  assert.deepEqual(joinPage([a, b], { rows: [c, d], next: null }), [a, b, c, d]);
  assert.deepEqual(joinPage([], { rows: [], next: null }), []);
  for (const [held, page] of [[[a], { rows: [c], next: null }], [[a, b], { rows: [b, c], next: null }], [[a], { rows: [b], next: 1 }], [[a], { rows: [], next: 1 }]]) assert.equal(joinPage(held, page), null);
  assert.ok(mayResume(0, "control_api_unavailable") && mayResume(503, "audit_exports_unavailable") && mayResume(429, "rate_limited"));
  for (const [status, code] of [[403, "audit_export_revoked"], [404, "not_found"], [503, "audit_export_source_changed"], [502, "unexpected_response_shape"]]) assert.equal(mayResume(status, code), false, code);
});

test("access counts only between its dates and until someone ends it", () => {
  const at = (day) => Date.parse(`${day}T00:00:00Z`);
  assert.equal(grantStanding(grant, at("2025-12-31")), "later");
  assert.equal(grantStanding(grant, at("2026-01-01")), "active");
  assert.equal(grantStanding(grant, at("2026-03-01")), "expired");
  assert.equal(grantStanding({ ...grant, revokedAt: "2026-01-02T00:00:00Z" }, at("2026-01-03")), "ended");
});
