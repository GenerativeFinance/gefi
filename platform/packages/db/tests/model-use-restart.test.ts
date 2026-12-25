// #1543: a new process and a restarted PostgreSQL read back what model-use.test.ts left, then finish the open case.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { INSURER, LENDER, observation, scopeOf, testClock, usesAs, type Person, type TestClock } from "./model-use-fixture.js";

const url = process.env.TEST_MODEL_USE_DATABASE_URL, handoffPath = process.env.TEST_MODEL_USE_HANDOFF;
const lender = scopeOf(LENDER);

describe.skipIf(!url || !handoffPath)("model-use register after a PostgreSQL restart", () => {
  let repository: Repository, clock: TestClock;
  let kept: { suspended: string; sibling: string; dependent: string; caseId: string; waiting: string; insurerUse: string; aheadMs: number; detail: { history: unknown[]; observations: unknown[]; releases: unknown[] } };
  const as = (person: Person, organizationId = LENDER) => usesAs(repository, clock, organizationId, person);
  beforeAll(() => {
    kept = JSON.parse(readFileSync(handoffPath!, "utf8"));
    clock = testClock(kept.aheadMs);
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
  });
  afterAll(async () => { await repository?.close(); });

  it("keeps the case, the invalidated release, the runs and the dissent and still withholds the claim", async () => {
    const { status, detail } = await as("owner").inspect(lender, kept.suspended);
    expect(status).toBe("suspended");
    expect(JSON.parse(JSON.stringify({ history: detail!.history, observations: detail!.observations, releases: detail!.releases })))
      .toEqual({ history: kept.detail.history, observations: kept.detail.observations, releases: kept.detail.releases });
    expect(detail!.history.some(event => event.kind === "dissent")).toBe(true);
    expect(await as("admin").release(lender, kept.waiting)).toMatchObject({ status: "invalidated", caseId: kept.caseId });
    const requestedUse = "Rank synthetic loan applications for manual review";
    expect(await as("viewer").present(lender, kept.suspended, { requestedUse })).toEqual({ status: "withheld", reason: "suspended" });
    expect(await as("viewer", INSURER).inspect(scopeOf(INSURER), kept.insurerUse)).toMatchObject({ status: "active" });
  });

  it("reinstates a use the fault reached only after the case it came from is closed", async () => {
    const prepare = async (useId: string) => {
      await as("risk").remediate(lender, useId, { statement: "Synthetic repair after the restart", sourceBaselines: [] });
      clock.advance(3);
      const { observationId } = await as("monitor").observe(lender, useId, randomUUID(), observation(clock));
      return { observationId, evidenceExpiresAt: clock.at(480), nextReviewAt: clock.at(240), statement: "Synthetic decision" };
    };
    const sibling = await prepare(kept.sibling);
    await expect(as("second").reinstate(lender, kept.sibling, sibling)).rejects.toMatchObject({ reason: "origin_case_open" });
    expect(await as("second").reinstate(lender, kept.suspended, await prepare(kept.suspended))).toMatchObject({ status: "active" });
    expect(await as("second").reinstate(lender, kept.sibling, sibling)).toMatchObject({ status: "active" });
    expect(await as("second").reinstate(lender, kept.dependent, await prepare(kept.dependent))).toMatchObject({ status: "active" });
  });
});
