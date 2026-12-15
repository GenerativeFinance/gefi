// Operator listing of datasets and current policies bound to one register source (#1252 step 5). Read-only.
// Usage: DATABASE_URL=... node --import tsx scripts/data-source-lapse.mts <tenant-uuid> <source-id>
import { postgresRepository } from "@gefi/db";
import { sourceLapseListing } from "../src/data-source-lapse.js";

const [tenantId, sourceId] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !tenantId || !sourceId) {
  console.error("usage: DATABASE_URL=... data-source-lapse.mts <tenant-uuid> <source-id>");
  process.exit(2);
}
const repository = postgresRepository(url);
try {
  const listing = await repository.transaction(tenantId, async state => sourceLapseListing(state, tenantId, sourceId));
  console.log(JSON.stringify({ tenantId, sourceId, datasets: listing }, null, 2));
} finally {
  await repository.close();
}
