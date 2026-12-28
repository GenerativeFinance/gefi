// Operator entry point for AI token allowances and bought credits. It records what was agreed. It takes no payment and knows no price.
//
//   TOKEN_ALLOWANCE_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/token-allowance-cli.ts <organisation> <command>
//
//   plan <from month> <tokens per month> <reference>
//   credit <credit id> <tokens> <expiry time or never> <reference>
//   reverse-credit <credit id> <reference>
//   settle <operation key> <input tokens> <output tokens>   from the provider's own record, for an unsettled operation
//   report <month>
//
// Prints the report of the month as JSON. Exit status: 0 done, 1 refused, 3 usage or connection error.
import { postgresRepository } from "@gefi/db";
import { createTokenAllowance } from "./token-allowance.js";

const [organizationId, command, ...rest] = process.argv.slice(2), url = process.env.TOKEN_ALLOWANCE_DATABASE_URL;
const count: Record<string, number> = { plan: 3, credit: 4, "reverse-credit": 2, settle: 3, report: 1 };
if (!url || !organizationId || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(organizationId) || !command || rest.length !== count[command]) {
  console.error("usage: TOKEN_ALLOWANCE_DATABASE_URL, then <organisation> plan|credit|reverse-credit|settle|report and its values");
  process.exitCode = 3;
} else {
  const repository = postgresRepository(url), ledger = createTokenAllowance(repository, organizationId);
  // "1e6" and "0x10" are numbers to JavaScript, and a slip here changes what a customer may use.
  const tokens = (text: string) => /^(0|[1-9][0-9]*)$/.test(text) ? Number(text) : NaN;
  try {
    let month = new Date().toISOString().slice(0, 7);
    if (command === "plan") await ledger.setPlan({ fromMonth: month = rest[0]!, tokensPerMonth: tokens(rest[1]!), reference: rest[2] });
    else if (command === "credit") await ledger.addCredit({ creditId: rest[0], tokens: tokens(rest[1]!), expiresAt: rest[2] === "never" ? null : rest[2], reference: rest[3] });
    else if (command === "reverse-credit") await ledger.reverseCredit(rest[0]!, rest[1]!);
    else if (command === "settle") await ledger.settle(rest[0]!, { inputTokens: tokens(rest[1]!), outputTokens: tokens(rest[2]!) });
    else month = rest[0]!;
    console.log(JSON.stringify(await ledger.report(month), null, 2));
  } catch (error) {
    const { message, name } = error as Error, refused = name === "ZodError" || /^[a-z]+(_[a-z]+)+$/.test(message);
    console.error(name === "ZodError" ? "invalid value" : message);
    process.exitCode = refused ? 1 : 3;
  } finally { await repository.close(); }
}
