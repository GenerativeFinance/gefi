import { defineConfig } from "vitest/config";

/** The full ENG-28 study on PostgreSQL (#87); run by scripts/eng28-research-admission.sh, never collected by the default run. */
export default defineConfig({
  test: { include: ["tests/eng28-research-admission.integration.ts"] },
});
