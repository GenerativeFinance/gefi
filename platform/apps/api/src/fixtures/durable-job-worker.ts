import { postgresRepository } from "@gefi/db";
import { createDurableJobs } from "../durable-jobs.js";
import type { Scope } from "@gefi/schemas/domain/common";
import type { Measurements } from "@gefi/schemas/domain/jobs";

// This is only the independently killable worker used by the PostgreSQL fixture.
const connection = process.env.TEST_RUN_MANIFEST_URL;
if (!connection || new URL(connection).hostname !== "127.0.0.1"
  || !["/gefi_runs_test", "/gefi_privacy_test"].includes(new URL(connection).pathname) || !process.send) {
  throw new Error("A dedicated loopback job fixture and parent process are required");
}
const args = JSON.parse(process.argv[2]) as {
  scope: Scope; subject: string; id: string; attemptId: string; time: number; measurements?: Measurements;
};
const repository = postgresRepository(connection);
const jobs = createDurableJobs(repository, { subject: args.subject, organizationId: args.scope.tenantId }, {
  resolveGrants: () => ({ projectIds: [args.scope.projectId], permissions: ["jobs:work"] }),
  capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
  approveRun: () => true,
  executionStopped: () => false,
  exposureReceiptIds: () => [],
  now: () => args.time,
});
try {
  const reservation = await jobs.reserve(args.scope, args.id, args.attemptId);
  await jobs.measure(args.scope, args.id, reservation.fence, args.measurements ?? {
    cpuSeconds: 0.1, peakMemoryBytes: null, artifactBytes: null, costMicros: "0",
  });
  process.send({ fence: reservation.fence });
  // Keep this process alive until the external fixture kills it.
  await new Promise<void>(resolve => { process.on("disconnect", resolve); });
} finally {
  await repository.close();
}
