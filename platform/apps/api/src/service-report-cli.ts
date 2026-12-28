// Operator entry point for the internal service report (#1527). Reads only.
//
//   SERVICE_REPORT_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/service-report-cli.ts <from> <until> <currency>[,<currency>]
//
// It prints the report as JSON. Exit status: 0 the total is known, 1 it is not, 3 usage or connection error.
// The role must bypass row-level security.
import { internalServiceReport } from "./service-level.js";

const [from, until, currencies, extra] = process.argv.slice(2), url = process.env.SERVICE_REPORT_DATABASE_URL;
if (!url || !from || !until || !currencies || !/^[A-Z]{3}(,[A-Z]{3})*$/.test(currencies) || extra) {
  console.error("usage: SERVICE_REPORT_DATABASE_URL, then <from> <until> <currency>[,<currency>]");
  process.exitCode = 3;
} else {
  await internalServiceReport(url, { from, until, currencies: currencies.split(",") }, (id, kind) => console.error(`could not read ${id}: ${kind}`)).then(report => {
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.denominatorKnown ? 0 : 1;
  }, error => { console.error(String((error as Error).message)); process.exitCode = 3; });
}
