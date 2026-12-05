import { defineConfig } from "vitest/config";

// Opt-in: the release recovery drill runs only through scripts/test-release-recovery-drill.sh.
export default defineConfig({
  test: { include: ["tests/release-recovery-drill.integration.ts"], testTimeout: 120_000, hookTimeout: 60_000 },
});
