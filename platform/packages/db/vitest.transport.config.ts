import { defineConfig } from "vitest/config";

/** Opt-in #79 real-process suite; run by scripts/test-transport-coordinator.sh, never collected by the default run. */
export default defineConfig({
  test: { include: ["tests/transport-coordinator.integration.ts"] },
});
