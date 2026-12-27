import { createMemoryStore, type MemoryStore, type Repository } from "@gefi/db";
import { describe, expect, it } from "vitest";
import type { ApiSecurity } from "./authorization.js";
import { createApp } from "./index.js";
import { createRequestQuota, isQuotaRoute, type RequestQuota } from "./request-quota.js";

const limits = { principal: { burst: 3, perMinute: 6 }, institution: { burst: 5, perMinute: 60 } };
const user = (organizationId: string, userId: string) => ({ organizationId, userId });

describe("request quota", () => {
  it("limits a person, then an institution, and gives a bounded wait", () => {
    let time = 0;
    const quota = createRequestQuota(limits, () => time);
    expect([1, 2, 3, 4].map(() => quota.take(user("a", "1")))).toEqual([null, null, null, 10]);
    expect([1, 2, 3].map(() => quota.take(user("a", "2")))).toEqual([null, null, 1]); // The institution has five.
    expect(quota.take(user("b", "1"))).toBeNull(); // Another institution, even with the same user id.
    time = 9_999;
    expect(quota.take(user("a", "1"))).toBe(1);
    time = 10_000;
    expect(quota.take(user("a", "1"))).toBeNull();
    expect(createRequestQuota({ ...limits, principal: { burst: 1, perMinute: 0.01 } }, () => 0)).toSatisfy((slow: RequestQuota) => slow.take(user("a", "1")) === null && slow.take(user("a", "1")) === 60);
  });

  it("uses nothing for a refused request, and never refills past the burst or for a clock that moves back", () => {
    let time = 0;
    const quota = createRequestQuota(limits, () => time);
    for (let n = 0; n < 50; n++) quota.take(user("a", "1"));
    expect([1, 2, 3].map(() => quota.take(user("a", "2")))).toEqual([null, null, 1]); // 47 refusals did not use the institution's share.
    time = 59_999; // Before idle callers are forgotten.
    expect([1, 2, 3, 4].map(() => quota.take(user("a", "1")))).toEqual([null, null, null, 10]);
    time = 0;
    expect(quota.take(user("a", "1"))).toBe(10);
  });

  it("forgets idle callers and rejects invalid limits", () => {
    let time = 0;
    const quota = createRequestQuota(limits, () => time);
    for (let n = 0; n < 500; n++) quota.take(user(`o${n}`, "1"));
    expect(quota.size()).toBe(1000);
    time = 60_000;
    quota.take(user("a", "1"));
    expect(quota.size()).toBe(2);
    for (const bad of [{ burst: 0, perMinute: 1 }, { burst: 1.5, perMinute: 1 }, { burst: 1, perMinute: 0 }, { burst: 1, perMinute: NaN }]) expect(() => createRequestQuota({ ...limits, principal: bad })).toThrow("invalid_quota");
  });

  it("counts changes and never the session routes", () => {
    expect([["POST", "/v1/models"], ["PUT", "/v1/projects/p/name"], ["DELETE", "/v1/x"], ["POST", "/v1/browser-sessions-other"], ["POST", "/v1/personal/runs"], ["POST", "/v1/personal/runs/RUN-0001/erasure"]].every(([method, path]) => isQuotaRoute(method!, path!))).toBe(true);
    expect([["GET", "/v1/models"], ["HEAD", "/v1/models"], ["POST", "/v1/browser-sessions"], ["POST", "/v1/browser-sessions/current/revocations"], ["POST", "/v1/users/u/browser-sessions/revocations"], ["POST", "/v1/personal/sessions"], ["POST", "/v1/personal/sessions/current/revocations"]].some(([method, path]) => isQuotaRoute(method!, path!))).toBe(false);
  });

  it("answers a burst with 429, does none of the refused work and leaves another institution usable", async () => {
    const orgs = ["15240000-0000-4000-8000-000000000001", "15240000-0000-4000-8000-000000000002"] as const, seconds = () => Math.floor(Date.now() / 1000);
    const quota = createRequestQuota(limits, () => 0);
    const setup = (org: string) => {
      const store: MemoryStore = createMemoryStore();
      store.models.length = 0;
      store.organizations.push({ id: org, name: "Synthetic", slug: org, createdAt: new Date() });
      store.users.push({ id: "u1", email: "a@synthetic.test", displayName: "A", identitySubject: "github|1", disabledAt: null, createdAt: new Date() });
      store.memberships.push({ id: "m1", organizationId: org, userId: "u1", role: "owner", createdAt: new Date(), removedAt: null });
      const security: ApiSecurity = { mode: "authenticated", audience: "gefi-api:user:test", identityEnvironment: "dev", quota, verifyIdentity: async () => ({ active: true, credential_type: "user",
        claims: { iss: "https://github.com", sub: "github|1", aud: "gefi-api:user:test", iat: seconds() - 1, exp: seconds() + 60 } }) };
      // The memory repository serves the demo only. This one stands in for PostgreSQL, whose suites cover its transactions.
      const app = createApp({ kind: "postgres", transaction: async (_tenant: string, work: (state: MemoryStore) => Promise<unknown>) => work(store),
        administerMembers: async (_tenant: string, work: (state: MemoryStore, provision: () => Promise<never>) => Promise<unknown>) => work(store, async () => { throw new Error("unused"); }) } as unknown as Repository, org, security);
      const call = (method: string, body?: object) => app.request("/v1/models", { method, headers: { authorization: "Bearer gho_synthetic", "content-type": "application/json" }, body: body && JSON.stringify(body) });
      const accept = () => app.request("/v1/invitations/acceptances", { method: "POST", headers: { authorization: "Bearer gho_synthetic", "content-type": "application/json" }, body: JSON.stringify({ token: "x" }) });
      return { store, call, accept, ai: () => app.request("/v1/ai/no-such-tool", { method: "POST", headers: { authorization: "Bearer gho_synthetic", "content-type": "application/json" }, body: "{}" }), create: (n: number) => call("POST", { organizationId: org, name: `Model ${n}` }) };
    };
    const [first, second] = [setup(orgs[0]), setup(orgs[1])];
    const answers = await Promise.all(Array.from({ length: 12 }, (_, n) => first.create(n)));
    expect(answers.map(answer => answer.status).sort()).toEqual([...Array(3).fill(201), ...Array(9).fill(429)]);
    const refused = answers.find(answer => answer.status === 429)!;
    expect([await refused.json(), refused.headers.get("retry-after")]).toEqual([{ error: "too_many_requests" }, "10"]);
    expect(first.store.models).toHaveLength(3);
    const audited = first.store.auditEvents.length, flood = await Promise.all(Array.from({ length: 5 }, () => first.ai()));
    expect([flood.map(answer => answer.status), first.store.auditEvents.length - audited]).toEqual([Array(5).fill(429), 0]);
    expect([(await first.call("GET")).status, (await second.create(1)).status]).toEqual([200, 201]);
    // Someone who tries invitation codes meets the same limit, and uses none of the institution's.
    const [quiet, tries] = [setup(orgs[1]), await Promise.all(Array.from({ length: 6 }, () => second.accept()))];
    expect(tries.map(answer => answer.status === 429)).toEqual([false, false, false, true, true, true]);
    expect((await quiet.create(2)).status).toBe(201);
  });
});
