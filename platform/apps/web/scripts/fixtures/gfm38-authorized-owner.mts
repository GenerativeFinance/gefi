/** Serves only the disposable #726 database seeded by runway-runs.test.ts. */
import { serve } from "../../../api/node_modules/@hono/node-server/dist/index.mjs";
import type { ApiSecurity } from "../../../api/src/authorization.js";
import { createApp } from "../../../api/src/index.js";
import { valuationOptionsFromEnvironment } from "../../../api/src/valuation-producer.js";
import { postgresRepository } from "../../../../packages/db/src/repository.js";

const database = process.env.TEST_RUNWAY_DATABASE_URL;
const python = process.env.TEST_RUNWAY_PYTHON;
const port = Number(process.env.TEST_RUNWAY_API_PORT);
if (!database || !python || !Number.isInteger(port) || port < 1 || port > 65_535 ||
  new URL(database).hostname !== "127.0.0.1") throw new Error("local #726 fixture configuration required");

const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
if (!producers?.get("runway-1_0_0")) throw new Error("fixture producer unavailable");

const repo = postgresRepository(database);
const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev",
  audience: "runway-test",
  verifyIdentity: async (request) => {
    if (request.headers.get("authorization") !== "Bearer gho_runwayFixture") return { active: false };
    const now = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: {
      iss: "https://github.com", sub: "github|8438", aud: "runway-test", iat: now - 1, exp: now + 60,
    } };
  },
};
const app = createApp(repo, "e4380000-0000-4000-8000-000000000001", security,
  undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
process.once("SIGTERM", () => { server.close(); void repo.close(); });
