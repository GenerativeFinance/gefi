// gefi-intel-indexer: the only consumer of the ingest queue. It records verified deliveries in D1 and calls nothing outside.
// Cloudflare Queues deliver at least once, so the rows, not the queue, decide what is new (#1618, #1619).
import { type Envelope, MAX_PAYLOAD_BYTES, Refused, authenticate, keyring, messageId, quarantineKey, sha256 } from "./envelope.ts";
import { type UsageSource, gate } from "./gate.ts";

export type Env = { INTEL_DB: D1Database; INTEL_ARTIFACTS: R2Bucket; INTEL_KILL_SWITCH?: string; INTEL_INGEST_KEYS?: string };
type Options = { usage?: UsageSource<Env>; limits?: unknown; now?: () => number };
export type Outcome = "recorded" | "duplicate";

export const AUDIENCE = "gefi-intel-indexer";
/** The rendered consumer allows three retries, so the fourth attempt is the last one Cloudflare makes. */
export const LAST_ATTEMPT = 4;
const HALT_DELAY_SECONDS = 6 * 3600;

/** Failures that may pass by themselves. Every other refusal is final at once. */
class Transient extends Refused {}

/** `sentAt` is when Cloudflare accepted the message. The envelope must have been fresh then: time spent in a paused queue is not a fault. */
export async function accept(env: Env, raw: string, sentAt: number, now: number): Promise<Outcome> {
  const envelope = await authenticate(raw, keyring(env.INTEL_INGEST_KEYS), AUDIENCE, sentAt);
  const object = await env.INTEL_ARTIFACTS.get(quarantineKey(envelope));
  if (!object) throw new Transient("payload_missing");
  if (object.size > MAX_PAYLOAD_BYTES) { await object.body.cancel(); throw new Refused("payload_too_large"); }
  if (`sha256:${await sha256(new Uint8Array(await object.arrayBuffer()))}` !== envelope.payload_digest) throw new Refused("payload_modified");
  return record(env.INTEL_DB, envelope, await messageId(envelope), object.size, now);
}

/** One batch is one transaction: the nonce is spent if and only if the delivery is recorded. */
async function record(db: D1Database, envelope: Envelope, id: string, bytes: number, now: number): Promise<Outcome> {
  const { project, nonce } = envelope;
  const known = () => db.prepare("SELECT 1 FROM ingest_deliveries WHERE project_id = ? AND message_id = ?").bind(project, id).first();
  const spent = () => db.prepare("SELECT message_id FROM ingest_nonces WHERE project_id = ? AND nonce = ?").bind(project, nonce).first<{ message_id: string }>();
  const duplicate = await known() !== null;
  const statements = [db.prepare("INSERT INTO ingest_nonces (project_id, nonce, message_id, key_id, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(project, nonce, id, envelope.key_id, envelope.expires_at)];
  if (!duplicate) {
    statements.unshift(db.prepare("INSERT INTO ingest_deliveries (project_id, message_id, repository, revision, run_id, payload_sha256, bytes, key_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(project, id, envelope.repository, envelope.revision, envelope.run_id, envelope.payload_digest.slice(7), bytes, envelope.key_id, now));
  }
  try {
    await db.batch(statements);
    return duplicate ? "duplicate" : "recorded";
  } catch (error) {
    const message = String(error);
    if (message.includes("FOREIGN KEY")) throw new Refused("project_unknown");
    if (!message.includes("duplicate_key")) throw new Transient("store_unavailable");
    const holder = await spent();
    if (holder?.message_id === id) return "duplicate"; // this envelope again, or its twin won the race
    if (holder) throw new Refused("replay");
    throw new Transient("lost_race"); // the same evidence under another nonce was recorded a moment ago
  }
}

export const indexer = (options: Options = {}) => ({
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    const clock = options.now ?? Date.now;
    const { decision, reasons } = await gate(env, options.usage, clock(), options.limits);
    if (decision === "halt") {
      // Nothing is read, written or acknowledged. Delivery must be paused first (runbook step 3), because each retry is counted.
      console.log(JSON.stringify({ worker: "indexer", decision, reasons }));
      return batch.retryAll({ delaySeconds: HALT_DELAY_SECONDS });
    }
    for (const message of batch.messages) {
      try {
        if (typeof message.body !== "string") throw new Refused("envelope_invalid");
        const outcome = await accept(env, message.body, Math.floor(message.timestamp.getTime() / 1000), Math.floor(clock() / 1000));
        console.log(JSON.stringify({ worker: "indexer", message: message.id, outcome }));
        message.ack();
      } catch (error) {
        const reason = error instanceof Refused ? error.reason : "store_unavailable";
        const final = error instanceof Refused && !(error instanceof Transient) && reason !== "keyring_invalid";
        console.log(JSON.stringify({ worker: "indexer", message: message.id, reason, attempts: message.attempts }));
        if ((final || message.attempts >= LAST_ATTEMPT) && await deadLetter(env.INTEL_DB, message, reason, Math.floor(clock() / 1000))) message.ack();
        else message.retry({ delaySeconds: 30 * 2 ** Math.min(message.attempts, 6) });
      }
    }
  },
});

/** Keep why a message was given up, without its content. False if that could not be stored, so the message is not acknowledged. */
async function deadLetter(db: D1Database, message: Message<unknown>, reason: string, now: number): Promise<boolean> {
  const body = typeof message.body === "string" ? message.body : JSON.stringify(message.body) ?? "";
  try {
    await db.prepare("INSERT INTO ingest_dead_letters (queue_message_id, reason, attempts, body_sha256, dead_at) VALUES (?, ?, ?, ?, ?)")
      .bind(message.id, reason, message.attempts, await sha256(body), now).run();
    return true;
  } catch (error) {
    return String(error).includes("duplicate_key");
  }
}

export default indexer();
