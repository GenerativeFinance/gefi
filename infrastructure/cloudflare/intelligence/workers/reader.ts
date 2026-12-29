// gefi-intel-reader: `GET /api/v1/artifacts/<id>` behind Access, for one configured project. It returns metadata, never bytes.
// Its D1 and R2 bindings could write, because Cloudflare has no read-only binding, so `select` is the only way to the database
// here and a test refuses any other use of a binding.
import { type AccessConfig, authorized } from "./access.ts";
import { type UsageSource, gate } from "./gate.ts";

export type Env = AccessConfig & { INTEL_DB: D1Database; INTEL_KILL_SWITCH?: string; INTEL_PROJECT?: string };
type Options = { usage?: UsageSource<Env>; limits?: unknown; now?: () => number };

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

export async function select<Row>(db: D1Database, sql: string, ...values: string[]): Promise<Row | null> {
  if (!/^SELECT [^;]*$/.test(sql)) throw new Error("the reader only selects");
  return db.prepare(sql).bind(...values).first<Row>();
}

// Withheld, withdrawn, unknown and other projects' artifacts get one answer, so it reveals none of them. A right that is not
// granted, or not recorded, denies.
const ARTIFACT = "SELECT artifact_id, sha256, bytes, media_type FROM artifacts a WHERE a.project_id = ? AND a.artifact_id = ? AND a.storage_state = 'approved' "
  + "AND (SELECT count(*) FROM rights r WHERE r.project_id = a.project_id AND r.artifact_id = a.artifact_id AND r.right_kind IN ('storage', 'index') AND r.decision = 'granted') = 2";

export const reader = (options: Options = {}) => ({
  async fetch(request: Request, env: Env): Promise<Response> {
    const now = (options.now ?? Date.now)();
    const { decision, reasons } = await gate(env, options.usage, now, options.limits);
    if (decision === "halt") {
      console.log(JSON.stringify({ worker: "reader", decision, reasons }));
      return reply(503, { error: "halted" });
    }
    if (!await authorized(request.headers.get("Cf-Access-Jwt-Assertion"), env, Math.floor(now / 1000))) return reply(403, { error: "forbidden" });
    if (request.method !== "GET") return reply(405, { error: "method_not_allowed" });
    const id = new URL(request.url).pathname.match(/^\/api\/v1\/artifacts\/([A-Za-z0-9._:-]{1,128})$/)?.[1];
    if (!id || !env.INTEL_PROJECT) return reply(404, { error: "not_found" });
    try {
      const row = await select(env.INTEL_DB, ARTIFACT, env.INTEL_PROJECT, id);
      return row ? reply(200, row) : reply(404, { error: "not_found" });
    } catch {
      return reply(503, { error: "store_unavailable" });
    }
  },
});

export default reader();
