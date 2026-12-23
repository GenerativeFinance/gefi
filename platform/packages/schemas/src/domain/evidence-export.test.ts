import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bytesDigest } from "./common";
import { CONTENTS_PATH, buildEvidenceExport, verifyEvidenceExport, type ExportMember } from "./evidence-export";

// #1267 PR 1: deterministic ustar export, contents manifest with digest-only artifacts, and the offline verifier.
const text = (s: string) => new TextEncoder().encode(s);
const bundleDigest = "d".repeat(64);
const members = (): ExportMember[] => [
  { path: "summary.md", role: "summary", bundleItem: null, bytes: text("# Synthetic pack\n\nAnalysis, not investment advice. Inputs as labelled.\n") },
  { path: "records/manifest.json", role: "record", bundleItem: 2, bytes: text('{"manifestId":"synthetic"}\n') },
  { path: "bundle.json", role: "bundle", bundleItem: null, bytes: text('{"bundle":"synthetic"}\n') },
  { path: "artifacts/output.json", role: "artifact", bundleItem: 8, bytes: text('{"npvMinor":"12500"}\n') },
  { path: "artifacts/licensed.json", role: "artifact", bundleItem: 8,
    withheld: { sha256: "e".repeat(64), bytes: 2048, snapshotId: "snapshot-a", reason: "dataset_use_not_permitted:derived_artifact" } },
];
const offsetOf = (archive: Uint8Array, needle: string) => {
  const bytes = text(needle);
  for (let i = 0; i <= archive.length - bytes.length; i++) if (bytes.every((b, j) => archive[i + j] === b)) return i;
  throw new Error(`not found: ${needle}`);
};
const flip = (archive: Uint8Array, at: number) => { const copy = Uint8Array.from(archive); copy[at] ^= 0x01; return copy; };

describe("evidence export archive", () => {
  it("is byte-identical for the same members in any order, and differs when a member changes", async () => {
    const a = await buildEvidenceExport({ bundleDigest, members: members() });
    const b = await buildEvidenceExport({ bundleDigest, members: members().reverse() });
    expect(b.sha256).toBe(a.sha256);
    expect(b.archive).toEqual(a.archive);
    expect(a.archive.byteLength % 512).toBe(0);
    const changed = members(); (changed[1] as { bytes: Uint8Array }).bytes = text('{"manifestId":"other"}\n');
    expect((await buildEvidenceExport({ bundleDigest, members: changed })).sha256).not.toBe(a.sha256);
  });
  it("lists contents first and in fixed role order, and keeps a withheld artifact out as a digest with its reason", async () => {
    const { contents, archive } = await buildEvidenceExport({ bundleDigest, members: members() });
    expect(contents.members.map((m) => [m.role, m.path, m.inclusion])).toEqual([
      ["bundle", "bundle.json", "included"], ["record", "records/manifest.json", "included"],
      ["artifact", "artifacts/licensed.json", "digest_only"], ["artifact", "artifacts/output.json", "included"],
      ["summary", "summary.md", "included"],
    ]);
    expect(contents.members[2]).toMatchObject({ snapshotId: "snapshot-a", reason: "dataset_use_not_permitted:derived_artifact", bytes: 2048 });
    expect(offsetOf(archive, CONTENTS_PATH)).toBe(0);
    expect(() => offsetOf(archive, "artifacts/licensed.json\0")).toThrow("not found");
    expect(contents.members[3]!.sha256).toBe(await bytesDigest(text('{"npvMinor":"12500"}\n')));
  });
  it("accepts the unmodified archive, with and without the recorded contents digest", async () => {
    const built = await buildEvidenceExport({ bundleDigest, members: members() });
    expect(await verifyEvidenceExport(built.archive)).toMatchObject({ ok: true, sha256: built.sha256, contentsSha256: built.contentsSha256 });
    expect(await verifyEvidenceExport(built.archive, { expectedContentsSha256: built.contentsSha256 })).toMatchObject({ ok: true });
  });
  it("names the altered member for a one-byte change in each member role", async () => {
    const built = await buildEvidenceExport({ bundleDigest, members: members() });
    const anchored = { expectedContentsSha256: built.contentsSha256 };
    const cases: [string, string][] = [
      ['{"bundle":"synthetic"}', "bundle.json"], ['{"manifestId":"synthetic"}', "records/manifest.json"],
      ['{"npvMinor":"12500"}', "artifacts/output.json"], ["Analysis, not investment advice", "summary.md"],
    ];
    for (const [content, path] of cases) {
      const result = await verifyEvidenceExport(flip(built.archive, offsetOf(built.archive, content) + 3), anchored);
      expect(result, path).toEqual({ ok: false, item: path, error: "export_member_digest_mismatch" });
    }
    // The contents manifest: a self-consistent edit (the withheld reason) is caught by the recorded digest; a
    // non-canonical one without it.
    const reason = offsetOf(built.archive, "dataset_use_not_permitted");
    expect(await verifyEvidenceExport(flip(built.archive, reason), anchored)).toEqual({ ok: false, item: CONTENTS_PATH, error: "export_contents_digest_mismatch" });
    expect(await verifyEvidenceExport(flip(built.archive, offsetOf(built.archive, '{"bundleDigest"')))).toMatchObject({ ok: false, item: CONTENTS_PATH });
  });
  it("names the member for a changed header, padding byte or path, and refuses a changed trailer", async () => {
    const built = await buildEvidenceExport({ bundleDigest, members: members() });
    const bundleHeader = offsetOf(built.archive, "bundle.json\0");
    expect(await verifyEvidenceExport(flip(built.archive, bundleHeader + 136))).toEqual({ ok: false, item: "bundle.json", error: "export_header_invalid" });
    const padding = offsetOf(built.archive, '{"bundle":"synthetic"}\n') + 30;
    expect(await verifyEvidenceExport(flip(built.archive, padding))).toEqual({ ok: false, item: "bundle.json", error: "export_member_padding" });
    expect((await verifyEvidenceExport(flip(built.archive, bundleHeader))).ok).toBe(false);
    expect(await verifyEvidenceExport(flip(built.archive, built.archive.length - 1))).toEqual({ ok: false, item: "archive", error: "export_archive_trailer" });
    expect(await verifyEvidenceExport(built.archive.subarray(0, built.archive.length - 512))).toMatchObject({ ok: false, item: "archive" });
  });
  it("refuses unsafe paths, a reserved path and a missing bundle member", async () => {
    for (const path of ["../escape.json", "/abs.json", "a/./b.json", "x".repeat(101), CONTENTS_PATH]) {
      const list = members(); (list[1] as { path: string }).path = path;
      await expect(buildEvidenceExport({ bundleDigest, members: list }), path).rejects.toThrow();
    }
    await expect(buildEvidenceExport({ bundleDigest, members: members().filter((m) => m.role !== "bundle") })).rejects.toThrow("export_bundle_member_required");
  });
});


describe("offline evidence verifier command", () => {
  const platform = fileURLToPath(new URL("../../../../", import.meta.url));
  // Each test starts four to seven Node processes in sequence, which can pass Vitest's 5 s default on a busy runner.
  // Every process keeps its own 10 s limit below.
  const commandTestTimeout = 30_000;

  function invoke(...args: string[]) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [
      "--import", "./apps/web/scripts/ts-extension-hook.mjs", "scripts/verify-evidence-export.mts", ...args,
    ], { cwd: platform, encoding: "utf8", timeout: 10_000 });
    if (error) throw error;
    return { status, stdout, stderr };
  }

  it("accepts a local archive without an anchor and checks an independently supplied contents digest", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gefi-evidence-cli-"));
    try {
      const archive = join(dir, "synthetic pack.tar");
      const built = await buildEvidenceExport({ bundleDigest, members: members() });
      writeFileSync(archive, built.archive);
      const unanchored = invoke(archive);
      expect(unanchored.status, unanchored.stderr).toBe(0);
      expect(JSON.parse(unanchored.stdout)).toMatchObject({
        ok: true, anchored: false, sha256: built.sha256, contentsSha256: built.contentsSha256, bundleDigest,
      });

      const anchored = invoke("--contents-sha256", built.contentsSha256, archive);
      expect(anchored.status, anchored.stderr).toBe(0);
      expect(JSON.parse(anchored.stdout)).toMatchObject({ ok: true, anchored: true });
      const wrong = invoke(archive, "--contents-sha256", "0".repeat(64));
      expect(wrong.status).toBe(1);
      expect(JSON.parse(wrong.stdout)).toEqual({ ok: false, item: CONTENTS_PATH, error: "export_contents_digest_mismatch" });

      writeFileSync(archive, flip(built.archive, offsetOf(built.archive, '{"npvMinor":"12500"}') + 13));
      const altered = invoke(archive);
      expect(altered.status).toBe(1);
      expect(JSON.parse(altered.stdout)).toEqual({
        ok: false, item: "artifacts/output.json", error: "export_member_digest_mismatch",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, commandTestTimeout);

  it("refuses malformed arguments and gives a structured result for a missing archive", () => {
    for (const args of [[], ["one.tar", "two.tar"], ["one.tar", "--unknown"], ["one.tar", "--contents-sha256"],
      ["one.tar", "--contents-sha256", "invalid"],
      ["one.tar", "--contents-sha256", "0".repeat(64), "--contents-sha256", "1".repeat(64)]]) {
      const result = invoke(...args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("usage:");
      expect(result.stdout).toBe("");
    }
    const dir = mkdtempSync(join(tmpdir(), "gefi-evidence-cli-missing-"));
    try {
      const missing = invoke(join(dir, "missing.tar"));
      expect(missing.status).toBe(1);
      expect(JSON.parse(missing.stdout)).toEqual({ ok: false, item: "archive", error: "export_archive_unreadable" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, commandTestTimeout);
});
