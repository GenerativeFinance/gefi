// Operator entry point for the freeze of a leaving organisation (#1518).
//
//   EXIT_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx ../../packages/db/src/tenant-freeze-cli.ts freeze|lift <organisation id> <owner's user id> <reference>
//
// Exit status: 0 done (or already so), 1 refused, 3 usage. The role must bypass row-level security.
import { postgresRepository } from "./repository";
import { setTenantFreeze } from "./tenant-freeze";

const [action, organizationId, requestedBy, reference, extra] = process.argv.slice(2);
const url = process.env.EXIT_DATABASE_URL;
if (!url || !["freeze", "lift"].includes(action) || !organizationId || !requestedBy || !reference || extra) {
  console.error("usage: EXIT_DATABASE_URL, then freeze|lift <organisation id> <owner's user id> <reference>");
  process.exitCode = 3;
} else {
  const repository = postgresRepository(url);
  await setTenantFreeze(repository, { organizationId, frozen: action === "freeze", requestedBy, reference })
    .then(result => console.log(JSON.stringify(result)), error => { console.error(String((error as Error).message)); process.exitCode = 1; })
    .finally(() => repository.close());
}
