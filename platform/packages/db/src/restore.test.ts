import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { postgresRepository } from "./repository";

const url = process.env.TEST_DATABASE_URL;
const restoreUrl = process.env.RESTORE_DATABASE_URL;
describe.skipIf(!restoreUrl || !url)("restored accepted-state snapshot", () => {
  it("matches every persisted tenant row, ledger and artifact reference from the source fixture", async () => {
    const source = postgresRepository(url!), restored = postgresRepository(restoreUrl!);
    const admin = postgres(restoreUrl!);
    try {
      const [org] = await admin`select id from organizations where slug='tenant-a'`;
      const normalize = (state: import("./index").MemoryStore) => Object.fromEntries(
        Object.entries(state).map(([key, rows]) => [key, [...rows].sort((a,b) => String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]),
      );
      const expected = await source.transaction(org.id, async state => normalize(state));
      const actual = await restored.transaction(org.id, async state => {
        expect(state.models).toHaveLength(2);
        expect(state.clientUpdates).toHaveLength(3);
        expect(state.proofArtifacts).toHaveLength(1);
        expect(state.roundManifests).toHaveLength(2);
        expect(state.privacyBudgets.find(b => b.epsilonSpent > 0)?.epsilonSpent).toBe(0.75);
        expect(state.proofArtifacts[0].proofUri).toMatch(/^r2:\/\//);
        return normalize(state);
      });
      expect(actual).toEqual(expected);
      expect((await admin`select count(*)::int as count from drizzle.__drizzle_migrations`)[0].count).toBe(4);
    } finally { await source.close(); await restored.close(); await admin.end(); }
  });
});
