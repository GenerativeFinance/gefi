// #83: withdrawing the approval of a model version on /workspace/models, against the real API, PostgreSQL and the pinned
// Python model. Run with tsx after `next build`. It needs an empty database whose name ends in _test:
//   GEFI_MODEL_RUN_DATABASE_URL=postgres://…/x_test GEFI_MODEL_RUN_PYTHON=/usr/bin/python3.11 CHROMIUM_EXECUTABLE_PATH=… \
//     pnpm test:model-approval-browser
// Synthetic data. Each identity is a bearer token that the check adds to the requests. Covers: a viewer is not offered it;
// an empty reason; keeping the approval; a withdrawal whose answer is lost, sent again; what the service stored; the
// version can no longer be run; an approval that someone else withdrew first; keyboard; 1440/390/320 px and 200 %.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const database = process.env.GEFI_MODEL_RUN_DATABASE_URL, python = process.env.GEFI_MODEL_RUN_PYTHON;
assert.ok(database && new URL(database).pathname.endsWith("_test") && python, "set an empty *_test database and the Python to use");
const evidence = process.env.WEB_TEST_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
const root = fileURLToPath(new URL("../../../", import.meta.url));
const load = (path) => import(pathToFileURL(join(root, path)).href);
const fromDb = createRequire(join(root, "packages/db/package.json"));
const postgres = fromDb("postgres"), { drizzle } = fromDb("drizzle-orm/postgres-js"), { migrate } = fromDb("drizzle-orm/postgres-js/migrator");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { createApp } = await load("apps/api/src/index.ts");
const { valuationOptionsFromEnvironment } = await load("apps/api/src/valuation-producer.ts");
const { admissionBundleOptionsFromEnvironment } = await load("apps/api/src/admission-bundle-runtime.ts");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

const org = randomUUID(), people = {
  owner: { id: randomUUID(), subject: "github|8301", token: "Bearer gho_approvalOwner", role: "owner" },
  viewer: { id: randomUUID(), subject: "github|8302", token: "Bearer gho_approvalViewer", role: "viewer" },
};
const sql = postgres(database, { onnotice: () => {} }), repo = postgresRepository(database), model = randomUUID();
const VERSION = "merger-1_0_0", REASON = "The study used a wrong tax rate";
let next, browser, server, loseNext = false;
const writes = [], errors = [];
try {
  const app = createApp(repo, org, { mode: "authenticated", identityEnvironment: "dev", audience: "model-approval", verifyIdentity: async (request) => {
    const person = Object.values(people).find((row) => row.token === request.headers.get("authorization"));
    if (!person) return { active: false };
    const iat = Math.floor(Date.now() / 1000) - 1;
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: person.subject, aud: "model-approval", iat, exp: iat + 60 } };
  } }, undefined, undefined, undefined, undefined, undefined, await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined,
  await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python }));
  await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
  await sql`insert into organizations(id,name,slug) values (${org},'Model approval','model-approval')`;
  for (const [name, person] of Object.entries(people)) {
    await sql`insert into users(id,email,display_name,identity_subject) values (${person.id},${`${name}@example.test`},${name},${person.subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${person.id},${person.role})`;
  }
  const headers = { authorization: people.owner.token, "content-type": "application/json" };
  const call = (path, key, body) => app.request(path, { method: "POST", headers: { ...headers, "idempotency-key": key }, body: JSON.stringify(body) });
  const { projectId } = await (await call("/v1/projects", "approval-project", { name: "Model approval" })).json();
  await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${org},${projectId},${people.viewer.id},ARRAY['models:read'])`;
  await repo.transaction(org, async (state) => {
    const content = '{"fixture":"model-approval"}', artifact = randomUUID(), stamp = new Date(), hash = sha(content);
    state.models.push({ id: model, organizationId: org, projectId, name: "Synthetic study", version: 1, status: "draft", contentHash: hash, createdAt: stamp, updatedAt: stamp });
    state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content, sha256: hash, mediaType: "application/json", createdBy: people.owner.id, createdAt: stamp });
    state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
  });
  const bundle = await readFile(join(root, "ci/fixtures/gfm-admission-GF-M21.json")), registry = `/v1/projects/${projectId}/model-registry/${VERSION}`;
  const adopted = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, { method: "POST", headers: { ...headers, "x-content-sha256": sha(bundle) }, body: new Uint8Array(bundle) });
  assert.equal(adopted.status, 201);
  const { resultId } = await adopted.json();
  assert.equal((await call(registry, "", { experimentResultId: resultId })).status, 201);
  let approvals = 0;
  const approve = async () => {
    const answer = await call(`${registry}/activations`, `approval-${++approvals}`, { capability: "deterministic", experimentResultId: resultId,
      permittedUse: ["Reproduce the recorded study"], limitations: ["Synthetic inputs"], reason: "Browser check" });
    assert.equal(answer.status, 201);
    return (await answer.json()).activationId;
  };
  const stored = (id) => sql`select reason, revoked_by from domain_model_activation_revocations where activation_id=${id}`;

  server = createServer(async (incoming, outgoing) => {
    try {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const body = Buffer.concat(chunks), write = incoming.method !== "GET";
      if (write) writes.push(incoming.url);
      const response = await app.request(incoming.url, { method: incoming.method, headers: incoming.headers, ...(body.length && { body }) });
      const answer = Buffer.from(await response.arrayBuffer());
      if (write && loseNext) { loseNext = false; outgoing.writeHead(503, { "content-type": "application/json" }); return outgoing.end('{"error":"lost"}'); }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(answer);
    } catch (error) { outgoing.destroy(error); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = process.env.WEB_TEST_PORT ?? "39283", web = `http://127.0.0.1:${port}`, address = `${web}/workspace/models?project=${projectId}&version=${VERSION}`;
  next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "", ready = false;
  for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => { log += chunk; });
  for (let i = 0; i < 150 && next.exitCode === null && !ready; i++) { ready = await fetch(web).then((response) => response.ok, () => false); if (!ready) await wait(200); }
  assert.ok(ready, log);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true });

  const open = async (person, viewport, scale = 1) => {
    const context = await browser.newContext({ viewport: { width: Math.round(viewport / scale), height: 900 }, deviceScaleFactor: 2 * scale });
    await context.route(/\/api\/(workspace\/access|control\/)/, (route) => route.continue({ headers: { ...route.request().headers(), authorization: person.token } }));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(address);
    await page.getByTestId("registry-activations").waitFor();
    return { context, page, list: page.getByTestId("registry-activations"), start: page.getByRole("button", { name: "Withdraw this approval" }),
      form: page.getByTestId("withdrawal-form"), submit: page.getByRole("button", { name: "Withdraw the approval", exact: true }), reason: page.getByLabel("Why is it withdrawn?"),
      problem: page.getByTestId("withdrawal-problem"), done: page.getByTestId("withdrawal-done"),
      shot: (name) => evidence ? page.screenshot({ path: join(evidence, `${name}.png`), fullPage: true }) : null,
      fits: async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `the page scrolls sideways at ${viewport}/${scale}`) };
  };
  const focused = (page, testId) => page.waitForFunction((id) => document.activeElement?.getAttribute("data-testid") === id, testId);

  const first = await approve();
  // A viewer reads the approval and is not offered the withdrawal. The service refuses the same request.
  const viewer = await open(people.viewer, 1440);
  assert.match(await viewer.list.innerText(), /deterministic: active/);
  assert.equal(await viewer.start.count(), 0);
  assert.equal((await app.request(`${registry}/activations/${first}/revocations`, { method: "POST", headers: { ...headers, authorization: people.viewer.token }, body: '{"reason":"x"}' })).status, 403);
  assert.equal((await stored(first)).length, 0);

  // The owner, by keyboard: an empty reason sends nothing, and "Keep the approval" returns to where it began.
  const owner = await open(people.owner, 1440), { page } = owner;
  await page.getByTestId("model-run-panel").getByRole("button", { name: "Run the model" }).waitFor();
  await owner.start.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "withdrawal-reason");
  await owner.submit.click();
  await owner.problem.getByText("Write why the approval is withdrawn.", { exact: false }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "withdrawal-reason");
  assert.equal(await owner.reason.getAttribute("aria-invalid"), "true");
  await page.getByRole("button", { name: "Keep the approval" }).click();
  await page.waitForFunction(() => document.activeElement?.textContent === "Withdraw this approval");
  assert.deepEqual(writes, []);

  // The service stores the withdrawal but its answer is lost. The page says so, keeps the reason, and sending again is safe.
  await owner.start.click();
  await owner.reason.fill(`  ${REASON}  `);
  await owner.shot("withdraw-form");
  loseNext = true;
  await owner.submit.click();
  await owner.problem.getByText("may or may not be withdrawn", { exact: false }).waitFor();
  await focused(page, "withdrawal-problem");
  assert.equal(await owner.reason.inputValue(), `  ${REASON}  `);
  await owner.shot("withdraw-lost");
  await owner.submit.click();
  await owner.done.getByText("The approval is withdrawn.", { exact: false }).waitFor();
  await focused(page, "withdrawal-done");
  assert.match(await owner.list.innerText(), new RegExp(`deterministic: revoked .*Reason: ${REASON}`, "s"));
  assert.equal(await owner.start.count(), 0);
  assert.equal(writes.length, 2);
  assert.deepEqual([...await stored(first)], [{ reason: REASON, revoked_by: people.owner.id }]);
  // Now the version cannot be run, on the page and in the service.
  await page.getByText("This version cannot be run in this project now.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Run the model" }).count(), 0);
  assert.equal((await (await app.request(registry, { headers })).json()).execution.reason, "valuation_activation_unavailable");
  await owner.shot("withdraw-done");
  // A viewer sees that it is withdrawn, and not the reason.
  await viewer.page.reload();
  await viewer.list.getByText("withdrawn", { exact: false }).waitFor();
  assert.ok(!(await viewer.list.innerText()).includes(REASON));

  // Someone else withdraws a new approval while the form is open: the page does not present that as this person's.
  const second = await approve();
  await page.reload();
  await owner.start.click();
  await owner.reason.fill("My own reason");
  assert.equal((await call(`${registry}/activations/${second}/revocations`, "", { reason: "Earlier reason" })).status, 200);
  await owner.submit.click();
  await owner.done.getByText("Yours was not stored", { exact: false }).waitFor();
  assert.deepEqual((await stored(second)).map((row) => row.reason), ["Earlier reason"]);

  // After a lost answer the person can also just look: the page reads the approval again and shows it as withdrawn.
  const looked = await approve();
  await page.reload();
  await owner.start.click();
  await owner.reason.fill("Looked up");
  loseNext = true;
  await owner.submit.click();
  await page.getByRole("button", { name: "Check what is stored" }).click();
  await owner.list.getByText("Reason: Looked up", { exact: false }).waitFor();
  assert.equal(await owner.start.count(), 0);
  assert.deepEqual((await stored(looked)).map((row) => row.reason), ["Looked up"]);

  const third = await approve();
  for (const [width, scale] of [[390, 1], [320, 1], [1280, 2]]) {
    const small = await open(people.owner, width, scale);
    await small.start.click();
    await small.reason.fill("word ".repeat(60) + "x".repeat(200));
    await small.fits();
    await small.shot(`withdraw-form-${width}-${scale}`);
    await small.context.close();
  }
  assert.equal((await stored(third)).length, 0);
  assert.deepEqual(errors, []);
  console.log("model approval withdrawal: passed");
} finally {
  await browser?.close();
  next?.kill();
  server?.close();
  await sql.end();
  await repo.close?.();
}
