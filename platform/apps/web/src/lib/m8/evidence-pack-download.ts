/**
 * Evidence-pack download check (#1295) for the #1267 archive (docs/financial/evidence-exports.md). The file is offered only
 * when the bytes received hash to the `x-content-sha256` header, pass #1358's verifier and hold the bundle the page shows.
 * A mismatch, a missing header or a short read offers nothing. The contents manifest lists each member as included or
 * digest only, with the rights reason.
 *
 * Anchored: the contents list must hash to the route's `x-contents-sha256`, which the export's audit event also records.
 * Without that header the pack is offered with `anchored: false`, and the page must say so. A malformed one offers nothing.
 */
import { z } from "zod";
import { ContentsEntry, verifyEvidenceExport } from "@gefi/schemas/domain/evidence-export";
import type { ReviewScope } from "@gefi/schemas/domain/evidence-bundle";
import { sha256Hex } from "./authorized-cash.ts";
import { errorCode, printedReviewState, send, type ReviewSubject, type Send } from "./bundle-review.ts";

export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const sha = z.string().regex(/^[a-f0-9]{64}$/);

export type DownloadCheck =
  | { kind: "verified"; sha256: string; bytes: Uint8Array; contentsSha256: string | null }
  | { kind: "digest_header_missing" | "digest_mismatch" | "approved_digest_mismatch" | "size_limit" | "unavailable";
    title: string; detail: string; header: string | null; computed: string | null };

const refuse = (kind: Exclude<DownloadCheck["kind"], "verified">, title: string, detail: string,
  header: string | null = null, computed: string | null = null): Exclude<DownloadCheck, { kind: "verified" }> => ({ kind, title, detail, header, computed });

async function readAll(response: Response, limit: number): Promise<Uint8Array | null> {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > limit) return null;
      parts.push(next.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}

/** The review state behind each refusal of the export route. */
export const EXPORT_REFUSALS: Record<string, string> = { evidence_export_review_missing: "none", evidence_export_review_pending: "pending",
  evidence_export_review_rejected: "rejected", evidence_export_review_stale: "stale" };

/** Checks a received archive. Only `verified` carries bytes; every other result carries none. */
export async function checkArchive(response: Response, approvedSha256?: string | null, limit = MAX_ARCHIVE_BYTES): Promise<DownloadCheck> {
  if (!response.ok) {
    const code = errorCode(await response.json().catch(() => null));
    const state = Object.hasOwn(EXPORT_REFUSALS, code) ? printedReviewState(EXPORT_REFUSALS[code]!) : null;
    return refuse("unavailable", state ? `${state.title} · nothing was downloaded` : "The archive was not returned · nothing was downloaded",
      state?.meaning ?? `The API answered ${response.status} (${code}).`);
  }
  const header = response.headers.get("x-content-sha256");
  if (!header || !sha.safeParse(header).success) {
    await response.body?.cancel().catch(() => {});
    return refuse("digest_header_missing", "No digest came with the archive · the file is not offered",
      "The response carried no x-content-sha256 header, so the bytes cannot be checked.", header);
  }
  const bytes = await readAll(response, limit);
  if (!bytes) return refuse("size_limit", "The archive is larger than this page accepts · the file is not offered", `Limit ${limit} bytes.`, header);
  const computed = await sha256Hex(bytes.buffer as ArrayBuffer);
  if (computed !== header) return refuse("digest_mismatch", "Digest mismatch · the file is not offered",
    "The bytes received do not hash to the digest the API sent. Nothing was saved.", header, computed);
  if (approvedSha256 && computed !== approvedSha256) return refuse("approved_digest_mismatch",
    "This is not the approved archive · the file is not offered", "The bytes match their header but not the digest the approval names.", header, computed);
  return { kind: "verified", sha256: computed, bytes, contentsSha256: response.headers.get("x-contents-sha256") };
}

// ---- POSIX ustar reader (read-only, for listing the contents manifest) ---------------------------------------------

export type TarEntry = { path: string; size: number; data: Uint8Array };

function field(block: Uint8Array, start: number, length: number) {
  const slice = block.subarray(start, start + length);
  const end = slice.indexOf(0);
  return new TextDecoder("utf-8", { fatal: true }).decode(end === -1 ? slice : slice.subarray(0, end));
}

function octal(block: Uint8Array, start: number, length: number) {
  const text = field(block, start, length).trim();
  if (!/^[0-7]*$/.test(text)) throw new Error("tar_header_invalid");
  return text ? parseInt(text, 8) : 0;
}

/** Reads regular-file members of a ustar archive, checking each header checksum. Rejects anything else. */
export function readUstar(bytes: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const block = bytes.subarray(offset, offset + 512);
    if (block.every((value) => value === 0)) return entries;
    let sum = 0;
    for (let index = 0; index < 512; index += 1) sum += index >= 148 && index < 156 ? 32 : block[index];
    if (sum !== octal(block, 148, 8)) throw new Error("tar_checksum_invalid");
    if (field(block, 257, 6) !== "ustar") throw new Error("tar_not_ustar");
    const type = String.fromCharCode(block[156] || 48);
    if (type !== "0") throw new Error("tar_member_type_unsupported");
    const prefix = field(block, 345, 155);
    const name = field(block, 0, 100);
    const path = prefix ? `${prefix}/${name}` : name;
    if (!path || path.startsWith("/") || path.split("/").includes("..")) throw new Error("tar_member_path_invalid");
    const size = octal(block, 124, 12);
    const start = offset + 512;
    if (start + size > bytes.length) throw new Error("tar_truncated");
    entries.push({ path, size, data: bytes.subarray(start, start + size) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  throw new Error("tar_truncated");
}

// ---- Contents manifest --------------------------------------------------------------------------------------------

export type ContentsRow = { path: string; role: string; bundleItem: string; sha256: string; bytes: number;
  disposition: "Included" | "Digest only"; rightsReason: string; memberCheck: "matches" | "not_in_archive" | "mismatch" | "absent_by_rights" };

const bundleItemLabel = (item: number | null) => (item === null ? "Not a bundle item" : `Bundle item ${item} of 12`);

/** Lists `contents.json` members (the #1358 schema) and checks every included member's bytes against its digest. */
export async function contentsRows(members: unknown, entries: readonly TarEntry[]): Promise<ContentsRow[]> {
  const parsed = z.array(ContentsEntry).parse(members);
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  return Promise.all(parsed.map(async (row) => {
    const entry = byPath.get(row.path);
    let memberCheck: ContentsRow["memberCheck"];
    if (row.inclusion === "digest_only") memberCheck = entry ? "mismatch" : "absent_by_rights";
    else if (!entry) memberCheck = "not_in_archive";
    else memberCheck = entry.size === row.bytes && await sha256Hex(entry.data.slice().buffer as ArrayBuffer) === row.sha256 ? "matches" : "mismatch";
    return { path: row.path, role: row.role, bundleItem: bundleItemLabel(row.bundleItem), sha256: row.sha256, bytes: row.bytes,
      disposition: row.inclusion === "included" ? "Included" : "Digest only",
      rightsReason: row.inclusion === "digest_only"
        ? `${row.reason}${row.snapshotId ? ` (dataset snapshot ${row.snapshotId})` : ""}`
        : "Included: every bound dataset permits a derived artifact", memberCheck };
  }));
}

export type PackVerification =
  | { kind: "verified"; sha256: string; contentsSha256: string; bundleDigest: string; anchored: boolean; rows: ContentsRow[] }
  | { kind: "refused"; item: string; error: string; title: string };

/**
 * Local digest verification of a received pack with #1358's verifier: canonical `contents.json` first, every included
 * member present with its recorded size and SHA-256, nothing unlisted. With the contents digest recorded outside the
 * archive (the approval or export audit event), a self-consistent edit to the manifest is refused as well.
 */
export async function verifyPack(bytes: Uint8Array, expectedContentsSha256?: string | null): Promise<PackVerification> {
  const anchored = typeof expectedContentsSha256 === "string";
  if (anchored && !sha.safeParse(expectedContentsSha256).success)
    return { kind: "refused", item: "contents.json", error: "expected_contents_digest_invalid", title: "The recorded contents digest is not a SHA-256" };
  const result = await verifyEvidenceExport(bytes, anchored ? { expectedContentsSha256: expectedContentsSha256 } : {});
  if (!result.ok) return { kind: "refused", item: result.item, error: result.error,
    title: `Pack verification failed at ${result.item} · the pack is not offered` };
  const rows = await contentsRows(result.contents.members, readUstar(bytes).filter((entry) => entry.path !== "contents.json"));
  return { kind: "verified", sha256: result.sha256, contentsSha256: result.contentsSha256, bundleDigest: result.contents.bundleDigest, anchored, rows };
}

/** The name the export route gives the file. The proxy does not forward `content-disposition`, so the page sets it. */
export const packFileName = (bundleDigest: string) => `evidence-${sha.parse(bundleDigest).slice(0, 16)}.tar`;

/** The offline check, run from `platform/` in a checkout after `pnpm install`. */
export const verifierCommand = (bundleDigest: string, contentsSha256: string) =>
  `pnpm evidence:verify ${packFileName(bundleDigest)} --contents-sha256 ${sha.parse(contentsSha256)}`;

export type PackDownload =
  | Exclude<DownloadCheck, { kind: "verified" }>
  | Extract<PackVerification, { kind: "refused" }>
  | { kind: "bundle_changed"; title: string; detail: string }
  | (Extract<PackVerification, { kind: "verified" }> & { bytes: Uint8Array; fileName: string; command: string });

/** Reads and checks one export. Only `verified` carries bytes. `bundleDigest` is the bundle the page shows. */
export async function downloadPack(projectId: string, subject: ReviewSubject, scope: ReviewScope, bundleDigest: string, request: Send = send): Promise<PackDownload> {
  const path = ["v1", "projects", projectId, "evidence-exports", subject.kind, subject.id].map(encodeURIComponent).join("/");
  let received: DownloadCheck;
  try { received = await checkArchive(await request(`/${path}?scope=${scope}`)); }
  catch { return refuse("unavailable", "The archive was not returned · nothing was downloaded", "The connection ended before the whole file arrived."); }
  if (received.kind !== "verified") return received;
  const pack = await verifyPack(received.bytes, received.contentsSha256);
  if (pack.kind === "refused") return pack;
  if (pack.bundleDigest !== bundleDigest) return { kind: "bundle_changed", title: "The evidence record changed · the file is not offered",
    detail: "The archive holds a different bundle from the one shown here. A review or replay may have been added. Reload, then download again." };
  return { ...pack, bytes: received.bytes, fileName: packFileName(bundleDigest), command: verifierCommand(bundleDigest, pack.contentsSha256) };
}
