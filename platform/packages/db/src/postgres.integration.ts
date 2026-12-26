import { afterAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, organizations } from "./index";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required for the PostgreSQL compatibility gate");
}
const db = createDb(process.env.TEST_DATABASE_URL);
afterAll(() => db.$client.end());

it("runs PostgreSQL insert/select/update/delete and quotes identifiers safely", async () => {
  await db.transaction(async (tx) => {
    // A connection-local table shadows the production schema only in this
    // transaction and is dropped on commit. No persistent schema is modified.
    await tx.execute(sql`create temporary table organizations (
      id uuid primary key default gen_random_uuid(), name text not null,
      slug text not null unique, created_at timestamptz not null default now(), frozen_at timestamptz
    ) on commit drop`);
    const slug = "acme'); DROP TABLE organizations; --";
    const [created] = await tx.insert(organizations).values({ name: "Acme", slug }).returning();
    expect(created.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(created.createdAt).toBeInstanceOf(Date);
    expect((await tx.select().from(organizations).where(eq(organizations.slug, slug)))[0].name).toBe("Acme");
    const alias = 'value"; DROP TABLE organizations; --';
    const result = await tx.execute(sql`select 1 as ${sql.identifier(alias)}`);
    expect(result[0][alias]).toBe(1);
    await tx.update(organizations).set({ name: "Updated" }).where(eq(organizations.id, created.id));
    expect((await tx.select().from(organizations))[0].name).toBe("Updated");
    await tx.delete(organizations).where(eq(organizations.id, created.id));
    expect(await tx.select().from(organizations)).toEqual([]);
  });
});
