import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { organizations } from "./schema";

describe("PostgreSQL query generation after the Drizzle security update", () => {
  const dialect = new PgDialect();

  it("escapes embedded identifier delimiters without creating SQL syntax", () => {
    const identifier = 'name"; DROP TABLE organizations; --';
    const query = dialect.sqlToQuery(sql`select ${sql.identifier(identifier)} from ${organizations}`);

    expect(query.sql).toBe('select "name""; DROP TABLE organizations; --" from "organizations"');
    expect(query.params).toEqual([]);
  });

  it("keeps application schema references quoted and user values parameterized", () => {
    const name = "O'Reilly Capital";
    const query = dialect.sqlToQuery(
      sql`select ${organizations.id} from ${organizations} where ${organizations.name} = ${name}`,
    );

    expect(query.sql).toBe(
      'select "organizations"."id" from "organizations" where "organizations"."name" = $1',
    );
    expect(query.params).toEqual([name]);
  });
});
