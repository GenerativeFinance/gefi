// Runs the @gefi/calc TypeScript money kernels on requests from the Python oracle tests.
// Usage: node --experimental-transform-types ts_probe.mts <requests.json>
// Each request is {op, args}; each answer is {value} or {error: code}. Read-only; no network.
import { readFileSync } from "node:fs";
import { amount, formatMoney, roundEven } from "../../../packages/calc/src/cash-flow.ts";

type Request = { op: string; args: Record<string, unknown> };
const requests = JSON.parse(readFileSync(process.argv[2], "utf8")) as Request[];
const answers = requests.map(({ op, args }) => {
  try {
    if (op === "round_even") return { value: roundEven(BigInt(args.numerator as string), BigInt(args.denominator as string)).toString() };
    if (op === "amount") return { value: amount(args.text).toString() };
    if (op === "format") return { value: formatMoney(args.minor, args.currency, args.scale) };
    return { error: "UNKNOWN_OP" };
  } catch (error) {
    return { error: (error as { code?: string }).code ?? "THROWN" };
  }
});
process.stdout.write(JSON.stringify(answers));
