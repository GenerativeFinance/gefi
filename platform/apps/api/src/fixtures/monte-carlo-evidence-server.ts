// Disposable authenticated API process for the GF-M88 restart acceptance test.
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { postgresRepository } from "@gefi/db";
import { admissionBundleOptionsFromEnvironment } from "../admission-bundle-runtime.js";
import { createApp } from "../index.js";

const database = process.env.TEST_MONTE_CARLO_EVIDENCE_URL;
const org = process.env.TEST_MONTE_CARLO_ORG;
const subject = process.env.TEST_MONTE_CARLO_SUBJECT;
const url = database ? new URL(database) : undefined;
if (process.env.NODE_ENV !== "test" || url?.hostname !== "127.0.0.1"
  || url.pathname !== "/gefi_monte_carlo_evidence_test" || !org || !subject || !process.send) {
  throw new Error("A parent process and dedicated loopback GF-M88 fixture are required");
}
const mode = process.argv[2];
if (mode !== "writer" && mode !== "reader") throw new Error("Invalid GF-M88 fixture mode");
const options = mode === "writer" ? await admissionBundleOptionsFromEnvironment({
  GEFI_SOURCE_ROOT: fileURLToPath(new URL("../../../..", import.meta.url)),
}) : undefined;
if (mode === "writer" && !options) throw new Error("Financial tier bundle verification is unavailable");

const repository = postgresRepository(url.href);
const audience = "monte-carlo-evidence-fixture";
const app = createApp(repository, org, {
  mode: "authenticated", identityEnvironment: "dev", audience,
  async verifyIdentity(request) {
    if (request.headers.get("authorization") !== "Bearer gho_montecarlofixture") return { active: false };
    const now = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: subject, aud: audience, iat: now - 1, exp: now + 60 } };
  },
}, undefined, undefined, undefined, undefined, undefined, options);
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, ({ port }) => process.send?.({ port }));

const stop = () => {
  server.close(async () => {
    await repository.close();
    if (process.connected) process.disconnect();
  });
};
process.once("SIGTERM", stop);
process.once("disconnect", () => { if (server.listening) stop(); });
