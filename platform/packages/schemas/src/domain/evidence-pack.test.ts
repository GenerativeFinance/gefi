import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bytesDigest } from "./common";
import { type EvidenceRecords, buildEvidenceBundle } from "./evidence-bundle";
import { type ExportMember, buildEvidenceExport, readEvidenceExport, verifyEvidenceExport } from "./evidence-export";
import type { ReplayReceipt } from "./replay";
import { type EvidencePackInput, ORIGIN_NOT_RECORDED, PACK_STATEMENT, buildEvidencePack, readEvidencePack } from "./evidence-pack";

// #1267: one approved GF-M31 fixture result as a pack. The cash, runway and startup suites cover stored runs.
const platform = new URL("../../../../", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, platform)));
const json = (path: string) => JSON.parse(new TextDecoder().decode(read(path)));
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const states = { numerical_validation: "approved", scientific_evaluation: "none", research_use: "stale", paper_use: "none" };
const registerRow = json("docs/financial/model-evidence-register.json").models.find((row: { experimentId: string }) => row.experimentId === "GF-M31");

const replay = (originalReceiptId: string, originalAttemptId: string): ReplayReceipt => ({ mode: "exact_replay", status: "passed", requestAttemptId: "replay-a", originalReceiptId,
  originalAttemptId, newAttemptId: "replay-a", manifestId: "a".repeat(64), engineDigest: "b".repeat(64), inputMatch: true, outputMatch: true, outputDigest: "c".repeat(64),
  reason: "exact_output_digest_match", limitations: ["Synthetic"] });

async function pack(changes: Partial<EvidencePackInput> = {}, review: Record<string, unknown> = {}) {
  const { manifest, plan, attempt, result, receipt, report } = json("ci/fixtures/gfm-admission-GF-M31.json");
  const records: EvidenceRecords = { kind: "gfm_experiment", createdBy: "adopter", manifest, plan, attempt, result, receipt, artifact: new TextEncoder().encode(report.content),
    protocol: read("evaluation/gfm_protocols/GF-M31.json"), reproduction: { replayClass: "exact_replay", command: "pnpm evidence:reproduce" }, reviews: [], replays: [replay(receipt.id, attempt.id)] };
  const { subjectDigest } = await buildEvidenceBundle(records);
  const reviewed = { ...records, reviews: [{ id: "review-b", scope: "numerical_validation", decision: "approve", reason: "Recomputed by hand", reviewerId: "reviewer",
    requestedBy: "requester", subjectDigest, decidedAt: "2026-12-23T10:00:00Z", ...review }] };
  const bundle = await buildEvidenceBundle(reviewed);
  const input: EvidencePackInput = { bundle, records: reviewed, scope: "numerical_validation", states, registerRow, withheld: null, ...changes };
  return { bundle, records: reviewed, built: await buildEvidencePack(input) };
}
const memberText = async (archive: Uint8Array, path: string) => text((await readEvidenceExport(archive)).files.get(path)!);

describe("evidence pack", () => {
  it("reads back to the same bundle, and each record member has the digest the bundle references", async () => {
    const { bundle, records, built } = await pack();
    const back = await readEvidencePack(built.archive);
    expect(back.bundle).toEqual(bundle);
    expect(await buildEvidenceBundle(back.records)).toEqual(bundle);
    expect(back.records.artifact).toEqual(records.artifact);
    const referenced = new Set(Object.values(bundle.items).flatMap(item => ("bound" in item ? item.bound.map(ref => ref.sha256) : [])).concat(bundle.replays.map(ref => ref.sha256)));
    const own = new Set(["bundle.json", "records/subject.json", "records/summary.json", "summary.md"]);
    expect(built.contents.members.filter(member => !own.has(member.path)).map(member => [member.path, referenced.has(member.sha256)])).toEqual([
      ["records/attempt.json", true], ["records/manifest.json", true], ["records/plan.json", true], ["records/protocol.json", true], ["records/receipt.json", true],
      ["records/replay-1.json", true], ["records/reproduction.json", true], ["records/result.json", true], ["records/review-1.json", true], ["artifacts/output.json", true]]);
    expect((await pack()).built.sha256).toBe(built.sha256);
  });

  it("names the changed member and will not read an altered pack", async () => {
    const { built } = await pack();
    for (const path of ["bundle.json", "records/result.json", "records/review-1.json", "artifacts/output.json", "summary.md"]) {
      const archive = Uint8Array.from(built.archive), name = new TextEncoder().encode(path + "\0");
      const header = archive.findIndex((_, at) => at % 512 === 0 && name.every((byte, offset) => archive[at + offset] === byte));
      archive[header + 512 + 40]! ^= 1;
      expect(await verifyEvidenceExport(archive), path).toMatchObject({ ok: false, item: path, error: "export_member_digest_mismatch" });
      await expect(readEvidencePack(archive)).rejects.toThrow(`${path}|export_member_digest_mismatch`);
    }
  });

  it("refuses an archive that is whole but names another bundle", async () => {
    const { contents, files } = await readEvidenceExport((await pack()).built.archive);
    const members = contents.members.map((member): ExportMember => ({ ...member, bytes: files.get(member.path)! }));
    const other = await buildEvidenceExport({ bundleDigest: "0".repeat(64), members });
    expect(await verifyEvidenceExport(other.archive)).toMatchObject({ ok: true });
    await expect(readEvidencePack(other.archive)).rejects.toThrow("bundle.json|export_bundle_digest_mismatch");
  });

  it("refuses a summary that no longer says what the records say, although the archive itself is whole", async () => {
    const { contents, files } = await readEvidenceExport((await pack()).built.archive);
    const rebuilt = async (path: string, change: (text: string) => string) => {
      const before = text(files.get(path)!), after = change(before);
      expect(after, path).not.toBe(before);
      const members = contents.members.map((member): ExportMember => ({ ...member, bytes: member.path === path ? new TextEncoder().encode(after) : files.get(member.path)! }));
      const { archive } = await buildEvidenceExport({ bundleDigest: contents.bundleDigest, members });
      expect(await verifyEvidenceExport(archive)).toMatchObject({ ok: true });
      return readEvidencePack(archive);
    };
    await expect(rebuilt("summary.md", s => s.replace("| `paper_use` | none |", "| `paper_use` | approved |"))).rejects.toThrow("summary.md|export_summary_mismatch");
    await expect(rebuilt("summary.md", s => s.replace(/(\| `result\.metrics\.[^|]+\| `)[^`]+/, "$1999999"))).rejects.toThrow("summary.md|export_summary_mismatch");
    // A use shown as approved or rejected needs that decision among the reviews in the archive.
    for (const state of ["approved", "rejected"])
      await expect(rebuilt("records/summary.json", s => s.replace('"paper_use":"none"', `"paper_use":"${state}"`))).rejects.toThrow("records/summary.json|export_review_state_mismatch");
    await expect(rebuilt("records/review-1.json", s => s.replace('"decision":"approve"', '"decision":"reject"'))).rejects.toThrow("records/summary.json|export_review_state_mismatch");
  });

  it("gives every figure its run, field, label and input origin", async () => {
    const { built, bundle, records } = await pack();
    const summary = await memberText(built.archive, "summary.md");
    const { metrics } = records.result as { metrics: { id: string; value: number }[] };
    const rows = summary.split("\n").filter(line => line.startsWith("| `result.metrics."));
    expect(rows).toHaveLength(metrics.length);
    metrics.forEach((metric, index) => {
      expect(rows[index]).toMatch(new RegExp(`^\\| \`result\\.metrics\\.${metric.id}\` \\| \`${metric.value}\` \\| .* \\| Synthetic experiment passed \\| ${ORIGIN_NOT_RECORDED} \\| \\[\\^${index + 1}\\] \\|$`));
      expect(summary).toContain(`[^${index + 1}]: Run \`${bundle.subject.runId}\`, field \`result.metrics.${metric.id}\`.`);
    });
    expect(summary).toContain(PACK_STATEMENT);
    expect(summary).toContain("| `research_use` | stale |");
    expect(summary).toContain("- `logs`: `logs_not_recorded`");
    expect(summary).toContain("pnpm evidence:reproduce <this archive>");
    expect(await memberText((await pack({ registerRow: null })).built.archive, "summary.md")).toContain("| Model evidence label | Evidence not loaded |");
    await expect(pack({ registerRow: { ...registerRow, evidenceState: "production" } })).rejects.toThrow();
  });

  it("keeps a withheld output out, with its digest, snapshot and reason", async () => {
    const { records } = await pack();
    const { built } = await pack({ withheld: { snapshotId: "snapshot-a", reason: "rights_expired" } });
    expect(built.contents.members.find(member => member.role === "artifact")).toEqual({ path: "artifacts/output.json", role: "artifact", bundleItem: 7, inclusion: "digest_only",
      sha256: await bytesDigest(records.artifact!), bytes: records.artifact!.length, snapshotId: "snapshot-a", reason: "rights_expired" });
    expect(text(built.archive)).not.toContain(text(records.artifact!).slice(0, 80));
    const summary = await memberText(built.archive, "summary.md");
    expect(summary).toContain("The output is withheld (`rights_expired`, snapshot `snapshot-a`). Its figures are not shown.");
    expect(summary).not.toContain("result.metrics.");
    expect((await readEvidencePack(built.archive)).records.artifact).toBeUndefined();
  });

  it("does not let recorded text start markup in the summary", async () => {
    const { built } = await pack({}, { reason: "ok\n\n## Approved for live | <img src=x> [link](http://x) `code`" });
    const summary = await memberText(built.archive, "summary.md");
    expect(summary).toContain("Reason: ok \\#\\# Approved for live \\| \\<img src=x\\> \\[link\\](http://x) \\`code\\`");
    expect(summary).not.toMatch(/^## Approved/m);
  });
});
