// gefi-intel-collector. It has no route. It may read GitHub, store redacted bytes in quarantine and queue a signed envelope.
// Parsing and redaction exist only in Python (#1616, #1617). Where that code will run is undecided, so no step is supplied here
// and a run that passes the gate still stops at `processor_unconfigured`.
import { get } from "./egress.ts";
import { type Envelope, MAX_PAYLOAD_BYTES, Refused, keyring, messageId, quarantineKey, sha256, sign } from "./envelope.ts";
import { type UsageSource, gate } from "./gate.ts";

export type Env = { INTEL_ARTIFACTS: R2Bucket; INTEL_INGEST: Queue<string>; INTEL_KILL_SWITCH?: string; INTEL_GITHUB_TOKEN?: string; INTEL_INGEST_KEYS?: string };
type Fields = Omit<Envelope, "signature" | "payload_digest" | "contract">;
export type Tools = { get: (address: string) => Promise<Response>; deliver: (fields: Fields, redacted: Uint8Array<ArrayBuffer>) => Promise<string> };
type Options = { usage?: UsageSource<Env>; limits?: unknown; now?: () => number; process?: (tools: Tools) => Promise<void> };

/** Store the redacted bytes under their digest, then queue the envelope. The bytes come first, so no envelope names absent bytes. */
export async function deliver(env: Env, fields: Fields, redacted: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = keyring(env.INTEL_INGEST_KEYS).get(fields.key_id);
  if (!key) throw new Refused("key_unknown");
  if (redacted.length > MAX_PAYLOAD_BYTES) throw new Refused("payload_too_large");
  const digest = await sha256(redacted);
  const raw = await sign({ contract: "gefi.ci-intel.ingest-envelope.v1", ...fields, payload_digest: `sha256:${digest}` }, key);
  const envelope = JSON.parse(raw) as Envelope;
  await env.INTEL_ARTIFACTS.put(quarantineKey(envelope), redacted, { onlyIf: { etagDoesNotMatch: "*" }, sha256: digest });
  await env.INTEL_INGEST.send(raw);
  return messageId(envelope);
}

export const collector = (options: Options = {}) => ({
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const { decision, reasons } = await gate(env, options.usage, (options.now ?? Date.now)(), options.limits);
    if (decision === "halt") return console.log(JSON.stringify({ worker: "collector", decision, reasons }));
    if (!options.process) throw new Refused("processor_unconfigured");
    await options.process({ get: (address) => get("collector", address, env.INTEL_GITHUB_TOKEN ?? null),
      deliver: (fields, redacted) => deliver(env, fields, redacted) });
  },
});

export default collector();
