import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkArchive, contentsRows, readUstar, verifierCommand } from "./evidence-pack-download.ts";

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
  const refused = await checkArchive(Response.json({ error: "review_stale" }, { status: 403 }));
  assert.deepEqual([refused.kind, "bytes" in refused], ["unavailable", false]);
});

test("the contents manifest lists included and digest-only members with rights reasons", async () => {
  const entries = readUstar(archive);
  assert.deepEqual(entries.map((entry) => entry.path), ["bundle.json", "ic-summary.md"]);
  const bundle = Buffer.from('{"items":12}');
  const rows = await contentsRows([
    { path: "bundle.json", role: "bundle", bundleItem: null, sha256: sha(bundle), bytes: bundle.length, disposition: "included", rightsReason: null },
    { path: "artifacts/runway.json", role: "artifact", bundleItem: "output", sha256: "e".repeat(64), bytes: 4096,
      disposition: "digest_only", rightsReason: "Dataset snapshot DS-0102 v3 does not permit derived_artifact output" },
  ], entries);
  assert.deepEqual(rows.map((row) => [row.disposition, row.memberCheck]), [["Included", "matches"], ["Digest only", "absent_by_rights"]]);
  assert.match(rows[1].rightsReason, /derived_artifact/);
  await assert.rejects(contentsRows([{ path: "x", role: "artifact", bundleItem: null, sha256: "e".repeat(64), bytes: 1,
    disposition: "digest_only", rightsReason: null }], entries));
  const changed = await contentsRows([{ path: "bundle.json", role: "bundle", bundleItem: null, sha256: "0".repeat(64), bytes: bundle.length,
    disposition: "included", rightsReason: null }], entries);
  assert.equal(changed[0].memberCheck, "mismatch");
});

test("a corrupted or unsafe archive is rejected by the reader", () => {
  const corrupt = archive.slice();
  corrupt[10] ^= 1;
  assert.throws(() => readUstar(corrupt), /tar_checksum_invalid/);
  assert.throws(() => readUstar(ustar([["../escape", "x"]])), /tar_member_path_invalid/);
  assert.throws(() => readUstar(archive.subarray(0, 600)), /tar_truncated/);
});

test("the verifier command is printed only as documented", () => {
  assert.equal(verifierCommand(null, "pack.tar"), null);
  const documented = { template: "git checkout {commit} && verify {archive}", commit: "1".repeat(40) };
  assert.equal(verifierCommand(documented, "pack.tar"), `git checkout ${"1".repeat(40)} && verify pack.tar`);
  assert.throws(() => verifierCommand(documented, "pack.tar; rm -rf ~"), /verifier_command_invalid/);
});
