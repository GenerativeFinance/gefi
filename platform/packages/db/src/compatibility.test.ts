import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { createDb, models, organizations } from "./index";

describe("Drizzle PostgreSQL compatibility", () => {
  it("escapes untrusted identifier delimiters", () => {
    const identifier = 'name"; DROP TABLE models; --';
    const query = new PgDialect().sqlToQuery(sql`select ${sql.identifier(identifier)}`);
    expect(query.sql).toBe('select "name""; DROP TABLE models; --"');
    expect(query.params).toEqual([]);
  });

  it("keeps values parameterized and schema joins intact", async () => {
    const db = createDb("postgres://unused:unused@127.0.0.1:1/unused");
    try {
      const value = "x' OR 1=1; --";
      const query = db.select({ name: models.name }).from(models)
        .innerJoin(organizations, eq(models.organizationId, organizations.id))
        .where(eq(organizations.slug, value)).toSQL();
      expect(query.sql).toContain('inner join "organizations"');
      expect(query.sql).toContain('"organizations"."slug" = $1');
      expect(query.sql).not.toContain(value);
      expect(query.params).toEqual([value]);
    } finally {
      await db.$client.end();
    }
  });
});
