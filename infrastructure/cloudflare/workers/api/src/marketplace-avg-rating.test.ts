/**
 * #1234: characterise the existing `avg_rating` on GET /v1/models/:id exactly as it behaves today.
 *
 * The handler runs unmodified against real SQLite (Node's built-in `node:sqlite`, the engine D1 is built on) loaded
 * with this worker's own migrations 0001 and 0002, behind a minimal D1-shaped adapter. All tenants, models and
 * reviews are synthetic. These tests pin current behaviour; they do not decide policy:
 *
 *   - window: only the 20 newest reviews (ORDER BY created_at DESC LIMIT 20) count;
 *   - empty: no reviews gives `null`, never 0;
 *   - rounding: Math.round(mean * 100) / 100;
 *   - ties in created_at: ties inside the window all count; a tie that straddles the 20th place has no tiebreaker in
 *     the query, so which review is counted is decided by storage order (pinned below as an observed finding);
 *   - tenant exclusion: the code comment says reviews from the requesting tenant are excluded, but the query filters
 *     by model only. The test pins what the code does. Correcting the comment or changing the query is an owner
 *     decision recorded on #1234 and is NOT made here.
 */
import { describe, expect, it } from "vitest";
import type { GefiAuthClaims } from "@gefi/auth/types";
import { getModelHandler } from "./handlers/marketplace/models.js";
import type { RouteContext } from "./router.js";

// The worker's tsconfig carries Workers types only, so Node built-ins are reached through process.getBuiltinModule
// with the few signatures used here. Vitest runs these tests on Node (CI: Node 24).
type Row = Record<string, unknown>;
interface SyncStatement { get(...params: unknown[]): Row | undefined; all(...params: unknown[]): Row[]; run(...params: unknown[]): unknown }
interface DatabaseSync { exec(sql: string): void; prepare(sql: string): SyncStatement }
const node = (globalThis as unknown as { process: { getBuiltinModule(id: string): unknown } }).process;
const { DatabaseSync } = node.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
const { readFileSync } = node.getBuiltinModule("node:fs") as { readFileSync(path: URL, encoding: "utf8"): string };
const here = (import.meta as unknown as { url: string }).url;
const migration = (name: string) => readFileSync(new URL(`../migrations/${name}`, here), "utf8");

/** Just the D1 surface this handler and @gefi/marketplace's reads use: prepare → bind → first/all/run. */
function d1(db: DatabaseSync): D1Database {
  const statement = (sql: string, params: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    first: async <T>(column?: string) => {
      const row = db.prepare(sql).get(...params);
      if (!row) return null;
      return (column ? row[column] : { ...row }) as T;
    },
    all: async <T>() => ({ results: db.prepare(sql).all(...params).map((r) => ({ ...r })) as T[], success: true, meta: {} }),
    run: async () => { db.prepare(sql).run(...params); return { success: true, meta: {} }; },
  });
  return { prepare: (sql: string) => statement(sql), batch: async () => [], exec: async (sql: string) => { db.exec(sql); return { count: 0, duration: 0 }; } } as unknown as D1Database;
}

const MODEL = "mdl-synthetic-1";
const DEVELOPER = "tenant-dev";

function seeded() {
  const db = new DatabaseSync(":memory:");
  db.exec(migration("0001_init_auth.sql"));
  db.exec(migration("0002_init_marketplace.sql"));
  db.prepare(`INSERT INTO tenants (id, slug, display_name, jurisdiction, entity_type, status, created_at, updated_at)
              VALUES (?, ?, ?, 'us', 'professional', 'active', 0, 0)`).run(DEVELOPER, DEVELOPER, "Synthetic developer");
  db.prepare(`INSERT INTO models (id, slug, developer_tenant_id, jurisdiction, name, category, risk_class, status, visibility, created_at, updated_at)
              VALUES (?, 'synthetic-model', ?, 'us', 'Synthetic model', 'forecasting', 'low', 'approved', 'public', 0, 0)`).run(MODEL, DEVELOPER);
  let tenants = 0;
  /** One review per tenant (the table is UNIQUE(model_id, tenant_id)). Returns the review's tenant. */
  const review = (rating: number, createdAt: number, tenant = `tenant-r${String(++tenants).padStart(3, "0")}`) => {
    db.prepare(`INSERT OR IGNORE INTO tenants (id, slug, display_name, jurisdiction, entity_type, status, created_at, updated_at)
                VALUES (?, ?, ?, 'us', 'professional', 'active', 0, 0)`).run(tenant, tenant, tenant);
    db.prepare(`INSERT INTO model_reviews (id, model_id, tenant_id, rating, body, created_at) VALUES (?, ?, ?, ?, '', ?)`)
      .run(`rev-${tenant}`, MODEL, tenant, rating, createdAt);
    return tenant;
  };
  return { db, review };
}

async function detail(db: DatabaseSync, tenant = "tenant-reader") {
  const auth = {
    iss: "https://test/", sub: "user-synthetic", aud: "api", iat: 0, exp: 0,
    tenant_id: tenant, jurisdiction: "us", entity_type: "professional", roles: ["investor"],
  } as unknown as GefiAuthClaims;
  const rc = {
    request: new Request(`https://api.test/v1/models/${MODEL}`),
    env: { DB: d1(db), ARTIFACTS: {} as R2Bucket, WORKER_REGION: "us" } as unknown as RouteContext["env"],
    ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext,
    region: "us", country: "US", params: { id: MODEL }, auth,
  } as RouteContext;
  const response = await getModelHandler(rc);
  expect(response.status).toBe(200);
  return (await response.json()) as { avg_rating: number | null; reviews: Array<{ id: string; rating: number; createdAt: number }> };
}

describe("#1234 marketplace avg_rating (existing behaviour, synthetic data)", () => {
  it("returns null, not 0, when the model has no reviews", async () => {
    const { db } = seeded();
    const body = await detail(db);
    expect(body.reviews).toEqual([]);
    expect(body.avg_rating).toBeNull();
  });

  it("averages only the 20 newest reviews", async () => {
    const { db, review } = seeded();
    for (let i = 0; i < 5; i += 1) review(1, 1_000 + i); // oldest five: rating 1, outside the window
    for (let i = 0; i < 20; i += 1) review(5, 2_000 + i); // newest twenty: rating 5
    const body = await detail(db);
    expect(body.reviews).toHaveLength(20);
    expect(body.reviews.map((r) => r.createdAt)).toEqual(Array.from({ length: 20 }, (_, i) => 2_019 - i));
    expect(body.avg_rating).toBe(5);
  });

  it("rounds the mean to two decimals with Math.round", async () => {
    const cases: Array<[number[], number]> = [
      [[5, 4, 4], 4.33], // 4.3333…
      [[5, 5, 4], 4.67], // 4.6666…
      [[1, 2], 1.5],
      [[5, 4, 4, 4, 4, 4], 4.17], // 4.1666…
      [[1, 1, 2, 2, 2, 2, 2, 2], 1.75], // exact quarter stays 1.75
    ];
    for (const [ratings, expected] of cases) {
      const { db, review } = seeded();
      ratings.forEach((rating, i) => review(rating, 10 + i));
      expect((await detail(db)).avg_rating, JSON.stringify(ratings)).toBe(expected);
    }
  });

  it("counts every review tied on created_at inside the window", async () => {
    const { db, review } = seeded();
    review(5, 500);
    review(3, 500);
    review(4, 500);
    const body = await detail(db);
    expect(body.reviews).toHaveLength(3);
    expect(body.avg_rating).toBe(4);
  });

  it("finding: a created_at tie straddling 20th place has no tiebreaker, so storage order decides membership", async () => {
    // 19 newer reviews (rating 3), then two tied at the 20th place: one rating 1, one rating 5.
    // Only one of the tied pair fits. The query orders by created_at alone, so the result is 2.9 or 3.1 depending on
    // which row SQLite reads first. Pin both orders to show the dependence; do not treat either as the policy.
    const outcomes = new Set<number | null>();
    for (const order of [[1, 5], [5, 1]] as const) {
      const { db, review } = seeded();
      for (let i = 0; i < 19; i += 1) review(3, 2_000 + i);
      review(order[0], 1_000);
      review(order[1], 1_000);
      const body = await detail(db);
      expect(body.reviews).toHaveLength(20);
      outcomes.add(body.avg_rating);
    }
    for (const value of outcomes) expect([2.9, 3.1]).toContain(value);
    // Observed in this engine: insertion order decides, so the two orders give different averages.
    expect([...outcomes].sort()).toEqual([2.9, 3.1]);
  });

  it("finding: reviews from the requesting tenant are included, although the code comment says they are excluded", async () => {
    const { db, review } = seeded();
    review(5, 100, "tenant-reader");
    review(1, 101);
    const asReviewer = await detail(db, "tenant-reader");
    const asOther = await detail(db, "tenant-other");
    // Current code: the requester's own review counts, and every caller sees the same average.
    expect(asReviewer.reviews.map((r) => r.id)).toContain("rev-tenant-reader");
    expect(asReviewer.avg_rating).toBe(3);
    expect(asOther.avg_rating).toBe(3);
  });
});
