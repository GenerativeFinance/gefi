import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { authorizeRoute, isJobObservationRoute, type Principal } from "./authorization";
import { JobObservation, JobObservationBatch, observationId } from "./job-observations";

// Produced by Session 04's measurements.normalize (see the adjacent .py generator).
const golden: Record<string, unknown>[] = JSON.parse(readFileSync(new URL("./fixtures/native-observations.golden.json", import.meta.url), "utf8"));

describe("job lifecycle observation contract", () => {
  it("parses Python-normalized records and reproduces their observation ids byte for byte", () => {
    expect(golden.map(record => record.event)).toEqual(["worker_ready", "native_operation_observed", "supervisor_shutdown"]);
    for (const record of golden) expect(observationId(JobObservation.parse(record))).toBe(record.observationId);
  });

  it("keeps unmeasured per-attempt CPU, GPU and cost explicitly unavailable", () => {
    for (const field of ["perAttemptCpuSeconds", "costMicros", "gpuUsage"]) {
      expect(() => JobObservation.parse({ ...golden[2], [field]: 0 })).toThrow();
      expect(() => JobObservation.parse({ ...golden[2], [field]: undefined })).toThrow();
    }
    expect(JobObservation.parse(golden[0]).nativeOperationWallSeconds).toBeNull();
  });

  it("rejects unknown fields, invalid measurements, non-ASCII subjects and oversized batches", () => {
    expect(() => JobObservation.parse({ ...golden[1], executionStopped: true })).toThrow();
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => JobObservation.parse({ ...golden[2], residentLifetimeUserCpuSeconds: value })).toThrow();
    }
    expect(() => JobObservation.parse({ ...golden[0], execution: { ...(golden[0].execution as object), worker_subject: "github|é" } })).toThrow();
    expect(() => JobObservationBatch.parse({ observations: [] })).toThrow();
    expect(() => JobObservationBatch.parse({ observations: Array(257).fill(golden[0]) })).toThrow();
  });

  it("lets supervisors append and project readers retrieve, and denies other job paths", () => {
    const path = "/v1/projects/portfolio/jobs/job-one/observations";
    const as = (role: string): Principal => ({ userId: "user", organizationId: "org", subject: "github|1", email: "fixture@example.test", role });
    expect(isJobObservationRoute("GET", path)).toBe(true);
    expect(isJobObservationRoute("DELETE", path)).toBe(false);
    for (const role of ["owner", "admin", "developer"]) expect(() => authorizeRoute(as(role), "POST", path)).not.toThrow();
    for (const role of ["analyst", "viewer", "regulator", "reviewer", "support"]) {
      expect(() => authorizeRoute(as(role), "POST", path)).toThrow("permission_denied");
    }
    for (const role of ["owner", "analyst", "viewer", "regulator"]) expect(() => authorizeRoute(as(role), "GET", path)).not.toThrow();
    for (const role of ["reviewer", "support"]) expect(() => authorizeRoute(as(role), "GET", path)).toThrow("permission_denied");
    expect(isJobObservationRoute("GET", "/v1/projects/portfolio/jobs/job-one")).toBe(false);
    for (const [method, other] of [["POST", "/advance"], ["POST", ""], ["DELETE", ""], ["GET", "/cancellation"], ["GET", "/attempts"]] as const) {
      expect(() => authorizeRoute(as("owner"), method, `/v1/projects/portfolio/jobs/job-one${other}`)).toThrow("permission_denied");
    }
  });

  it("lets project members read jobs, and only those who submit work stop them (#1522)", () => {
    const as = (role: string): Principal => ({ userId: "user", organizationId: "org", subject: "github|1", email: "fixture@example.test", role });
    const jobs = "/v1/projects/portfolio/jobs", cancellation = `${jobs}/job-one/cancellation`;
    for (const role of ["owner", "admin", "analyst", "developer", "viewer", "regulator"]) {
      for (const path of [jobs, `${jobs}/job-one`]) expect(() => authorizeRoute(as(role), "GET", path)).not.toThrow();
    }
    for (const role of ["reviewer", "support"]) for (const path of [jobs, `${jobs}/job-one`]) expect(() => authorizeRoute(as(role), "GET", path)).toThrow("permission_denied");
    for (const role of ["owner", "admin", "analyst", "developer"]) expect(() => authorizeRoute(as(role), "POST", cancellation)).not.toThrow();
    for (const role of ["viewer", "regulator", "reviewer", "support"]) expect(() => authorizeRoute(as(role), "POST", cancellation)).toThrow("permission_denied");
  });
});
