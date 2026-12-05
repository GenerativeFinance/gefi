import { defineConfig } from "vitest/config";

/** Opt-in #84 real-record ingestion suite; run by scripts/test-native-observations.sh, never collected by default. */
export default defineConfig({
  test: { include: ["tests/native-observation-ingestion.integration.ts"] },
});
