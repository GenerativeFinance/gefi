import { deployDatabase } from "../src/deploy-database.js";

// Run in the API image, from /app/apps/api: `node node_modules/tsx/dist/cli.mjs ../../packages/db/scripts/deploy-database.ts migrate|setup`
const step = process.argv[2];
const url = process.env.DATABASE_URL;
if ((step !== "migrate" && step !== "setup") || process.argv.length !== 3 || !url) {
  console.error("usage: DATABASE_URL=... deploy-database.ts migrate|setup");
  process.exit(2);
}
try {
  await deployDatabase(url, step, { operatorMember: process.env.GEFI_OPERATOR_MEMBER || undefined, audit: process.env.GEFI_ENABLE_PGAUDIT === "1" });
  console.log(`database ${step} finished`);
} catch (error) {
  // The message only: a driver error object can carry connection details.
  console.error(`database ${step} failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}
