// Runs the @gefi/calc runway and working-capital kernels on requests from the oracle tests.
// Usage: node --experimental-transform-types --import ./ts_register.mjs ts_probe_valuation.mts <requests.json>
import { readFileSync } from "node:fs";
import { projectCash } from "../../../packages/calc/src/cash-flow.ts";
import { ratioDays, workingCapitalPeriod } from "../../../packages/calc/src/working-capital.ts";

type Request = { op: string; args: any };
const requests = JSON.parse(readFileSync(process.argv[2], "utf8")) as Request[];
const answers = requests.map(({ op, args }) => {
  try {
    if (op === "project_cash") {
      const out = projectCash(args) as any;
      return { value: { staticRunway: out.staticRunway, zeroCashCrossing: out.zeroCashCrossing } };
    }
    if (op === "ratio_days") return { value: ratioDays(args.opening, args.closing, args.flow, args.days) };
    if (op === "working_capital") return { value: workingCapitalPeriod(args) };
    return { error: "UNKNOWN_OP" };
  } catch (error) {
    return { error: (error as { code?: string }).code ?? `THROWN:${String(error)}` };
  }
});
process.stdout.write(JSON.stringify(answers));
