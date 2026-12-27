import { z } from "zod";
import { Digest, Id, bytesDigest, canonical } from "./common";

/**
 * Evidence export archive (#1267 PR 1): the contents manifest and a deterministic POSIX ustar archive, with an offline
 * verifier. No `node:` import and no dependency beyond zod, so the verifier runs after `pnpm install` with no network and
 * no GeFi service.
 *
 * Archive format: POSIX ustar ("ustar\0" "00"), regular files only, mode 0644, uid/gid 0, empty user and group names,
 * mtime 0, members in a fixed order: `contents.json` first, then by role (bundle, record, artifact, summary) and path.
 * Each member's data is padded to 512 bytes and the archive ends with two zero blocks. The export time is not inside the
 * archive, so two exports with the same members and the same review and rights state are byte-identical.
 *
 * This file has no rights decision of its own. The caller (the #1267 PR 2 route) decides whether an artifact's bytes may
 * be included under the current dataset rights. An artifact it may not include is recorded as `digest_only` with the
 * snapshot and reason, and its bytes are not in the archive.
 */
export const EXPORT_VIEW = "gefi-evidence-export-v1" as const;
export const CONTENTS_PATH = "contents.json" as const;
export const MemberRole = z.enum(["bundle", "record", "artifact", "summary"]);
export type MemberRole = z.infer<typeof MemberRole>;
const ROLE_ORDER: readonly MemberRole[] = MemberRole.options;
// Portable path: ASCII segments, no "." or ".." segment, no leading slash, and it fits the 100-byte ustar name field.
export const MemberPath = z.string().min(1).max(100).regex(/^(?!.*(^|\/)\.{1,2}(\/|$))[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/)
  .refine((path) => path !== CONTENTS_PATH, { message: "export_reserved_path" });
// The bundle item a member evidences (#1262's twelve items), or null for the bundle itself and the summary.
const BundleItem = z.number().int().min(1).max(12).nullable();
const Included = z.object({ path: MemberPath, role: MemberRole, bundleItem: BundleItem, sha256: Digest,
  bytes: z.number().int().nonnegative().safe(), inclusion: z.literal("included") }).strict();
const DigestOnly = z.object({ path: MemberPath, role: z.literal("artifact"), bundleItem: BundleItem, sha256: Digest,
  bytes: z.number().int().nonnegative().safe(), inclusion: z.literal("digest_only"), snapshotId: Id.nullable(),
  reason: z.string().min(1).max(256) }).strict();
export const ContentsEntry = z.discriminatedUnion("inclusion", [Included, DigestOnly]);
export type ContentsEntry = z.infer<typeof ContentsEntry>;
export const ContentsManifest = z.object({
  view: z.literal(EXPORT_VIEW), bundleDigest: Digest, members: z.array(ContentsEntry),
}).strict().superRefine((contents, ctx) => {
  if (new Set(contents.members.map((m) => m.path)).size !== contents.members.length) ctx.addIssue({ code: "custom", message: "export_duplicate_path" });
  if (contents.members.filter((m) => m.role === "bundle").length !== 1) ctx.addIssue({ code: "custom", message: "export_bundle_member_required" });
  const ordered = [...contents.members].sort(memberOrder);
  if (ordered.some((m, i) => m !== contents.members[i])) ctx.addIssue({ code: "custom", message: "export_member_order" });
});
export type ContentsManifest = z.infer<typeof ContentsManifest>;

function memberOrder(a: { role: MemberRole; path: string }, b: { role: MemberRole; path: string }) {
  return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export type ExportMember =
  | { path: string; role: MemberRole; bundleItem: number | null; bytes: Uint8Array }
  | { path: string; role: "artifact"; bundleItem: number | null; withheld: { sha256: string; bytes: number; snapshotId: string | null; reason: string } };

const encoder = new TextEncoder();
const contentsBytes = (contents: ContentsManifest) => encoder.encode(canonical(contents) + "\n");

/** Builds the archive. Equal inputs give equal bytes; input order does not matter. */
export async function buildEvidenceExport(input: { bundleDigest: string; members: readonly ExportMember[] }) {
  const members = [...input.members].sort(memberOrder);
  const entries: ContentsEntry[] = [];
  for (const member of members) {
    if ("withheld" in member) {
      entries.push({ path: member.path, role: "artifact", bundleItem: member.bundleItem, sha256: member.withheld.sha256,
        bytes: member.withheld.bytes, inclusion: "digest_only", snapshotId: member.withheld.snapshotId, reason: member.withheld.reason });
    } else {
      entries.push({ path: member.path, role: member.role, bundleItem: member.bundleItem, sha256: await bytesDigest(member.bytes),
        bytes: member.bytes.byteLength, inclusion: "included" });
    }
  }
  const contents = ContentsManifest.parse({ view: EXPORT_VIEW, bundleDigest: input.bundleDigest, members: entries });
  const files: [string, Uint8Array][] = [[CONTENTS_PATH, contentsBytes(contents)]];
  for (const member of members) if (!("withheld" in member)) files.push([member.path, member.bytes]);
  const archive = writeUstar(files);
  return { archive, contents, contentsSha256: await bytesDigest(files[0]![1]), sha256: await bytesDigest(archive) };
}

export type VerifyResult =
  | { ok: true; contentsSha256: string; sha256: string; contents: ContentsManifest }
  | { ok: false; item: string; error: string };

/**
 * Verifies an archive offline. A failure names the altered item (a member path, or `archive` for the container
 * itself). With `expectedContentsSha256` (recorded outside the archive, e.g. in the export's audit event), an edit to
 * the contents manifest that is still self-consistent is refused as well.
 */
export async function verifyEvidenceExport(archive: Uint8Array, options: { expectedContentsSha256?: string } = {}): Promise<VerifyResult> {
  let files: { path: string; bytes: Uint8Array }[];
  try { files = readUstar(archive); } catch (error) {
    const [item, code] = String((error as Error).message).split("|");
    return { ok: false, item: code ? item! : "archive", error: code ?? String((error as Error).message) };
  }
  if (files[0]?.path !== CONTENTS_PATH) return { ok: false, item: CONTENTS_PATH, error: "export_contents_missing" };
  const raw = files[0].bytes;
  let contents: ContentsManifest;
  try {
    contents = ContentsManifest.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
  } catch { return { ok: false, item: CONTENTS_PATH, error: "export_contents_invalid" }; }
  if (!equalBytes(contentsBytes(contents), raw)) return { ok: false, item: CONTENTS_PATH, error: "export_contents_noncanonical" };
  const contentsSha256 = await bytesDigest(raw);
  if (options.expectedContentsSha256 && options.expectedContentsSha256 !== contentsSha256) {
    return { ok: false, item: CONTENTS_PATH, error: "export_contents_digest_mismatch" };
  }
  const included = contents.members.filter((m) => m.inclusion === "included");
  const present = files.slice(1);
  for (const [index, entry] of included.entries()) {
    const file = present[index];
    if (!file || file.path !== entry.path) return { ok: false, item: entry.path, error: "export_member_missing" };
    if (file.bytes.byteLength !== entry.bytes || await bytesDigest(file.bytes) !== entry.sha256) {
      return { ok: false, item: entry.path, error: "export_member_digest_mismatch" };
    }
  }
  if (present.length !== included.length) return { ok: false, item: present[included.length]!.path, error: "export_member_unlisted" };
  return { ok: true, contentsSha256, sha256: await bytesDigest(archive), contents };
}

/** The verified contents and the bytes of each included member. Throws `<item>|<code>` when the archive does not verify. */
export async function readEvidenceExport(archive: Uint8Array): Promise<{ contents: ContentsManifest; files: Map<string, Uint8Array> }> {
  const verified = await verifyEvidenceExport(archive);
  if (!verified.ok) throw new Error(`${verified.item}|${verified.error}`);
  return { contents: verified.contents, files: new Map(readUstar(archive).slice(1).map(({ path, bytes }) => [path, bytes])) };
}

const BLOCK = 512;
const equalBytes = (a: Uint8Array, b: Uint8Array) => a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);
const octal = (value: number, width: number) => value.toString(8).padStart(width - 1, "0") + "\0";

function header(path: string, size: number): Uint8Array {
  const block = new Uint8Array(BLOCK);
  const put = (offset: number, text: string) => block.set(encoder.encode(text), offset);
  put(0, path);
  put(100, octal(0o644, 8));
  put(108, octal(0, 8));
  put(116, octal(0, 8));
  put(124, octal(size, 12));
  put(136, octal(0, 12));
  put(148, "        ");
  put(156, "0");
  put(257, "ustar\0");
  put(263, "00");
  put(329, octal(0, 8));
  put(337, octal(0, 8));
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(148, sum.toString(8).padStart(6, "0") + "\0 ");
  return block;
}

function writeUstar(files: readonly [string, Uint8Array][]): Uint8Array {
  const total = files.reduce((n, [, bytes]) => n + BLOCK + Math.ceil(bytes.byteLength / BLOCK) * BLOCK, 2 * BLOCK);
  const out = new Uint8Array(total);
  let at = 0;
  for (const [path, bytes] of files) {
    out.set(header(path, bytes.byteLength), at);
    out.set(bytes, at + BLOCK);
    at += BLOCK + Math.ceil(bytes.byteLength / BLOCK) * BLOCK;
  }
  return out;
}

/** Reads only what writeUstar writes: any other header field, padding byte or trailing byte is refused. */
function readUstar(archive: Uint8Array): { path: string; bytes: Uint8Array }[] {
  const files: { path: string; bytes: Uint8Array }[] = [];
  if (archive.byteLength % BLOCK !== 0 || archive.byteLength < 2 * BLOCK) throw new Error("archive|export_archive_length");
  // The two zero blocks that end the archive are checked first, so a cut-short archive is not blamed on its last member.
  if (archive.subarray(archive.byteLength - 2 * BLOCK).some((b) => b !== 0)) throw new Error("archive|export_archive_trailer");
  let at = 0;
  while (at + 2 * BLOCK <= archive.byteLength) {
    const block = archive.subarray(at, at + BLOCK);
    if (block.every((b) => b === 0)) break;
    const field = (offset: number, length: number) => new TextDecoder().decode(block.subarray(offset, offset + length));
    const nameField = block.subarray(0, 100);
    const end = nameField.indexOf(0);
    const path = new TextDecoder().decode(nameField.subarray(0, end < 0 ? 100 : end));
    const label = MemberPath.safeParse(path).success || path === CONTENTS_PATH ? path : "archive";
    const sizeText = field(124, 12);
    if (!/^[0-7]{11}\0$/.test(sizeText)) throw new Error(`${label}|export_header_invalid`);
    const size = parseInt(sizeText.slice(0, 11), 8);
    if (!equalBytes(block, header(path, size))) throw new Error(`${label}|export_header_invalid`);
    const padded = Math.ceil(size / BLOCK) * BLOCK;
    if (at + BLOCK + padded > archive.byteLength - 2 * BLOCK) throw new Error(`${label}|export_member_truncated`);
    const data = archive.subarray(at + BLOCK, at + BLOCK + size);
    if (archive.subarray(at + BLOCK + size, at + BLOCK + padded).some((b) => b !== 0)) throw new Error(`${label}|export_member_padding`);
    files.push({ path, bytes: data });
    at += BLOCK + padded;
  }
  if (archive.byteLength - at !== 2 * BLOCK || archive.subarray(at).some((b) => b !== 0)) throw new Error("archive|export_archive_trailer");
  return files;
}
