// The parts a signed-in person depends on, on this computer, for session-journey-browser-check.mjs (#2305):
//   browser → https://gefi.io (built web app) → https://api.gefi.test (this file's gate) → serve.ts in staging mode, as gefi_app → PostgreSQL
//                                                                  serve.ts → identity socket → identity-relay.ts → gefi-auth worker
// Real: the web app and its relay, the API, the identity relay, the verifier worker, the migrations, the database role and row-level security.
// Stood in for: Google (google.mjs), DNS and certificates (child.mjs). The gate only passes requests on, holds one when asked, and notes what happened.
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp, request as requestHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { googleStandIn } from "./google.mjs";
import worker from "../../../../../infrastructure/cloudflare/workers/auth/src/index.ts";
import { startIdentityRelay } from "../../../api/src/identity-relay.ts";
import { PROJECT_PERMISSIONS } from "../../../api/src/project-routes.ts";
import { postgresRepository } from "../../../../packages/db/src/index.ts";
import { DATABASE_ROLES } from "../../../../packages/db/src/row-level-security.ts";
import { dataset, datasetsAs, ORG, OTHER, personId, policy, PROJECT, PROVIDER, provision } from "../../../../packages/db/tests/dataset-uploads-fixture.ts";

const file = (path) => fileURLToPath(new URL(path, import.meta.url)), db = file("../../../../packages/db/"), api = file("../../../api/");
const fromDb = createRequire(join(db, "package.json"));
const API = "api.gefi.test", AUDIENCE = "gefi-api:user:staging";
export { ORG, OTHER, personId, PROJECT };

/** Google accounts. `other` belongs to a second organisation whose people, project and names are the same words. */
export const accounts = Object.fromEntries([["owner", "uploader@upload-a.example.test"], ["controller", "controller@upload-a.example.test"], ["outsider", "outsider@upload-a.example.test"],
  ["other", "uploader@upload-b.example.test"], ["newcomer", "newcomer@example.test"], ["stranger", "stranger@example.test"]].map(([name, email], index) => [name, { email, sub: `11000000000000000${index}` }]));

function certificates(directory) {
  const at = (name) => join(directory, name), run = (...args) => execFileSync("openssl", args, { stdio: "pipe" });
  run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=GeFi journey test CA", "-keyout", at("ca.key"), "-out", at("ca.pem"));
  run("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=gefi.io", "-keyout", at("leaf.key"), "-out", at("leaf.csr"));
  writeFileSync(at("names"), `subjectAltName=${["gefi.io", API, "accounts.google.com", "oauth2.googleapis.com", "www.googleapis.com"].map((name) => `DNS:${name}`).join(",")}`);
  run("x509", "-req", "-in", at("leaf.csr"), "-CA", at("ca.pem"), "-CAkey", at("ca.key"), "-CAcreateserial", "-days", "2", "-extfile", at("names"), "-out", at("leaf.pem"));
  const pin = createHash("sha256").update(new X509Certificate(readFileSync(at("leaf.pem"))).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  return { ca: at("ca.pem"), key: at("leaf.key"), cert: at("leaf.pem"), pin };
}

/** Paths as they are noted: no id, no token. */
const redact = (url) => new URL(url, "https://x").pathname.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "{id}");

export async function startStack(databaseUrl) {
  const parsed = new URL(databaseUrl);
  assert.ok(parsed.hostname === "127.0.0.1" && parsed.pathname.endsWith("_test"), "the database must be a disposable loopback *_test database");
  const directory = mkdtempSync(join(tmpdir(), "gefi-session-journey-")), tls = certificates(directory), closers = [], outbound = [];
  const close = async () => { for (const end of closers.reverse()) await Promise.resolve(end()).catch((error) => console.error(`close: ${error.message}`)); rmSync(directory, { recursive: true, force: true }); };
  const listen = async (server, port = 0) => { server.listen(port, "127.0.0.1"); await once(server, "listening"); closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(done); })); return server.address().port; };
  const secure = { key: readFileSync(tls.key), cert: readFileSync(tls.cert) };
  try {
    // 1. Two organisations with the same words in them, then the API's own database role.
    const postgres = fromDb("postgres"), { drizzle } = fromDb("drizzle-orm/postgres-js"), { migrate } = fromDb("drizzle-orm/postgres-js/migrator");
    const sql = postgres(databaseUrl, { onnotice: () => {} });
    closers.push(() => sql.end());
    assert.equal((await sql`select to_regclass('public.organizations') as found`)[0].found, null, "the database must be empty");
    await migrate(drizzle(sql), { migrationsFolder: join(db, "drizzle") });
    await sql.unsafe(readFileSync(join(db, "scripts/setup-database-roles.sql"), "utf8"));
    await provision(sql);
    const restricted = new URL(databaseUrl);
    restricted.username = DATABASE_ROLES.application;
    const setup = postgresRepository(restricted.href);
    for (const org of [ORG, OTHER]) { await datasetsAs(setup, "uploader", org).register(dataset(org)); await datasetsAs(setup, "uploader", org).policy(policy(1, {}, org)); }
    await setup.close();
    for (const [name, person, org] of [["owner", "uploader", ORG], ["controller", "controller", ORG], ["outsider", "outsider", ORG], ["other", "uploader", OTHER]])
      await sql`update users set identity_subject = ${`google|${accounts[name].sub}`} where id = ${personId(person, org)}`;
    await sql`update memberships set role = 'owner' where user_id in (${personId("uploader")}, ${personId("uploader", OTHER)})`;
    await sql`update domain_project_grants set permissions = ${[...PROJECT_PERMISSIONS]} where user_id in (${personId("uploader")}, ${personId("uploader", OTHER)})`;

    // 2. Google, and the verifier worker behind the operator's relay. The worker's only outside call is for Google's keys.
    const clientId = "journey.apps.googleusercontent.com", secret = randomBytes(24).toString("hex");
    const google = await googleStandIn({ clientId, secret, callback: "https://gefi.io/api/auth/google/callback", accounts });
    const googlePort = await listen(createHttps(secure, (request, response) => { google.handle(request, response).catch((error) => response.destroy(error)); }));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.href === "https://www.googleapis.com/oauth2/v3/certs") return Response.json(google.jwks);
      if (url.hostname !== "127.0.0.1") { outbound.push(url.hostname); throw new Error(`outbound call refused: ${url.hostname}`); }
      return realFetch(input, init);
    };
    closers.push(() => { globalThis.fetch = realFetch; });
    const workerEnv = { GOOGLE_OAUTH_CLIENT_ID: clientId, AUTH_USER_AUDIENCE: AUDIENCE, AUTH_ENVIRONMENT: "staging" };
    const verifier = await listen(createHttp(async (request, response) => {
      request.resume();
      const answer = await worker.fetch(new Request("https://gefi-auth/v1/verify", { method: request.method, headers: request.headers.authorization ? { authorization: request.headers.authorization } : {} }), workerEnv);
      response.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text());
    }));
    const socket = join(directory, "identity.sock");
    const relay = await startIdentityRelay({ socketPath: socket, upstream: new URL(`http://127.0.0.1:${verifier}/v1/verify`), socketMode: 0o600, timeoutMs: 5500 });
    closers.push(() => relay.close());

    // 3. The API and the web app, each in its own process that cannot reach any other computer.
    const child = async (module, args, options) => {
      const process_ = fork(module, args, { ...options, stdio: ["ignore", "pipe", "pipe", "ipc"], execArgv: options.execArgv ?? [] });
      let output = "", ready;
      const started = new Promise((resolve, reject) => { ready = resolve; process_.once("exit", (code) => reject(new Error(`${module} stopped (${code}): ${output.slice(-3000)}`))); setTimeout(() => reject(new Error(`${module} did not start: ${output.slice(-3000)}`)), 60_000).unref(); });
      started.catch(() => {});
      for (const stream of [process_.stdout, process_.stderr]) stream.on("data", (bytes) => {
        output += bytes;
        for (const [, host] of String(bytes).matchAll(/JOURNEY-OUTBOUND (\S+)/g)) outbound.push(host);
        if (/gefi-api listening/.test(output)) ready();
      });
      process_.on("message", (message) => { if (message?.ready) ready(); });
      closers.push(async () => { if (process_.exitCode === null && process_.signalCode === null) { process_.kill(); await once(process_, "exit"); } });
      await started;
      return Object.assign(process_, { output: () => output });
    };
    const free = async () => { const probe = createHttp(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); await new Promise((done) => probe.close(done)); return port; };
    const preload = file("./child.mjs"), base = { PATH: process.env.PATH, NODE_ENV: "production", NODE_EXTRA_CA_CERTS: tls.ca, NEXT_TELEMETRY_DISABLED: "1", GEFI_MODE: "staging", GEFI_IDENTITY_ENVIRONMENT: "staging", GOOGLE_OAUTH_CLIENT_ID: clientId };
    const apiPort = await free(), webPort = await free();
    const apiProcess = await child(join(api, "src/serve.ts"), [], { cwd: api, execArgv: ["--import", createRequire(join(api, "package.json")).resolve("tsx"), "--import", preload], env: { ...base,
      GEFI_JOURNEY_HOSTS: "{}", PORT: String(apiPort), GEFI_BIND_HOST: "127.0.0.1", DATABASE_URL: restricted.href, GEFI_ORGANIZATION_ID: ORG,
      GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: AUDIENCE, QUANT_ENGINE_URL: "http://127.0.0.1:9", ZK_VERIFIER_URL: "http://127.0.0.1:9" } });

    // 4. The gate between the web app and the API.
    const seen = [], holds = [];
    const gate = await listen(createHttps(secure, async (request, response) => {
      const entry = { method: request.method, path: redact(request.url), status: 0, bearer: /^Bearer eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(request.headers.authorization ?? ""), session: Boolean(request.headers["x-gefi-session"]) };
      seen.push(entry);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const hold = holds.find((item) => !item.used && item.matches(entry));
      if (hold) { hold.used = true; hold.arrived(entry); await hold.released; }
      const onward = requestHttp({ host: "127.0.0.1", port: apiPort, path: request.url, method: request.method, headers: request.headers }, (answer) => { entry.status = answer.statusCode; response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
      onward.on("error", () => response.destroy());
      onward.end(Buffer.concat(chunks));
    }));
    /** Stops the next request that matches, before the API sees it. `here` gives its note, which later holds the API's answer. */
    const hold = (method, end) => {
      let arrived, release;
      const here = new Promise((done, fail) => { const late = setTimeout(() => fail(new Error(`no ${method} …${end} came within 30 seconds`)), 30_000); arrived = (entry) => { clearTimeout(late); done(entry); }; }), released = new Promise((done) => { release = done; });
      holds.push({ used: false, matches: (entry) => entry.method === method && entry.path.endsWith(end), arrived, released });
      here.catch(() => {}); // Whoever waits for it gets the error.
      return { here, release };
    };
    const web = await child(preload, [String(webPort), tls.key, tls.cert], { cwd: file("../.."), env: { ...base,
      GEFI_JOURNEY_HOSTS: JSON.stringify({ [API]: gate, "oauth2.googleapis.com": googlePort, "www.googleapis.com": googlePort }), API_INTERNAL_URL: `https://${API}`, GOOGLE_OAUTH_CLIENT_SECRET: secret } });
    /** Moves the web app's clock, and no other. */
    const webClock = async (ahead) => { const set = once(web, "message"); web.send({ clock: ahead }); assert.deepEqual((await set)[0], { clock: ahead }); };
    const role = (await sql`select rolsuper, rolbypassrls from pg_roles where rolname = ${DATABASE_ROLES.application}`)[0];
    assert.deepEqual({ ...role }, { rolsuper: false, rolbypassrls: false });
    return { sql, seen, hold, webClock, outbound, google, close, logs: () => ({ api: apiProcess.output().slice(-3000), web: web.output().slice(-3000) }),
      browserArgs: ["--no-proxy-server", `--ignore-certificate-errors-spki-list=${tls.pin}`, `--host-resolver-rules=MAP gefi.io:443 127.0.0.1:${webPort}, MAP accounts.google.com:443 127.0.0.1:${googlePort}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`],
      allowProvider: (userId) => sql`insert into domain_dataset_provider_grants(organization_id, project_id, provider_id, user_id) values (${ORG}, ${PROJECT}, ${PROVIDER}, ${userId})
        on conflict (organization_id, project_id, user_id, provider_id) do update set revoked_at = null, created_at = excluded.created_at` };
  } catch (error) { await close(); throw error; }
}
