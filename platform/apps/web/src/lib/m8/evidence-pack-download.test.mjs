import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { buildEvidenceExport } from "@gefi/schemas/domain/evidence-export";
import { forwardControlRequest } from "../control-proxy.ts";
import { checkArchive, contentsRows, downloadPack, EXPORT_REFUSALS, readUstar, verifierCommand, verifyPack } from "./evidence-pack-download.ts";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Minimal deterministic ustar writer for the tests: zero mtime, uid and gid. */
function ustar(files) {
  const blocks = [];
  for (const [name, text] of files) {
    const data = Buffer.from(text);
    const header = Buffer.alloc(512);
    header.write(name, 0, "utf8");
    header.write("0000644\0", 100); header.write("0000000\0", 108); header.write("0000000\0", 116);
    header.write(data.length.toString(8).padStart(11, "0") + "\0", 124); header.write("00000000000\0", 136);
    header.write("        ", 148); header.write("0", 156); header.write("ustar\0", 257); header.write("00", 263);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return new Uint8Array(Buffer.concat(blocks));
}

const archive = ustar([["bundle.json", '{"items":12}'], ["ic-summary.md", "# Summary\n"]]);
const respond = (bytes, digest = sha(bytes), status = 200) =>
  new Response(bytes, { status, headers: digest ? { "x-content-sha256": digest } : {} });

test("matching bytes are offered; the digest is checked against the bytes received", async () => {
  const result = await checkArchive(respond(archive));
  assert.equal(result.kind, "verified");
  assert.equal(result.sha256, sha(archive));
  assert.deepEqual(result.bytes, archive);
});

test("a digest mismatch is shown and the file is not offered", async () => {
  const tampered = archive.slice();
  tampered[600] ^= 1;
  const result = await checkArchive(respond(tampered, sha(archive)));
  assert.equal(result.kind, "digest_mismatch");
  assert.equal(result.title, "Digest mismatch · the file is not offered");
  assert.equal(result.header, sha(archive));
  assert.equal(result.computed, sha(tampered));
  assert.equal("bytes" in result, false);
});

test("a missing header, an unapproved archive, an oversize body and an error answer offer nothing", async () => {
  assert.equal((await checkArchive(respond(archive, null))).kind, "digest_header_missing");
  assert.equal((await checkArchive(respond(archive), "f".repeat(64))).kind, "approved_digest_mismatch");
  assert.equal((await checkArchive(respond(archive), null, 100)).kind, "size_limit");
  const titles = await Promise.all(Object.keys(EXPORT_REFUSALS).map(async (error) => {
    const refused = await checkArchive(Response.json({ error }, { status: 403 }));
    assert.deepEqual([refused.kind, "bytes" in refused], ["unavailable", false]);
    return refused.title;
  }));
  assert.deepEqual(titles, ["Not sent for review", "Review pending", "Rejected", "Stale · a new review is required"].map((title) => `${title} · nothing was downloaded`));
  const unknown = await checkArchive(Response.json({ error: "not_found" }, { status: 404 }));
  assert.deepEqual([unknown.kind, unknown.detail], ["unavailable", "The API answered 404 (not_found)."]);
});

test("the contents manifest uses the #1358 schema: included and digest-only members with rights reasons", async () => {
  const entries = readUstar(archive);
  assert.deepEqual(entries.map((entry) => entry.path), ["bundle.json", "ic-summary.md"]);
  const bundle = Buffer.from('{"items":12}');
  const rows = await contentsRows([
    { path: "bundle.json", role: "bundle", bundleItem: null, sha256: sha(bundle), bytes: bundle.length, inclusion: "included" },
    { path: "artifacts/runway.json", role: "artifact", bundleItem: 9, sha256: "e".repeat(64), bytes: 4096,
      inclusion: "digest_only", snapshotId: "DS-0102", reason: "Dataset snapshot does not permit derived_artifact output" },
  ], entries);
  assert.deepEqual(rows.map((row) => [row.disposition, row.memberCheck, row.bundleItem]),
    [["Included", "matches", "Not a bundle item"], ["Digest only", "absent_by_rights", "Bundle item 9 of 12"]]);
  assert.equal(rows[1].rightsReason, "Dataset snapshot does not permit derived_artifact output (dataset snapshot DS-0102)");
  // The provisional field names (disposition, rightsReason, string bundle items) are refused now that #1358 fixed them.
  await assert.rejects(contentsRows([{ path: "bundle.json", role: "bundle", bundleItem: null, sha256: sha(bundle), bytes: bundle.length,
    disposition: "included", rightsReason: null }], entries));
  // A digest-only member needs its reason; a digest-only member may only be an artifact.
  await assert.rejects(contentsRows([{ path: "x", role: "artifact", bundleItem: null, sha256: "e".repeat(64), bytes: 1,
    inclusion: "digest_only", snapshotId: null }], entries));
  await assert.rejects(contentsRows([{ path: "x", role: "bundle", bundleItem: null, sha256: "e".repeat(64), bytes: 1,
    inclusion: "digest_only", snapshotId: null, reason: "r" }], entries));
  const changed = await contentsRows([{ path: "bundle.json", role: "bundle", bundleItem: null, sha256: "0".repeat(64), bytes: bundle.length,
    inclusion: "included" }], entries);
  assert.equal(changed[0].memberCheck, "mismatch");
});

const enc = new TextEncoder();
const pack = () => buildEvidenceExport({ bundleDigest: "b".repeat(64), members: [
  { path: "bundle.json", role: "bundle", bundleItem: null, bytes: enc.encode('{"items":12}') },
  { path: "records/run.json", role: "record", bundleItem: 1, bytes: enc.encode('{"run":"r1"}') },
  { path: "artifacts/output.json", role: "artifact", bundleItem: 9,
    withheld: { sha256: "e".repeat(64), bytes: 4096, snapshotId: "DS-0102", reason: "Snapshot rights do not permit derived_artifact" } },
] });

test("a pack built by the #1358 exporter verifies locally, anchored to its recorded contents digest", async () => {
  const built = await pack();
  const result = await verifyPack(built.archive, built.contentsSha256);
  assert.equal(result.kind, "verified");
  assert.equal(result.sha256, built.sha256);
  assert.equal(result.sha256, sha(built.archive));
  assert.equal(result.contentsSha256, built.contentsSha256);
  assert.equal(result.anchored, true);
  assert.deepEqual(result.rows.map((row) => [row.path, row.disposition, row.memberCheck]), [
    ["bundle.json", "Included", "matches"], ["records/run.json", "Included", "matches"], ["artifacts/output.json", "Digest only", "absent_by_rights"]]);
  assert.equal((await verifyPack(built.archive)).anchored, false);
});

test("an altered member, an unlisted member or an unanchored contents digest is refused and names the item", async () => {
  const built = await pack();
  const text = Buffer.from(built.archive).toString("latin1");
  const altered = built.archive.slice();
  altered[text.indexOf('{"run":"r1"}') + 8] = "2".charCodeAt(0);
  assert.deepEqual(await verifyPack(altered, built.contentsSha256).then((r) => [r.kind, r.item, r.error]),
    ["refused", "records/run.json", "export_member_digest_mismatch"]);
  const other = await buildEvidenceExport({ bundleDigest: "b".repeat(64), members: [
    { path: "bundle.json", role: "bundle", bundleItem: null, bytes: enc.encode("{}") }] });
  const refused = await verifyPack(built.archive, other.contentsSha256);
  assert.deepEqual([refused.kind, refused.item, refused.error], ["refused", "contents.json", "export_contents_digest_mismatch"]);
  assert.equal("rows" in refused, false);
  assert.equal((await verifyPack(built.archive, "not-a-digest")).error, "expected_contents_digest_invalid");
  // A container that is not a #1358 pack (the provisional two-member test archive has no contents.json) is refused.
  assert.equal((await verifyPack(archive)).kind, "refused");
});

test("a corrupted or unsafe archive is rejected by the reader", () => {
  const corrupt = archive.slice();
  corrupt[10] ^= 1;
  assert.throws(() => readUstar(corrupt), /tar_checksum_invalid/);
  assert.throws(() => readUstar(ustar([["../escape", "x"]])), /tar_member_path_invalid/);
  assert.throws(() => readUstar(archive.subarray(0, 600)), /tar_truncated/);
});

const runway = { kind: "valuation_run", id: "run-1" };
const answer = (built, headers = {}) => new Response(built.archive, { headers: { "content-type": "application/x-tar", "x-content-sha256": built.sha256,
  ...(built.contentsSha256 && { "x-contents-sha256": built.contentsSha256 }), ...headers } });

test("a pack is offered only when its bytes, contents and bundle are the ones shown", async () => {
  const built = await pack();
  const paths = [];
  const offered = await downloadPack("project-1", runway, "numerical_validation", "b".repeat(64), async (path) => { paths.push(path); return answer(built); });
  assert.deepEqual(paths, ["/v1/projects/project-1/evidence-exports/valuation_run/run-1?scope=numerical_validation"]);
  assert.deepEqual([offered.kind, offered.anchored, sha(offered.bytes), offered.fileName, offered.command],
    ["verified", true, built.sha256, "evidence-bbbbbbbbbbbbbbbb.tar", `pnpm evidence:verify evidence-bbbbbbbbbbbbbbbb.tar --contents-sha256 ${built.contentsSha256}`]);
  // An API that sends no contents digest: the pack is offered, and marked as not anchored.
  const unanchored = await downloadPack("project-1", runway, "numerical_validation", "b".repeat(64), async () => answer({ archive: built.archive, sha256: built.sha256 }));
  assert.deepEqual([unanchored.kind, unanchored.anchored], ["verified", false]);

  const damaged = built.archive.slice();
  damaged[Buffer.from(damaged).toString("latin1").indexOf('{"run":"r1"}') + 8] = "2".charCodeAt(0);
  for (const [kind, bundleDigest, request] of [
    ["bundle_changed", "c".repeat(64), async () => answer(built)],
    ["digest_mismatch", "b".repeat(64), async () => answer({ ...built, archive: damaged })],
    ["refused", "b".repeat(64), async () => answer({ archive: damaged, sha256: sha(damaged) })],
    ["refused", "b".repeat(64), async () => answer(built, { "x-contents-sha256": "c".repeat(64) })],
    ["refused", "b".repeat(64), async () => answer(built, { "x-contents-sha256": "not-a-digest" })],
    ["unavailable", "b".repeat(64), async () => { throw new TypeError("network"); }],
    ["unavailable", "b".repeat(64), async () => new Response(new ReadableStream({ pull(controller) { controller.error(new Error("cut")); } }), { headers: { "x-content-sha256": built.sha256 } })],
  ]) {
    const result = await downloadPack("project-1", runway, "numerical_validation", bundleDigest, request);
    assert.deepEqual([result.kind, "bytes" in result, "command" in result], [kind, false, false]);
  }
});

// The page reaches the export route through the web proxy.
test("the web proxy passes a whole archive with its byte digest and its contents digest", async (t) => {
  const built = await pack();
  let extra = {};
  t.mock.method(globalThis, "fetch", async () => answer(built, { ...extra, etag: `"sha256-${built.sha256}"`,
    "content-disposition": 'attachment; filename="evidence-bbbbbbbbbbbbbbbb.tar"' }));
  const path = "v1/projects/project-1/evidence-exports/valuation_run/run-1";
  const through = (target = path, method = "GET") => forwardControlRequest(new Request(`http://web.test/api/control/${target}?scope=paper_use`, { method }),
    target.split("/"), { GEFI_MODE: "demo", API_INTERNAL_URL: "http://control.test" });
  const response = await through();
  assert.deepEqual(Object.fromEntries(response.headers), { "cache-control": "no-store", "content-type": "application/x-tar",
    etag: `"sha256-${built.sha256}"`, "x-content-sha256": built.sha256, "x-contents-sha256": built.contentsSha256 });
  const received = await checkArchive(response);
  assert.deepEqual([received.kind, received.contentsSha256], ["verified", built.contentsSha256]);

  // Only the export route's reads, and only a digest.
  for (const [target, method] of [["v1/projects/project-1/evidence-reviews", "GET"], ["v1/projects/project-1/runs/valuation_run/run-1", "GET"], [path, "POST"]]) {
    assert.equal((await through(target, method)).headers.has("x-contents-sha256"), false, `${method} ${target}`);
  }
  extra = { "x-contents-sha256": "not-a-digest" };
  assert.equal((await through()).headers.has("x-contents-sha256"), false);
});

test("the verifier command names the file as the export route does", () => {
  const contents = "c".repeat(64);
  assert.equal(verifierCommand("0123456789abcdef".repeat(4), contents), `pnpm evidence:verify evidence-0123456789abcdef.tar --contents-sha256 ${contents}`);
  assert.throws(() => verifierCommand("pack.tar; rm -rf ~", contents));
  assert.throws(() => verifierCommand("0123456789abcdef".repeat(4), "x; rm -rf ~"));
});
