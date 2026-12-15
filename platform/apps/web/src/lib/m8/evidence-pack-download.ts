/**
 * Evidence-pack download check (#1295) for the #1267 archive. The file is offered only when the bytes received
 * hash to the `x-content-sha256` header (and to the approved digest, when the page holds one). A mismatch, a missing
 * header or a short read offers nothing. The contents manifest lists each member as included or digest only, with
 * the rights reason.
 *
 * Status: provisional. #1267 has not merged: the archive route, the manifest member path and the offline verifier
 * invocation are not fixed yet, so they are parameters here and the page must take them from #1267 once it lands.
 */
import { z } from "zod";
import { sha256Hex } from "./authorized-cash";

export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const sha = z.string().regex(/^[a-f0-9]{64}$/);

export type DownloadCheck =
  | { kind: "verified"; sha256: string; bytes: Uint8Array }
  | { kind: "digest_header_missing" | "digest_mismatch" | "approved_digest_mismatch" | "size_limit" | "unavailable";
    title: string; detail: string; header: string | null; computed: string | null };

const refuse = (kind: Exclude<DownloadCheck["kind"], "verified">, title: string, detail: string,
  header: string | null = null, computed: string | null = null): DownloadCheck => ({ kind, title, detail, header, computed });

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

/** Checks a received archive. Only `verified` carries bytes; every other result carries none. */
export async function checkArchive(response: Response, approvedSha256?: string | null, limit = MAX_ARCHIVE_BYTES): Promise<DownloadCheck> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return refuse("unavailable", "The archive was not returned · nothing was downloaded", `The API answered ${response.status}.`);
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
  return { kind: "verified", sha256: computed, bytes };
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

/** The member fields #1267 PR 1 names. Replace with `@gefi/schemas/domain/evidence-export` once it merges. */
export const ProvisionalManifestMember = z.object({
  path: z.string().min(1), role: z.string().min(1), bundleItem: z.string().min(1).nullable(),
  sha256: sha, bytes: z.number().int().nonnegative(),
  disposition: z.enum(["included", "digest_only"]), rightsReason: z.string().min(1).nullable(),
}).refine((row) => row.disposition === "included" || row.rightsReason !== null, { message: "digest_only_requires_reason" });

export type ContentsRow = { path: string; role: string; bundleItem: string; sha256: string; bytes: number;
  disposition: "Included" | "Digest only"; rightsReason: string; memberCheck: "matches" | "not_in_archive" | "mismatch" | "absent_by_rights" };

/** Lists the manifest and checks every included member's bytes against its recorded digest. */
export async function contentsRows(members: unknown, entries: readonly TarEntry[]): Promise<ContentsRow[]> {
  const parsed = z.array(ProvisionalManifestMember).parse(members);
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  return Promise.all(parsed.map(async (row) => {
    const entry = byPath.get(row.path);
    let memberCheck: ContentsRow["memberCheck"];
    if (row.disposition === "digest_only") memberCheck = entry ? "mismatch" : "absent_by_rights";
    else if (!entry) memberCheck = "not_in_archive";
    else memberCheck = entry.size === row.bytes && await sha256Hex(entry.data.slice().buffer as ArrayBuffer) === row.sha256 ? "matches" : "mismatch";
    return { path: row.path, role: row.role, bundleItem: row.bundleItem ?? "Not a bundle item", sha256: row.sha256, bytes: row.bytes,
      disposition: row.disposition === "included" ? "Included" : "Digest only",
      rightsReason: row.rightsReason ?? "Included: every bound dataset permits a derived artifact", memberCheck };
  }));
}

/**
 * The offline verifier command, exactly as #1267 documents it. Until #1267 publishes the invocation the page prints
 * that it is not yet documented instead of guessing one.
 */
export function verifierCommand(documented: { template: string; commit: string } | null, fileName: string): string | null {
  if (!documented) return null;
  if (!/^[a-f0-9]{40}$/.test(documented.commit) || !/^[A-Za-z0-9._-]+$/.test(fileName)) throw new Error("verifier_command_invalid");
  return documented.template.replaceAll("{commit}", documented.commit).replaceAll("{archive}", fileName);
}
