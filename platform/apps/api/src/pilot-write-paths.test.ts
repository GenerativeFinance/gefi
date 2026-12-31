// #2331: every write route has a row, and what the page says about today is read from the running code.
import { randomUUID } from "node:crypto";
import { createMemoryStore, type MemoryStore, type Repository } from "@gefi/db";
import { describe, expect, it } from "vitest";
import { authorizeRoute, isMemberAdministrationRoute, type ApiSecurity } from "./authorization";
import { createApp } from "./index";
import { MEMBER_ROLES } from "./member-routes";
import { PILOT_NOTICE_VERSION } from "./pilot-notice";
import { WRITE_PATHS, type Carries, type Proposal } from "./pilot-write-paths";

const ORG = randomUUID(), USER = randomUUID(), SUBJECT = "github|2331";
const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "write-paths", verifyIdentity: async () => {
  const iat = Math.floor(Date.now() / 1000);
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: SUBJECT, aud: "write-paths", iat, exp: iat + 60 } };
} };
/** Memory storage with the calls that only PostgreSQL offers, so that every route reaches the notice check. */
function staging(noticeVersion: string | null, agents = false) {
  const store = createMemoryStore(), session = randomUUID();
  store.organizations.push({ id: ORG, name: "Synthetic", slug: "synthetic", createdAt: new Date() });
  store.users.push({ id: USER, email: "owner@example.test", displayName: "Owner", identitySubject: SUBJECT, disabledAt: null, createdAt: new Date() } as MemoryStore["users"][number]);
  store.memberships.push({ id: randomUUID(), organizationId: ORG, userId: USER, role: "owner", createdAt: new Date() } as unknown as MemoryStore["memberships"][number]);
  store.browserSessions.push({ id: session, organizationId: ORG, userId: USER, identitySubject: SUBJECT, signInDigest: "0".repeat(64), createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null, revokedReason: null, revokedBy: null, noticeVersion, noticeAcknowledgedAt: null });
  const run = (_tenant: string | null, work: (state: MemoryStore) => Promise<unknown>) => work(store);
  const app = createApp({ kind: "memory", transaction: run, administer: run, administerMembers: run } as unknown as Repository, ORG, { ...security, agents } as ApiSecurity, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, "staging");
  const ask = async (route: string) => {
    const [method, path] = route.split(" ") as [string, string];
    const response = await app.request(path.replace(/:[a-zA-Z]+/g, "x"), { method, headers: { authorization: "Bearer gho_synthetic", "x-gefi-session": session, "content-type": "application/json" }, body: "{}" });
    return { status: response.status, error: (await response.json().catch(() => ({})) as { error?: string }).error };
  };
  return { app, ask, session };
}

const rows = WRITE_PATHS.flatMap(group => group.rows), routes = rows.map(([route]) => route);
const asksToday = async () => {
  const found = new Set<string>();
  for (const route of routes) {
    // A fresh session each time, because one of these routes signs out.
    const { status, error } = await staging(null).ask(route);
    // A request that never reached the check would look like a route that does not ask.
    if (status === 401 && !route.includes("/v1/personal/") || status >= 500 && error === undefined) throw new Error(`${route} was stopped before the notice check: ${status} ${error}`);
    if (error === "pilot_notice_not_acknowledged") found.add(route);
  }
  return found;
};
/** The roles that the route check lets through. The handler may ask for more, such as a project permission. */
function roles(route: string): string {
  const [method, path] = route.split(" ") as [string, string], concrete = path.replace(":action", "apply").replace(/:[a-zA-Z]+/g, "x");
  if (path.startsWith("/v1/personal/")) return "the signed-in person";
  if (path === "/v1/invitations/acceptances") return "the invited person";
  if (path === "/v1/billing/webhook") return "the payment provider";
  if (path.endsWith("/:roundId/updates")) return "an enrolled participant";
  const held = MEMBER_ROLES.filter(role => { try { authorizeRoute({ userId: USER, organizationId: ORG, subject: SUBJECT, email: "", role }, method, concrete); return true; } catch { return false; } });
  return held.length === MEMBER_ROLES.length ? "every member" : held.length > MEMBER_ROLES.length / 2 ? `every member except ${MEMBER_ROLES.filter(role => !held.includes(role)).join(", ")}` : held.join(", ") || "nobody";
}

const CARRIES: Record<Carries, string> = { file: "file", amounts: "amounts", text: "free text", people: "a named person", choice: "choices only", machine: "a program's message" };
const PROPOSAL: Record<Proposal, string> = { open: "always", notice: "after the notice", fixture: "listed synthetic files only", off: "not in this pilot" };
const IN_REQUEST = ["POST /v1/personal/workspace", "POST /v1/personal/runs"];

async function page() {
  const asked = await asksToday(), count = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).length;
  const uncovered = (kind: Carries) => count(([route, carries]) => carries === kind && !asked.has(route) && !IN_REQUEST.includes(route));
  return `# Write paths and the venture pilot

This page lists every route of the API that can write. It shows what a request may carry, who may send it, whether staging asks for the synthetic-data notice first, and a proposal for the pilot (#2331).

**The proposal is not in force.** The owner has to review it first. Nothing at run time reads it.

The page is generated from \`apps/api/src/pilot-write-paths.ts\`. To update it, run \`pnpm --filter @gefi/api exec vitest run src/pilot-write-paths.test.ts -u\`. A new write route without a row fails that test.

## What staging does today

- **The notice covers ${asked.size} of ${rows.length} write routes.** These are the routes whose names say that they start a run. Two routes of My workspace carry the notice in the request instead, and that workspace is off.
- **A file can be uploaded without the notice.** The API checks permission, source right, size and SHA-256. It does not check that the file is synthetic.
- **Of the routes without the notice, ${uncovered("amounts")} accept amounts, ${uncovered("file")} accept a file and ${uncovered("text")} accept free text.**
- **Pages outside the pilot only leave the menu.** They still open by address, with the label "Prototype". The browser relay forwards any \`/v1\` route, so the API alone decides.
- **A person can accept the notice and still type real figures.** No check here can tell whether a number is real. Someone has to supervise free entry.

## The proposal

| Rule | Meaning | Routes |
|---|---|---|
${(Object.keys(PROPOSAL) as Proposal[]).map(rule => `| ${PROPOSAL[rule]} | ${{ open: "Signs in, ends, withdraws, removes or puts on hold. A notice must never stop these", notice: "The same check as for a run today", fixture: "The declared SHA-256 must be on a reviewed list. The API checks it before it takes the first byte, for each part and at completion", off: "Refused in staging, before anything is written" }[rule]} | ${count(([, , proposal]) => proposal === rule)} |`).join("\n")}

The proposal follows the pilot's path: sign in, open a project, run GF-M32 and GF-M38, have another person review the result, export the evidence, and leave.

## Questions for the owner

1. Is this the right path, and should anything marked "not in this pilot" stay available?
2. Who reviews the list of synthetic files, and may a partner bring a fictional file of their own?
3. Should names and free text also wait for the notice, as proposed?

## Every write route
${WRITE_PATHS.map(group => `
### ${group.title}

${group.checks}

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
${group.rows.map(([route, carries, proposal]) => `| \`${route}\` | ${CARRIES[carries]} | ${roles(route)} | ${asked.has(route) ? "yes" : IN_REQUEST.includes(route) ? "in the request" : "no"} | ${PROPOSAL[proposal]} |`).join("\n")}
`).join("")}`;
}

describe("write paths of the venture pilot (#2331)", () => {
  it("has one row for every registered write route, and none for a route that is gone", () => {
    const registered = (staging(null).app as unknown as { routes: { method: string; path: string }[] }).routes.filter(route => !["GET", "ALL"].includes(route.method)).map(route => `${route.method} ${route.path}`);
    expect([...routes].sort()).toEqual([...new Set(registered)].sort());
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("asks for the notice on the routes that start a run and on no other, and stops asking once it is accepted", async () => {
    const asked = await asksToday();
    expect([...asked].sort()).toEqual(["POST /v1/ai/tools/:tool", "POST /v1/ai/tools/project_cash", "POST /v1/federation/rounds", "POST /v1/federation/rounds/:roundId/aggregate", "POST /v1/financial/cash-runs",
      "POST /v1/financial/cash-runs/:id/replays", "POST /v1/generative/attempts", "POST /v1/models/:modelId/calculations", "POST /v1/models/:modelId/validations",
      "POST /v1/projects/:projectId/backtests/comparisons", "POST /v1/projects/:projectId/backtests/previews", "POST /v1/projects/:projectId/backtests/studies/:studyId/versions/:version/runs",
      "POST /v1/projects/:projectId/model-registry/:versionId/runs", "POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays",
      // Starts no run. The notice check goes by the last word of the path.
      "POST /v1/projects/:projectId/model-uses/:id/validations", "POST /v1/projects/:projectId/scenario-comparisons/:comparisonId/resumptions"]);
    for (const route of asked) expect((await staging(PILOT_NOTICE_VERSION).ask(route)).error, route).not.toBe("pilot_notice_not_acknowledged");
  });

  it("does not let an agent start a run without the notice", async () => {
    const run = async (noticeVersion: string | null) => {
      const { app, session } = staging(noticeVersion, true);
      const response = await app.request("/v1/mcp", { method: "POST", headers: { authorization: "Bearer gho_synthetic", "x-gefi-session": session, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "project_cash", arguments: { idempotencyKey: "agent-notice", request: {} } } }) });
      return response.text();
    };
    expect(await run(null)).toContain("pilot_notice_not_acknowledged");
    expect(await run(PILOT_NOTICE_VERSION)).not.toContain("pilot_notice_not_acknowledged");
  });

  it("answers an unknown route as not found, before and after the notice", async () => {
    for (const version of [null, PILOT_NOTICE_VERSION]) for (const route of ["POST /v1/projects/x/imports", "PUT /v1/projects/x/dataset-uploads/y", "DELETE /v1/projects/x"]) expect([403, 404], route).toContain((await staging(version).ask(route)).status);
  });

  it("never proposes to hold back what ends or removes something", () => {
    for (const [route, , proposal] of rows) if (/(?:revocations?|removal|withdrawal|withdrawals|erasure|cancellation|archive|expirations|\/end|\/holds)$/.test(route)) expect(proposal, route).toBe("open");
    for (const [route, , proposal] of rows) if (isMemberAdministrationRoute("POST", route.split(" ")[1]!.replace(/:[a-zA-Z]+/g, "x"))) expect(["open", "notice"], route).toContain(proposal);
  });

  it("matches the generated page", async () => { await expect(await page()).toMatchFileSnapshot("../../../docs/security/pilot-write-paths.md"); });
});
