// The signed ingestion envelope of #1618. `platform/ci/intelligence/ingest_auth.py` is the reference; both must agree on every
// case in ingest-vectors.v1.json. Keys come from a secret binding and never appear in an error.
export const CONTRACT = "gefi.ci-intel.ingest-envelope.v1";
export const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;
const MAX_ENVELOPE_BYTES = 4096, SKEW = 60, MAX_LIFETIME = 300;

export class Refused extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

export type Envelope = { contract: string; key_id: string; issuer: string; audience: string; project: string; repository: string;
  revision: string; run_id: number; payload_digest: string; issued_at: number; expires_at: number; nonce: string; signature: string };
type Key = { key_id: string; secret: Uint8Array<ArrayBuffer>; issuer: string; project: string; repository: string; not_before: number;
  not_after: number | null; revoked: boolean };

const NAME = /^[a-z0-9][a-z0-9.-]{0,62}$/, KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const FIELDS: Record<keyof Envelope, RegExp | "int"> = {
  contract: /^gefi\.ci-intel\.ingest-envelope\.v[0-9]+$/, key_id: KEY_ID, issuer: NAME, audience: NAME, project: NAME, repository: REPOSITORY,
  revision: /^[0-9a-f]{40}$/, run_id: "int", payload_digest: /^sha256:[0-9a-f]{64}$/, issued_at: "int", expires_at: "int",
  nonce: /^[A-Za-z0-9_-]{22,64}$/, signature: /^[0-9a-f]{64}$/,
};
const SIGNED = (Object.keys(FIELDS) as (keyof Envelope)[]).filter((name) => name !== "signature");

const utf8 = new TextEncoder();
export const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
export const sha256 = async (data: string | Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? utf8.encode(data) : data));
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const canonical = (envelope: Envelope) => utf8.encode(SIGNED.map((name) => `${name}=${envelope[name]}\n`).join(""));
const hmacKey = (key: Key, use: "sign" | "verify") => crypto.subtle.importKey("raw", key.secret, { name: "HMAC", hash: "SHA-256" }, false, [use]);

/** Whether valid JSON text repeats a key in one object, or writes a number that is not a plain integer. `JSON.parse` hides both. */
function hidden(text: string): "duplicate_key" | "field_format" | null {
  const open: Set<string>[] = [];
  let number = false;
  for (const [token, colon] of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]|-?\d[\d.eE+-]*/g)) {
    if (token === "{") open.push(new Set());
    else if (token === "}") open.pop();
    else if (token[0] !== '"') number ||= /[.eE]/.test(token);
    else if (colon) {
      const name = JSON.parse(token.slice(0, -colon.length)) as string, seen = open.at(-1)!;
      if (seen.has(name)) return "duplicate_key";
      seen.add(name);
    }
  }
  return number ? "field_format" : null;
}

export function parse(raw: string): Envelope {
  if (utf8.encode(raw).length > MAX_ENVELOPE_BYTES) throw new Refused("envelope_too_large");
  let envelope: unknown;
  try { envelope = JSON.parse(raw); } catch { throw new Refused("envelope_invalid"); }
  const problem = hidden(raw);
  if (problem === "duplicate_key") throw new Refused(problem);
  if (!isObject(envelope)) throw new Refused("envelope_invalid");
  if (Object.keys(envelope).some((name) => !Object.hasOwn(FIELDS, name))) throw new Refused("field_unknown");
  for (const [name, rule] of Object.entries(FIELDS)) {
    if (!Object.hasOwn(envelope, name)) throw new Refused("field_missing");
    const value = envelope[name];
    if (rule === "int" ? !(Number.isSafeInteger(value) && (value as number) > 0) : !(typeof value === "string" && rule.test(value))) throw new Refused("field_format");
  }
  if (problem) throw new Refused(problem);
  if (envelope.contract !== CONTRACT) throw new Refused("contract_unknown");
  return envelope as Envelope;
}

/** The keyring from its secret binding: a JSON list of keys with a base64 `secret` of at least 32 bytes. No keyring, no ingestion. */
export function keyring(secret: string | undefined): Map<string, Key> {
  const ring = new Map<string, Key>();
  try {
    for (const entry of JSON.parse(secret ?? "") as (Omit<Key, "secret"> & { secret: string })[]) {
      const key = { ...entry, secret: Uint8Array.from(atob(entry.secret), (char) => char.charCodeAt(0)) };
      if (!KEY_ID.test(key.key_id) || !NAME.test(key.issuer) || !NAME.test(key.project) || !REPOSITORY.test(key.repository) || key.secret.length < 32
        || typeof key.revoked !== "boolean" || !Number.isSafeInteger(key.not_before) || ring.has(key.key_id)
        || !(key.not_after === null || (Number.isSafeInteger(key.not_after) && key.not_after > key.not_before))) throw new Error();
      ring.set(key.key_id, key);
    }
  } catch { throw new Refused("keyring_invalid"); }
  if (!ring.size) throw new Refused("keyring_invalid");
  return ring;
}

export async function sign(fields: Omit<Envelope, "signature">, key: Key): Promise<string> {
  const envelope = parse(JSON.stringify({ ...fields, signature: "0".repeat(64) }));
  return JSON.stringify({ ...envelope, signature: hex(await crypto.subtle.sign("HMAC", await hmacKey(key, "sign"), canonical(envelope))) });
}

/** Key, scope, time and signature, in the reference's order. The payload and the nonce are checked by the caller. */
export async function authenticate(raw: string, keys: Map<string, Key>, audience: string, now: number): Promise<Envelope> {
  const envelope = parse(raw);
  if (!Number.isSafeInteger(now) || now <= 0) throw new Refused("clock_invalid");
  const key = keys.get(envelope.key_id);
  if (!key) throw new Refused("key_unknown");
  if (key.revoked) throw new Refused("key_revoked");
  if (now < key.not_before || (key.not_after !== null && now >= key.not_after)) throw new Refused("key_not_valid_now");
  if (envelope.issuer !== key.issuer) throw new Refused("issuer_mismatch");
  if (envelope.project !== key.project) throw new Refused("project_mismatch");
  if (envelope.repository !== key.repository) throw new Refused("repository_mismatch");
  if (envelope.audience !== audience) throw new Refused("audience_mismatch");
  const { issued_at: issued, expires_at: expires } = envelope;
  if (expires <= issued || expires - issued > MAX_LIFETIME) throw new Refused("lifetime_invalid");
  if (issued > now + SKEW) throw new Refused("issued_in_future");
  if (expires <= now - SKEW) throw new Refused("expired");
  const signature = Uint8Array.from(envelope.signature.match(/../g)!, (byte) => parseInt(byte, 16));
  if (!await crypto.subtle.verify("HMAC", await hmacKey(key, "verify"), signature, canonical(envelope))) throw new Refused("signature_invalid");
  return envelope;
}

/** Where a delivery's bytes wait: the quarantine key of `store/blobstore.py`, from signed values only. */
export function quarantineKey(envelope: Envelope): string {
  if (!/^[a-z0-9-]{1,64}$/.test(envelope.project)) throw new Refused("project_unknown");
  const digest = envelope.payload_digest.slice("sha256:".length);
  return `v1/${envelope.project}/quarantine/sha256/${digest.slice(0, 2)}/${digest}`;
}

/** The message ID of `intake.py`: the same evidence sent again under a new nonce has the same one. */
export async function messageId(envelope: Envelope): Promise<string> {
  const { payload_digest, project, repository, revision, run_id } = envelope;
  return `intake:${await sha256(JSON.stringify({ payload_digest, project, repository, revision, run_id }))}`;
}
