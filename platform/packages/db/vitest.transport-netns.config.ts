import { defineConfig } from "vitest/config";

/** Opt-in #79 distinct-address suite (root, network namespaces); run by scripts/test-transport-netns.sh only. */
export default defineConfig({
  test: { include: ["tests/transport-netns.integration.ts"] },
});
